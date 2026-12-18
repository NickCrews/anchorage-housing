/**
 * The permit scrape: list the detailed reports on Development Services'
 * Permit Activity Reports page, download and parse each one not yet stored,
 * check each against its own totals, then store the ones that pass and log
 * the scrape in one transaction.
 *
 * A report is stored once per URL. The Muni uploading a report again changes
 * its URL, so the new file is read and replaces its month's lines.
 */

import { connect } from '@anchorage-housing/db/connect';
import type { PermitReport } from '@anchorage-housing/permits-client/report';
import {
  liveReportFetcher,
  liveReportList,
  type FetchReport,
  type FetchReportList,
} from '@anchorage-housing/permits-client/reports';
import { report } from '@anchorage-housing/utils/checks';
import { toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError, log, rootCause } from '@anchorage-housing/utils/log';

import { reportProblems, runStoredChecks } from './checks.ts';
import { logRun, storedReportUrls, storeReport, type RunRow } from './store.ts';

export interface ScrapePermitsOptions {
  dbPath: string;
  scrapeDate?: IsoDate;
  /** The reports page's detailed report URLs; the live page by default. */
  listReports?: FetchReportList;
  /** Download and parse one report; muni.org by default. */
  fetchReport?: FetchReport;
}

/**
 * Resolves to true iff every new report was read and passed its checks, and
 * every error-severity check on the stored reports passed. Reports that
 * passed are stored even when another failed.
 */
export async function scrapePermits(options: ScrapePermitsOptions): Promise<boolean> {
  const scrapeDate = options.scrapeDate ?? todayUtc();
  const listReports = options.listReports ?? liveReportList();
  const fetchReport = options.fetchReport ?? liveReportFetcher();
  const startedAt = toSqlTimestamp(new Date());
  log.info(`=== anchorage-housing permit scrape: ${scrapeDate} ===`);

  const db = await connect(options.dbPath);
  try {
    // ---- read phase ------------------------------------------------------
    const urls = await listReports();
    const stored = await storedReportUrls(db);
    // The page lists the newest folder first; read oldest first, so of two
    // new files for one month the one in the newer folder is stored last.
    const unread = urls.filter((url) => !stored.has(url)).reverse();
    log.info(`the reports page links ${urls.length} detailed reports; ${unread.length} not yet stored`);

    const passed: { url: string; report: PermitReport }[] = [];
    const failures: string[] = [];
    for (const url of unread) {
      let parsed: PermitReport;
      try {
        parsed = await fetchReport(url);
      } catch (err) {
        failures.push(`${url}: ${describeError(rootCause(err))}`);
        log.warn(`could not read ${url}: ${describeError(rootCause(err))}`);
        continue;
      }
      const problems = reportProblems(parsed);
      if (problems.length) {
        failures.push(`${url}: ${problems.join('; ')}`);
        log.warn(`not storing ${url}: ${problems.join('; ')}`);
        continue;
      }
      log.info(`read ${parsed.periodStart.slice(0, 7)}: ${parsed.permits.length} permits from ${url}`);
      passed.push({ url, report: parsed });
    }

    // ---- write phase -----------------------------------------------------
    const permitsWritten = await db.transaction(async () => {
      let written = 0;
      for (const { url, report: parsed } of passed) written += await storeReport(db, scrapeDate, url, parsed);
      await logRun(db, {
        scrapeDate,
        runStartedAt: startedAt,
        runFinishedAt: toSqlTimestamp(new Date()),
        reportsListed: urls.length,
        reportsStored: passed.length,
        reportsFailed: failures.length,
        permitsWritten: written,
        errorSummary: failures.length ? `${failures.length} reports not stored: ${failures.join(' | ')}` : null,
      });
      return written;
    });
    log.info(`muni_permits: ${permitsWritten} lines written from ${passed.length} reports`);

    const ok = report(await runStoredChecks(db, scrapeDate)) && failures.length === 0;
    log.info(`=== permit scrape ${scrapeDate}: ${ok ? 'PASSED' : 'FAILED'} ===`);
    return ok;
  } catch (err) {
    log.error(`permit scrape failed: ${describeError(rootCause(err))}`);
    // After the rollback, so this row is kept.
    await logRun(db, failedRunRow(scrapeDate, startedAt, describeError(rootCause(err))));
    throw err;
  } finally {
    db.close();
  }
}

function failedRunRow(scrapeDate: IsoDate, startedAt: string, errorSummary: string): RunRow {
  return {
    scrapeDate,
    runStartedAt: startedAt,
    runFinishedAt: toSqlTimestamp(new Date()),
    reportsListed: null,
    reportsStored: null,
    reportsFailed: null,
    permitsWritten: null,
    errorSummary,
  };
}
