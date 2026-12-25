/**
 * The Airbnb scrape: search Anchorage, keep the listings inside the
 * Municipality, fetch every listing's page and calendar and some listings'
 * reviews, write the day to DuckDB, and run the quality
 * checks.
 */

import { createClient, type BBox, type Client, type TraceEvent } from 'airbnb-dlp';
import { connect } from '@anchorage-housing/db/connect';
import { report, type CheckResult } from '@anchorage-housing/utils/checks';
import { addDays, toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError, log } from '@anchorage-housing/utils/log';
import { formatDuration } from '@anchorage-housing/utils/progress';

import {
  collectHostCards,
  fetchCalendars,
  fetchListingPages,
  fetchPriceQuotes,
  fetchReviews,
  FIRST_REVIEW_BUDGET_MS,
  firstReview,
  NEWEST_REVIEWS,
  NEWEST_REVIEWS_BUDGET_MS,
  searchMunicipality,
} from './airbnb.ts';
import { runChecks } from './checks.ts';
import {
  dueForReviews,
  logRun,
  mergeCalendar,
  pendingFirstReviews,
  recordFirstReviews,
  recordHostObservations,
  recordObservations,
  recordReviews,
  summarizePages,
  summarizeQuotes,
  type RunRow,
} from './store.ts';

export interface ScrapeAirbnbOptions {
  dbPath: string;
  scrapeDate?: IsoDate;
  /** Default: airbnb-dlp's live client. */
  client?: Client;
  /** Default: the Muni's bounding box. */
  searchBox?: BBox;
}

/**
 * Run one Airbnb scrape, write, and quality check. Resolves to true iff every
 * error-severity check passed.
 */
export async function scrapeAirbnb(options: ScrapeAirbnbOptions): Promise<boolean> {
  const scrapeDate = options.scrapeDate ?? todayUtc();
  const ok = report(await scrapeAndCheck({ ...options, scrapeDate }));
  log.info(`=== run ${scrapeDate}: ${ok ? 'PASSED' : 'FAILED'} ===`);
  return ok;
}

/**
 * Run one Airbnb scrape and write it, then resolve to the quality checks'
 * results.
 *
 * All fetches happen first, then all writes in one transaction (see
 * `Database.transaction` in `@anchorage-housing/db`). One airbnb-dlp client
 * paces every request; if Airbnb blocks it, the run aborts.
 *
 * The page pass always runs. Skipping it would write rows with page fields
 * carried forward from earlier days, indistinguishable from fresh reads.
 */
export async function scrapeAndCheck(options: ScrapeAirbnbOptions): Promise<CheckResult[]> {
  const scrapeDate = options.scrapeDate ?? todayUtc();
  const startedAt = toSqlTimestamp(new Date());
  log.info(`=== anchorage-housing Airbnb scrape: ${scrapeDate} ===`);

  const client = options.client ?? createClient({ trace: logTrace });
  const db = await connect(options.dbPath);
  try {
    // ---- network phase ---------------------------------------------------
    // Outside the transaction: these passes take most of an hour, and a
    // failure here writes nothing.
    const search = await searchMunicipality(client, options.searchBox);
    log.info(
      `search: ${search.found} distinct listings in ${search.requests} requests, dropped ` +
        `${search.found - search.listings.length} outside the Muni`,
    );
    const listingIds = search.listings.map((listing) => listing.id);

    const pagePass = await fetchListingPages(client, listingIds);
    const pageStats = summarizePages(pagePass.attempted, pagePass.pages);
    log.info(
      `listing pages: ${pageStats.attempted} fetched, ${pageStats.failed} failed, ` +
        `${pageStats.exactLocated} with an exact coordinate, ${pageStats.registered} with an ` +
        `STR registration id, ${pageStats.withHostId} with a host id, ` +
        `${pageStats.withListingType} with a listing type, ${pageStats.withGuestCapacity} with a ` +
        `guest capacity, ${pageStats.withBeds} with beds, ${pageStats.withBedrooms} with ` +
        `bedrooms, ${pageStats.withBathrooms} with bathrooms, ${pageStats.withPhotos} with photos`,
    );

    // Every listing page carries its owner's card, so this collapses the
    // cards already fetched to one per distinct host.
    const hostCards = collectHostCards(pagePass.pages);
    log.info(`host profiles: ${hostCards.size} distinct hosts read from ${pagePass.pages.size} listing pages`);

    const calendarPass = await fetchCalendars(client, listingIds);
    log.info(
      `calendars: ${calendarPass.attempted} fetched, ` +
        `${calendarPass.attempted - calendarPass.calendars.size} failed`,
    );

    // Needs the calendars, to choose a stay that can be booked.
    const quotePass = await fetchPriceQuotes(client, calendarPass.calendars, addDays(scrapeDate, 1));
    const quoteStats = summarizeQuotes(quotePass.attempted, quotePass.quotes);
    log.info(
      `price quotes: ${quoteStats.attempted} listings with a bookable stay, ` +
        `${quoteStats.failed} failed, ${quoteStats.priced} priced`,
    );

    const pendingReviews = await pendingFirstReviews(db, search.listings);
    const firstReviews = await fetchReviews(client, pendingReviews, 'first reviews', 'all', FIRST_REVIEW_BUDGET_MS);
    log.info(
      `first reviews: ${firstReviews.attempted} of ${pendingReviews.length} unresolved ` +
        `listings fetched, ${firstReviews.failed} failed, ` +
        `${firstReviews.reads.filter((read) => read.reviews.length > 0).length} with at least one review`,
    );

    const due = await dueForReviews(db, search.listings, new Set(pendingReviews));
    const newestReviews = await fetchReviews(client, due, 'newest reviews', NEWEST_REVIEWS, NEWEST_REVIEWS_BUDGET_MS);
    log.info(
      `newest reviews: ${newestReviews.attempted} of ${due.length} listings due fetched, ${newestReviews.failed} failed`,
    );

    // ---- write phase -----------------------------------------------------
    const writeStartedAt = Date.now();
    log.info('writing the day to the database');
    const stats = await db.transaction(async () => {
      const listingStats = await recordObservations(
        db,
        scrapeDate,
        search.listings,
        pagePass.pages,
        quotePass.quotes,
      );
      // After the listings: it reads today's owners back from them.
      const hostStats = await recordHostObservations(db, scrapeDate, hostCards);
      const calendarStats = await mergeCalendar(
        db,
        scrapeDate,
        calendarPass.attempted,
        calendarPass.calendars,
      );
      await recordFirstReviews(db, scrapeDate, firstReviews.reads.map(firstReview));
      await recordReviews(db, scrapeDate, [...firstReviews.reads, ...newestReviews.reads]);
      await logRun(db, {
        scrapeDate,
        runStartedAt: startedAt,
        runFinishedAt: toSqlTimestamp(new Date()),
        listingsSeen: listingStats.seen,
        listingsNew: listingStats.new,
        listingsChanged: listingStats.changed,
        listingsRetired: listingStats.retired,
        calendarFetchAttempted: calendarStats.attempted,
        calendarFetchFailed: calendarStats.failed,
        calendarNightsChanged: calendarStats.nightsChanged,
        pageFetchAttempted: pageStats.attempted,
        pageFetchFailed: pageStats.failed,
        firstReviewFetchAttempted: firstReviews.attempted,
        firstReviewFetchFailed: firstReviews.failed,
        quoteFetchAttempted: quoteStats.attempted,
        quoteFetchFailed: quoteStats.failed,
        hostProfileAttempted: hostStats.attempted,
        hostProfileFailed: hostStats.failed,
        reviewFetchAttempted: newestReviews.attempted,
        reviewFetchFailed: newestReviews.failed,
        errorSummary: null,
      });
      return { pageStats, quoteStats, searchIncomplete: search.incomplete };
    });

    log.info(`wrote the day in ${formatDuration(Date.now() - writeStartedAt)}; running the quality checks`);

    // After commit, so the checks see what later queries will see.
    return await runChecks(db, scrapeDate, stats);
  } catch (err) {
    log.error(`Airbnb scrape failed: ${describeError(err)}`);
    // After the rollback, so this row is kept. NULL counts: nothing was
    // written.
    await logRun(db, failedRunRow(scrapeDate, startedAt, describeError(err)));
    throw err;
  } finally {
    db.close();
  }
}

/**
 * airbnb-dlp's rate-limit pauses as warnings and its retries as debug lines;
 * its other events are left to the passes' progress lines.
 */
function logTrace(event: TraceEvent): void {
  if (event.type === 'pace') {
    log.warn(`Airbnb rate limit: every request paused for ${formatDuration(event.pauseMs)}`);
  } else if (event.type === 'retry') {
    log.debug(
      `Airbnb request ${event.request} attempt ${event.attempt} failed (${event.category}); ` +
        `retrying in ${formatDuration(event.delayMs)}`,
    );
  }
}

function failedRunRow(scrapeDate: IsoDate, startedAt: string, errorSummary: string): RunRow {
  return {
    scrapeDate,
    runStartedAt: startedAt,
    runFinishedAt: toSqlTimestamp(new Date()),
    listingsSeen: null,
    listingsNew: null,
    listingsChanged: null,
    listingsRetired: null,
    calendarFetchAttempted: null,
    calendarFetchFailed: null,
    calendarNightsChanged: null,
    pageFetchAttempted: null,
    pageFetchFailed: null,
    firstReviewFetchAttempted: null,
    firstReviewFetchFailed: null,
    quoteFetchAttempted: null,
    quoteFetchFailed: null,
    hostProfileAttempted: null,
    hostProfileFailed: null,
    reviewFetchAttempted: null,
    reviewFetchFailed: null,
    errorSummary,
  };
}
