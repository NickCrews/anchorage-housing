/**
 * Data-quality checks run after each license scrape's writes. Any failed
 * error-severity check makes `pnpm scrape licenses` exit non-zero, which blocks
 * publishing.
 */

import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';

import type { Database } from '@anchorage-str-db/db/database';
import {
  muniAddressGeocodes,
  muniLicenseHiddenReads,
  muniLicensePageReads,
  muniLicenseScrapeRuns,
} from '@anchorage-str-db/db/schema';
import { countInt } from '@anchorage-str-db/db/sql';
import type { LicensePage } from '@anchorage-str-db/licenses-client/licensePage';
import { percent, type CheckResult, type Severity } from '@anchorage-str-db/utils/checks';
import type { IsoDate } from '@anchorage-str-db/utils/dates';

import type { GeocodePassStats } from './geocode.ts';
import { SHORT_TERM_RENTALS } from './select.ts';

/** A license-page failure rate above this fails the scrape. */
const MAX_LICENSE_PAGE_FAILURE_RATE = 0.25;

/**
 * The share of visible pages read with a status and an issuance below which
 * the scrape fails. Every page sampled had both, so a shortfall means the page
 * layout changed under the parser.
 */
const MIN_PAGE_FIELD_SHARE = 0.95;

/**
 * A geocoding-pass failure rate above this fails `geocode_failure_rate`. A
 * warning: a failed geocode is retried next scrape, and the page
 * reads are written already.
 */
const MAX_GEOCODE_FAILURE_RATE = 0.25;

/**
 * The share of geocoded addresses with a match below which
 * `geocode_match_rate` fails. 97% of a sample of registered addresses
 * matched (2026-11-10), so a drop means the geocoder or the license pages'
 * addresses changed.
 */
const MIN_GEOCODE_MATCH_SHARE = 0.85;

export interface ScanCheckInputs {
  /** This scrape's visible page reads. */
  pages: readonly LicensePage[];
  /** What the geocoding pass did, or why it failed. */
  geocoding: GeocodePassStats | { error: string };
}

export async function runChecks(
  db: Database,
  scrapeDate: IsoDate,
  inputs: ScanCheckInputs,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = (name: string, severity: Severity, passed: boolean, detail: string): void => {
    results.push({ name, severity, passed, detail });
  };

  const runs = muniLicenseScrapeRuns;
  const [run] = await db.orm
    .select()
    .from(runs)
    .where(and(eq(runs.scrapeDate, scrapeDate), isNotNull(runs.pagesAttempted)))
    .orderBy(desc(runs.runStartedAt))
    .limit(1);
  if (!run) {
    check('license_run_logged', 'error', false, `no completed muni_license_scrape_runs row for ${scrapeDate}`);
    return results;
  }
  check('license_run_logged', 'error', true, `muni_license_scrape_runs has a completed scrape for ${scrapeDate}`);

  const attempted = run.pagesAttempted ?? 0;
  if (attempted) {
    const failed = run.pagesFailed ?? 0;
    const rate = failed / attempted;
    check(
      'license_page_failure_rate',
      'error',
      rate <= MAX_LICENSE_PAGE_FAILURE_RATE,
      `${failed}/${attempted} license page reads failed (${percent(rate)}, max ` +
        `${percent(MAX_LICENSE_PAGE_FAILURE_RATE)})`,
    );
  }

  const read = inputs.pages.length;
  if (read) {
    const complete = inputs.pages.filter(
      (page) => page.status !== null && page.issuances.length > 0,
    ).length;
    check(
      'license_page_fields_present',
      'error',
      complete / read >= MIN_PAGE_FIELD_SHARE,
      `${complete}/${read} license pages read had a status and an issuance ` +
        `(${percent(complete / read)}, min ${percent(MIN_PAGE_FIELD_SHARE)})`,
    );
  }

  // Airbnb listings print the registration id in this shape, so another
  // would not join to them.
  const malformed = inputs.pages.flatMap((page) =>
    page.licenseType === SHORT_TERM_RENTALS
      ? page.issuances
          .filter((i) => i.type === 'STR Certificate' && !/^STR\d{8}$/.test(i.number ?? ''))
          .map(() => page.cityviewLicenseId)
      : [],
  );
  check(
    'registration_id_format',
    'warn',
    malformed.length === 0,
    `${malformed.length} STR Certificates read today have a number that is not STR followed by 8 digits` +
      (malformed.length ? `; e.g. licenses ${malformed.slice(0, 5).join(', ')}` : ''),
  );

  // The newest license should be in the read history once the scrape has
  // caught up; a failed read of it is retried next scrape.
  const newest = run.newestCityviewLicenseId;
  if (newest !== null) {
    const found =
      (await db.orm.$count(muniLicensePageReads, eq(muniLicensePageReads.cityviewLicenseId, newest))) +
      (await db.orm.$count(muniLicenseHiddenReads, eq(muniLicenseHiddenReads.cityviewLicenseId, newest)));
    check(
      'newest_license_read',
      'warn',
      found > 0,
      `the newest license, ${newest}, has ${found > 0 ? 'been' : 'never been'} read`,
    );
  }

  const { geocoding } = inputs;
  if ('error' in geocoding) {
    check('geocode_failure_rate', 'warn', false, `the geocoding pass failed: ${geocoding.error}`);
  } else {
    const rate = geocoding.addressesAttempted ? geocoding.addressesFailed / geocoding.addressesAttempted : 0;
    check(
      'geocode_failure_rate',
      'warn',
      rate <= MAX_GEOCODE_FAILURE_RATE,
      `${geocoding.addressesFailed}/${geocoding.addressesAttempted} geocodes failed ` +
        `(${percent(rate)}, max ${percent(MAX_GEOCODE_FAILURE_RATE)})`,
    );
  }

  // Over every address ever geocoded, so a day of retried misses doesn't trip it.
  const g = muniAddressGeocodes;
  const [geocodes] = await db.orm
    .select({ total: countInt(), matched: sql<number>`count(${g.matchedAddress})::INTEGER` })
    .from(g);
  if (geocodes?.total) {
    const share = geocodes.matched / geocodes.total;
    check(
      'geocode_match_rate',
      'warn',
      share >= MIN_GEOCODE_MATCH_SHARE,
      `${geocodes.matched}/${geocodes.total} license addresses geocoded to a match ` +
        `(${percent(share)}, min ${percent(MIN_GEOCODE_MATCH_SHARE)})`,
    );
  }

  return results;
}
