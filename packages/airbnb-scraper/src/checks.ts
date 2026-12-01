/**
 * Data-quality checks run after each day's writes. Any failed error-severity
 * check makes the run exit non-zero, which blocks publishing.
 */

import { and, countDistinct, desc, eq, gt, isNotNull, isNull, lt, notInArray, or, sql } from 'drizzle-orm';

import type { Database } from '@anchorage-str-db/db/database';
import { airbnbCalendarStatus, airbnbListingObservations, airbnbScrapeRuns } from '@anchorage-str-db/db/schema';
import { countInt, fieldName, qb, qualify } from '@anchorage-str-db/db/sql';
import {
  hosts,
  listings,
  listingsActive,
  listingsActiveWithRegistration,
} from '@anchorage-str-db/db/views';
import { BUILDING_TYPES, LISTING_TYPES } from '@anchorage-str-db/utils/airbnbValues';
import { percent, type CheckResult, type Severity } from '@anchorage-str-db/utils/checks';
import type { IsoDate } from '@anchorage-str-db/utils/dates';
import { inMunicipality } from '@anchorage-str-db/utils/muni_geography';

import type { PageFetchStats, QuoteStats } from './store.ts';

/**
 * A run fails if the active listing count is outside this range, which
 * suggests a broken bbox, a blocked scrape, or an API change. The floor is
 * well above the 280 a single unsplit query returns.
 */
export const PLAUSIBLE_LISTING_COUNT: readonly [number, number] = [1000, 8000];

/** A calendar-fetch failure rate above this fails the run. */
const MAX_CALENDAR_FAILURE_RATE = 0.25;

/** A listing-page failure rate above this fails the run. */
const MAX_PAGE_FAILURE_RATE = 0.25;

/**
 * The share of active, page-read listings with a value below which the run
 * fails, for each page field every listing has: `host_id`, `listing_type`,
 * `building_type`, `guest_capacity`, `beds`, `bathrooms`, and photos. Every
 * real page sampled (41 for the host, 34 for `building_type`, 44 for the rest)
 * yielded each one, so a shortfall means the extraction broke.
 */
export const MIN_PAGE_FIELD_SHARE = 0.95;

/**
 * The same for `bedrooms`, which rooms and some campers omit: 33 of 44
 * sampled pages had a bedroom or studio line.
 */
const MIN_BEDROOMS_SHARE = 0.6;

/**
 * Warn when fewer than this share of the registration ids on active
 * Airbnb listings appear in `registrations`. 1860 of 1879 matched the
 * registration layer on 2026-09-13. An id misses when it is mistyped, its
 * license's page is hidden, or it was issued since the license scrape last read
 * new license ids.
 */
const MIN_AIRBNB_REGISTRATION_MATCH_SHARE = 0.8;

/** A price-quote failure rate above this fails the run. */
const MAX_QUOTE_FAILURE_RATE = 0.25;

/**
 * The share of quotes read without error that carry a price, below which the
 * run fails. A quote can lack one when a stay was booked between the calendar
 * fetch and the quote, or Airbnb's advance-notice rules block it.
 */
const MIN_QUOTE_PRICE_SHARE = 0.8;

/**
 * A first-review failure rate above this fails the `first_review_failure_rate`
 * check, at warn severity.
 */
const MAX_FIRST_REVIEW_FAILURE_RATE = 0.25;

/**
 * Warn-severity gates on the host dimension. A failed page is the ordinary
 * cause of an unread card, so the failure rate mirrors
 * `MAX_PAGE_FAILURE_RATE`. The views carry each host's last read forward, so
 * only hosts never once read can lack a profile; 2616 of 2618 pages measured
 * yielded a card.
 */
const MAX_HOST_PROFILE_FAILURE_RATE = 0.25;
const MIN_HOST_PROFILE_SHARE = 0.95;

/**
 * How far the start dates implied by one host's `timeAsHost` readings may
 * spread before `host_start_date_stable` warns. Readings in whole months
 * taken on different days of the month disagree by up to about a month.
 */
const HOST_START_MAX_SPREAD_DAYS = 45;

export interface CheckInputs {
  /** In-memory stats from this run's passes, which are not stored in the database. */
  pageStats: PageFetchStats;
  quoteStats: QuoteStats;
  /** Parts of the search area airbnb-dlp could not cover completely. */
  searchIncomplete: number;
}

export async function runChecks(
  db: Database,
  scrapeDate: IsoDate,
  inputs: CheckInputs,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = (name: string, severity: Severity, passed: boolean, detail: string): void => {
    results.push({ name, severity, passed, detail });
  };

  // A part search could not split below Airbnb's result cap may be missing
  // listings, which would read as retirements.
  check(
    'search_complete',
    'error',
    inputs.searchIncomplete === 0,
    `${inputs.searchIncomplete} parts of the search area were not covered completely`,
  );

  const active = listingsActive;
  const currentCount = await db.orm.$count(active);
  const [lo, hi] = PLAUSIBLE_LISTING_COUNT;
  check(
    'listing_count_plausible',
    'error',
    lo <= currentCount && currentCount <= hi,
    `${currentCount} active listings, expected [${lo}, ${hi}]`,
  );

  // This and the overlap check test the SCD2 logic in the `listings` view.
  const dupes = await db.orm.$count(
    qb
      .select({ listingId: listings.listingId })
      .from(listings)
      .where(eq(listings.isActive, true))
      .groupBy(listings.listingId)
      .having(gt(sql`count(*)`, 1))
      .as('dupes'),
  );
  check(
    'no_duplicate_active_listings',
    'error',
    dupes === 0,
    `${dupes} listing_ids with >1 active row`,
  );

  // Subqueries rather than aliases: Drizzle renders an aliased view in FROM
  // by its alias alone.
  const [earlier, later] = [qualify(qb.select().from(listings).as('earlier')), qualify(qb.select().from(listings).as('later'))];
  const overlap = await db.orm.$count(
    qb
      .select({ listingId: earlier.listingId })
      .from(earlier)
      .innerJoin(later, and(eq(earlier.listingId, later.listingId), lt(earlier.validFrom, later.validFrom)))
      .where(or(isNull(earlier.validTo), gt(earlier.validTo, later.validFrom)))
      .as('overlap'),
  );
  check(
    'no_overlapping_listing_versions',
    'error',
    overlap === 0,
    `${overlap} overlapping SCD2 intervals`,
  );

  // The pipeline drops listings outside the boundary before storing them, so
  // this finds listings with no coordinates, and listings stored before the
  // boundary last changed that have not yet retired (RETIREMENT_GRACE_DAYS).
  const coords = await db.orm
    .select({ listingId: active.listingId, lat: active.locationLat, lng: active.locationLng })
    .from(active)
    .orderBy(active.listingId);
  const outside = coords.filter(
    ({ lat, lng }) => lat === null || lng === null || !inMunicipality(lat, lng),
  );
  check(
    'coords_within_municipality',
    'warn',
    outside.length === 0,
    `${outside.length} active listings with no coordinates or outside the Municipality` +
      (outside.length ? `; e.g. ${outside.slice(0, 5).map((row) => row.listingId).join(', ')}` : ''),
  );

  const [run] = await db.orm
    .select()
    .from(airbnbScrapeRuns)
    .where(eq(airbnbScrapeRuns.scrapeDate, scrapeDate))
    .orderBy(desc(airbnbScrapeRuns.runStartedAt))
    .limit(1);
  if (run) {
    const attempted = run.calendarFetchAttempted ?? 0;
    const failed = run.calendarFetchFailed ?? 0;
    const rate = attempted ? failed / attempted : 0;
    check(
      'calendar_failure_rate',
      'error',
      rate <= MAX_CALENDAR_FAILURE_RATE,
      `${failed}/${attempted} calendar fetches failed (${percent(rate)})`,
    );
  } else {
    check('calendar_failure_rate', 'error', false, 'no airbnb_scrape_runs row found for this scrape_date');
  }

  // A warning: a failed listing writes nothing and is retried next run, so
  // failing the run would withhold the day's calendar and listings, which
  // can't be re-scraped later, to protect review dates, which can.
  const reviewsAttempted = run?.firstReviewFetchAttempted ?? 0;
  if (reviewsAttempted) {
    const failed = run?.firstReviewFetchFailed ?? 0;
    const rate = failed / reviewsAttempted;
    check(
      'first_review_failure_rate',
      'warn',
      rate <= MAX_FIRST_REVIEW_FAILURE_RATE,
      `${failed}/${reviewsAttempted} first-review fetches failed (${percent(rate)}, max ` +
        `${percent(MAX_FIRST_REVIEW_FAILURE_RATE)})`,
    );
  }

  const o = airbnbListingObservations;
  const freshness = await db.orm.$count(o, eq(o.scrapeDate, scrapeDate));
  check(
    'observations_written_today',
    'error',
    freshness > 0,
    `${freshness} airbnb_listing_observations rows for ${scrapeDate}`,
  );

  // Zero attempts means no listings, which `listing_count_plausible` reports.
  const pageStats = inputs.pageStats;
  if (pageStats.attempted) {
    const rate = pageStats.failed / pageStats.attempted;
    check(
      'listing_page_failure_rate',
      'error',
      rate <= MAX_PAGE_FAILURE_RATE,
      `${pageStats.failed}/${pageStats.attempted} listing-page fetches failed (${percent(rate)})`,
    );
  }

  const fetched = pageStats.attempted - pageStats.failed;
  if (fetched) {
    check(
      'exact_location_flag_present',
      'error',
      pageStats.withExactFlag > 0,
      `${pageStats.withExactFlag}/${fetched} pages read this run carried isExactLocation`,
    );

    // Read from this run's pages rather than `airbnb_listing_photos`, which
    // keeps the previous set current when a page yields none and so would hide
    // a broken extraction.
    const photoShare = pageStats.withPhotos / fetched;
    check(
      'photo_coverage',
      'error',
      photoShare >= MIN_PAGE_FIELD_SHARE,
      `${pageStats.withPhotos}/${fetched} pages read this run had photos ` +
        `(${percent(photoShare)}, min ${percent(MIN_PAGE_FIELD_SHARE)})`,
    );
  }

  // Errors, not warnings: these fields are in the version key, so a parse that
  // stops finding one stores NULL, which opens a spurious version for every
  // affected listing, and again when the parser is fixed. Failing the run
  // keeps that day out of the published archive.
  const minShare = MIN_PAGE_FIELD_SHARE;
  const pageWasRead = isNotNull(active.pageSeenDate);
  const pageRead = await db.orm.$count(active, pageWasRead);
  if (pageRead) {
    const minimums = [
      [active.hostId, minShare],
      [active.listingType, minShare],
      [active.buildingType, minShare],
      [active.guestCapacity, minShare],
      [active.beds, minShare],
      [active.bedrooms, MIN_BEDROOMS_SHARE],
      [active.bathrooms, minShare],
    ] as const;
    for (const [field, min] of minimums) {
      const column = fieldName(field);
      const present = await db.orm.$count(active, and(pageWasRead, isNotNull(field)));
      const share = present / pageRead;
      check(
        `${column}_coverage`,
        'error',
        share >= min,
        `${present}/${pageRead} active listings with a page read have a ${column} ` +
          `(${percent(share)}, min ${percent(min)})`,
      );
    }
  }

  // Every stored value is in its closed set, which the UI's SQL and the
  // policy queries filter on. The scraper stores NULL for a value outside it,
  // so a failure means a row was written some other way.
  for (const [field, values] of [
    [o.listingType, LISTING_TYPES],
    [o.buildingType, BUILDING_TYPES],
  ] as const) {
    const column = field.name;
    const n = countInt();
    const unknown = await db.orm
      .select({ value: field, n })
      .from(o)
      .where(notInArray(field, [...values]))
      .groupBy(field)
      .orderBy(desc(n));
    check(
      `${column}_known`,
      'error',
      unknown.length === 0,
      `${unknown.length} ${column} values outside the closed set` +
        (unknown.length ? `: ${unknown.slice(0, 5).map((u) => `${u.value} (${u.n})`).join(', ')}` : ''),
    );
  }

  // From this run's quotes, like the page-pass checks. A quote is not part of
  // the version key, so a broken pass costs only that day's prices; failing
  // the run still keeps it from going unnoticed.
  const quoteStats = inputs.quoteStats;
  if (quoteStats.attempted) {
    const failureRate = quoteStats.failed / quoteStats.attempted;
    check(
      'price_quote_failure_rate',
      'error',
      failureRate <= MAX_QUOTE_FAILURE_RATE,
      `${quoteStats.failed}/${quoteStats.attempted} price quotes failed (${percent(failureRate)})`,
    );
    const read = quoteStats.attempted - quoteStats.failed;
    if (read) {
      const pricedShare = quoteStats.priced / read;
      check(
        'price_quote_priced',
        'error',
        pricedShare >= MIN_QUOTE_PRICE_SHARE,
        `${quoteStats.priced}/${read} price quotes read carried a price ` +
          `(${percent(pricedShare)}, min ${percent(MIN_QUOTE_PRICE_SHARE)})`,
      );
    }
  }

  // Warnings, not errors: the views carry every host's last good read
  // forward, so a day without fresh profiles is thinner, not wrong.
  // `listing_page_failure_rate` already errors when pages stop arriving, so
  // these isolate the host card's extraction breaking.
  const hostAttempted = run?.hostProfileAttempted ?? 0;
  if (hostAttempted) {
    const hostFailed = run?.hostProfileFailed ?? 0;
    const rate = hostFailed / hostAttempted;
    check(
      'host_profile_failure_rate',
      'warn',
      rate <= MAX_HOST_PROFILE_FAILURE_RATE,
      `${hostFailed}/${hostAttempted} hosts with a listing observed today had no host card ` +
        `read (${percent(rate)}, max ${percent(MAX_HOST_PROFILE_FAILURE_RATE)})`,
    );
  }

  // Listings with no host_id at all are `host_id_coverage`'s concern.
  const owned = await db.orm.$count(active, isNotNull(active.hostId));
  if (owned) {
    const resolved = await db.orm.$count(
      qb
        .select({ listingId: active.listingId })
        .from(active)
        .innerJoin(hosts, and(eq(hosts.hostId, active.hostId), isNull(hosts.validTo)))
        .where(isNotNull(hosts.profileSeenDate))
        .as('resolved'),
    );
    const share = resolved / owned;
    check(
      'host_profile_coverage',
      'warn',
      share >= MIN_HOST_PROFILE_SHARE,
      `${resolved}/${owned} active listings with a host_id resolve to a read host profile ` +
        `(${percent(share)}, min ${percent(MIN_HOST_PROFILE_SHARE)})`,
    );
  }

  // A hosting start date should never move. Month rounding is within the
  // threshold; beyond it is an account change or a parse reading the wrong
  // number.
  const moved = await db.orm
    .select({ hostId: hosts.hostId, spread: hosts.hostingStartSpreadDays })
    .from(hosts)
    .where(and(eq(hosts.isActive, true), gt(hosts.hostingStartSpreadDays, HOST_START_MAX_SPREAD_DAYS)))
    .orderBy(desc(hosts.hostingStartSpreadDays));
  check(
    'host_start_date_stable',
    'warn',
    moved.length === 0,
    `${moved.length} active hosts whose hosting start date moved by more than ` +
      `${HOST_START_MAX_SPREAD_DAYS} days between readings` +
      (moved.length
        ? `; e.g. ${moved.slice(0, 5).map((row) => `${row.hostId} (${row.spread}d)`).join(', ')}`
        : ''),
  );

  // Airbnb emits exact coordinates at 4 decimal places and jittered ones at
  // 5+ (41/41 measured; see docs/research/airbnb/pdp-location-payload.md).
  // This is undocumented, so a mismatch warns rather than fails.
  const flagged = isNotNull(active.locationIsExact);
  const decimals = (coordinate: typeof active.locationLat) =>
    sql`length(split_part(abs(${coordinate})::VARCHAR, '.', 2))`;
  const mismatched = await db.orm.$count(
    active,
    and(
      flagged,
      isNotNull(active.locationLat),
      sql`${active.locationIsExact} != (${decimals(active.locationLat)} <= 4 AND ${decimals(active.locationLng)} <= 4)`,
    ),
  );
  const located = await db.orm.$count(active, flagged);
  if (located) {
    check(
      'exact_flag_matches_coordinate_precision',
      'warn',
      mismatched / located <= 0.05,
      `${mismatched}/${located} listings where isExactLocation disagrees with ` +
        'the 4-vs-5-decimal-place signal',
    );
  }

  // A night before its own valid_from is an elapsed day that `nightsFrom`
  // should have dropped.
  const backdated = await db.orm.$count(
    airbnbCalendarStatus,
    lt(airbnbCalendarStatus.nightDate, airbnbCalendarStatus.validFrom),
  );
  check(
    'no_backdated_calendar_rows',
    'error',
    backdated === 0,
    `${backdated} airbnb_calendar_status rows with night_date before their own valid_from`,
  );

  // A warning: a listing citing an unknown id is recorded either way, and
  // `registrations` lags the ids the Muni issues by up to a scrape.
  const [{ cited } = { cited: 0 }] = await db.orm
    .select({ cited: countDistinct(active.registrationId) })
    .from(active)
    .where(isNotNull(active.registrationId));
  if (cited) {
    const withRegistration = listingsActiveWithRegistration;
    const [{ matched } = { matched: 0 }] = await db.orm
      .select({ matched: countDistinct(withRegistration.registrationId) })
      .from(withRegistration)
      .where(eq(withRegistration.registrationFound, true));
    const share = matched / cited;
    check(
      'airbnb_registration_match',
      'warn',
      share >= MIN_AIRBNB_REGISTRATION_MATCH_SHARE,
      `${matched}/${cited} registration ids on active Airbnb listings are in registrations ` +
        `(${percent(share)}, min ${percent(MIN_AIRBNB_REGISTRATION_MATCH_SHARE)})`,
    );
  }

  return results;
}
