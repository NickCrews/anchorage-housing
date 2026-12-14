/**
 * The new-housing scrape: read every permit on the Muni's Dwelling Units
 * Dashboard, check them, then record what changed since the last scrape and
 * log the scrape in one transaction.
 */

import { connect } from '@anchorage-housing/db/connect';
import { liveDashboardFetcher, type Dashboard, type FetchDashboard } from '@anchorage-housing/permits-client/dashboard';
import { report } from '@anchorage-housing/utils/checks';
import { toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError, log } from '@anchorage-housing/utils/log';

import { dashboardProblems, runNewHousingChecks } from './checks.ts';
import { logNewHousingRun, recordPermits, type NewHousingRunRow } from './newHousingStore.ts';

export interface ScrapeNewHousingOptions {
  dbPath: string;
  scrapeDate?: IsoDate;
  /** Read the dashboard; the live Power BI report by default. */
  fetchDashboard?: FetchDashboard;
}

/**
 * Resolves to true iff the dashboard was read, its permits passed their
 * checks and were stored, and every error-severity check on the stored
 * versions passed.
 */
export async function scrapeNewHousing(options: ScrapeNewHousingOptions): Promise<boolean> {
  const scrapeDate = options.scrapeDate ?? todayUtc();
  const fetchDashboard = options.fetchDashboard ?? liveDashboardFetcher();
  const startedAt = toSqlTimestamp(new Date());
  log.info(`=== anchorage-housing new-housing scrape: ${scrapeDate} ===`);

  const db = await connect(options.dbPath);
  let dashboard: Dashboard | undefined;
  try {
    // ---- read phase ------------------------------------------------------
    dashboard = await fetchDashboard();
    log.info(`the dashboard lists ${dashboard.permits.length} permits; refreshed ${dashboard.refreshedAt ?? 'at an unknown time'}`);
    const problems = dashboardProblems(dashboard);
    if (problems.length) {
      log.error(`not storing the dashboard: ${problems.join('; ')}`);
      await logNewHousingRun(db, failedRunRow(scrapeDate, startedAt, dashboard, problems.join('; ')));
      log.info(`=== new-housing scrape ${scrapeDate}: FAILED ===`);
      return false;
    }

    // ---- write phase -----------------------------------------------------
    const read = dashboard;
    const counts = await db.transaction(async () => {
      const recorded = await recordPermits(db, scrapeDate, read.permits);
      await logNewHousingRun(db, {
        scrapeDate,
        runStartedAt: startedAt,
        runFinishedAt: toSqlTimestamp(new Date()),
        modelRefreshedAt: read.refreshedAt,
        permitsRead: read.permits.length,
        permitsNew: recorded.new,
        permitsChanged: recorded.changed,
        permitsRemoved: recorded.removed,
        errorSummary: null,
      });
      return recorded;
    });
    log.info(`muni_permit_new_housing: ${counts.new} new, ${counts.changed} changed, ${counts.removed} removed`);

    const ok = report(await runNewHousingChecks(db, scrapeDate, read.refreshedAt));
    log.info(`=== new-housing scrape ${scrapeDate}: ${ok ? 'PASSED' : 'FAILED'} ===`);
    return ok;
  } catch (err) {
    log.error(`new-housing scrape failed: ${describeError(err)}`);
    // After the rollback, so this row is kept.
    await logNewHousingRun(db, failedRunRow(scrapeDate, startedAt, dashboard, describeError(err)));
    throw err;
  } finally {
    db.close();
  }
}

function failedRunRow(
  scrapeDate: IsoDate,
  startedAt: string,
  dashboard: Dashboard | undefined,
  errorSummary: string,
): NewHousingRunRow {
  return {
    scrapeDate,
    runStartedAt: startedAt,
    runFinishedAt: toSqlTimestamp(new Date()),
    modelRefreshedAt: dashboard?.refreshedAt ?? null,
    permitsRead: dashboard?.permits.length ?? null,
    permitsNew: null,
    permitsChanged: null,
    permitsRemoved: null,
    errorSummary,
  };
}
