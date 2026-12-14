/**
 * The state business license scrape: page through the Division of
 * Corporations, Business and Professional Licensing's public ArcGIS layer,
 * check it, then replace `state_business_licenses` and log the scrape in one
 * transaction.
 *
 * The Division's own search pages sit behind a CAPTCHA; this layer is the
 * public copy it publishes for maps, and has no such gate.
 */

import { connect } from '@anchorage-housing/db/connect';
import {
  fetchLayer,
  liveJsonFetcher,
  type FetchJson,
} from '@anchorage-housing/muni-gis-client/arcgis';
import { report } from '@anchorage-housing/utils/checks';
import { toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError, log } from '@anchorage-housing/utils/log';
import { Pacer } from '@anchorage-housing/utils/pace';

import { runLayerChecks } from './checks.ts';
import { logRun, replaceLicenses, toRow, type RunRow } from './store.ts';

export const STATE_BUSINESS_LICENSES_LAYER =
  'https://maps.commerce.alaska.gov/server/rest/services/Economics_Related/Business_Licenses/MapServer/2';

/** The layer's maxRecordCount. */
const PAGE_SIZE = 2000;

/** One request a second: the layer is a state server, and ~45 requests take under a minute. */
export function liveStateArcgisFetcher(): FetchJson {
  return liveJsonFetcher({
    pacer: new Pacer({ rate: 1, service: "the State of Alaska's ArcGIS server" }),
    timeoutMs: 120_000,
    attempts: 4,
    backoffMs: 5000,
  });
}

export interface ScrapeStateLicensesOptions {
  dbPath: string;
  scrapeDate?: IsoDate;
  /** For tests: answers the layer's queries. */
  fetchJson?: FetchJson;
}

/** Resolves to true iff every error-severity check passed and the table was replaced. */
export async function scrapeStateLicenses(options: ScrapeStateLicensesOptions): Promise<boolean> {
  const scrapeDate = options.scrapeDate ?? todayUtc();
  const startedAt = toSqlTimestamp(new Date());
  log.info(`=== anchorage-housing state business license scrape: ${scrapeDate} ===`);

  const db = await connect(options.dbPath);
  try {
    let features;
    try {
      ({ features } = await fetchLayer(STATE_BUSINESS_LICENSES_LAYER, {
        fetchJson: options.fetchJson ?? liveStateArcgisFetcher(),
        pageSize: PAGE_SIZE,
        returnGeometry: true,
      }));
    } catch (err) {
      const summary = `fetching the layer failed: ${describeError(err)}`;
      log.error(summary);
      await logRun(db, failedRunRow(scrapeDate, startedAt, summary));
      return false;
    }
    log.info(`fetched ${features.length} licenses`);

    const rows = features.map((feature) => toRow(feature, scrapeDate));
    const checks = runLayerChecks(features, rows);
    if (!report(checks)) {
      const failed = checks.filter((c) => !c.passed && c.severity === 'error').map((c) => c.name);
      const summary = `the layer failed ${failed.join(', ')}; state_business_licenses was not replaced`;
      log.error(summary);
      await logRun(db, failedRunRow(scrapeDate, startedAt, summary));
      log.info(`=== state business license scrape ${scrapeDate}: FAILED ===`);
      return false;
    }

    const written = await db.transaction(async () => {
      const count = await replaceLicenses(db, rows);
      await logRun(db, {
        scrapeDate,
        runStartedAt: startedAt,
        runFinishedAt: toSqlTimestamp(new Date()),
        licensesWritten: count,
        errorSummary: null,
      });
      return count;
    });
    log.info(`state_business_licenses: ${written} licenses`);
    log.info(`=== state business license scrape ${scrapeDate}: PASSED ===`);
    return true;
  } finally {
    db.close();
  }
}

function failedRunRow(scrapeDate: IsoDate, startedAt: string, errorSummary: string): RunRow {
  return {
    scrapeDate,
    runStartedAt: startedAt,
    runFinishedAt: toSqlTimestamp(new Date()),
    licensesWritten: null,
    errorSummary,
  };
}
