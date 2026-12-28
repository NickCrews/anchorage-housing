/**
 * The voter list load: read the statewide voter list the Division of
 * Elections provides as a CSV, check it, then replace `state_voters` and log
 * the load in one transaction.
 *
 * The Division provides the list on request, for a fee, so there is no URL to
 * fetch on a schedule: a load reads the file it is given, a CSV or a gzipped
 * one. It takes the Division's file, or one that `strip.ts` made for `voter_lists/`.
 */

import { connect } from '@anchorage-housing/db/connect';
import { report } from '@anchorage-housing/utils/checks';
import { toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError, log } from '@anchorage-housing/utils/log';

import { runSourceChecks } from './checks.ts';
import { logRun, readSource, replaceVoters, type RunRow } from './store.ts';

export interface ScrapeVotersOptions {
  dbPath: string;
  scrapeDate?: IsoDate;
  /** The voter list: a CSV file, or a gzipped one (`.csv.gz`). */
  sourcePath?: string;
  /** The date the Division produced the list; read from the file name when absent. */
  listDate?: IsoDate;
  /** Fewer voters than this fails the load; `MIN_VOTERS` by default. Tests pass a small one. */
  minVoters?: number;
}

/**
 * Resolves to true iff every error-severity check passed and the table was
 * replaced. A file that fails a check leaves `state_voters` as it was.
 */
export async function scrapeVoters(options: ScrapeVotersOptions): Promise<boolean> {
  const scrapeDate = options.scrapeDate ?? todayUtc();
  const path = options.sourcePath;
  if (!path) throw new Error('the voter list load needs the file: --source PATH');
  const startedAt = toSqlTimestamp(new Date());
  log.info(`=== anchorage-housing voter list load: ${scrapeDate} ===`);

  const db = await connect(options.dbPath);
  let sourceName = path;
  try {
    const source = await readSource(db, path, options.listDate);
    sourceName = source.sourceName;
    log.info(`read ${source.sourceName}`);

    const checks = await runSourceChecks(db, source, options.minVoters);
    if (!report(checks)) {
      const failed = checks.filter((c) => !c.passed && c.severity === 'error').map((c) => c.name);
      const summary = `the file failed ${failed.join(', ')}; state_voters was not replaced`;
      log.error(summary);
      await logRun(db, failedRunRow(scrapeDate, startedAt, sourceName, source.listDate, summary));
      log.info(`=== voter list load ${scrapeDate}: FAILED ===`);
      return false;
    }

    const written = await db.transaction(async () => {
      const count = await replaceVoters(db);
      await logRun(db, {
        scrapeDate,
        runStartedAt: startedAt,
        runFinishedAt: toSqlTimestamp(new Date()),
        sourceName: source.sourceName,
        listDate: source.listDate,
        votersWritten: count,
        errorSummary: null,
      });
      return count;
    });
    log.info(`state_voters: ${written} voters, list of ${source.listDate}`);
    log.info(`=== voter list load ${scrapeDate}: PASSED ===`);
    return true;
  } catch (err) {
    log.error(`voter list load failed: ${describeError(err)}`);
    await logRun(db, failedRunRow(scrapeDate, startedAt, sourceName, null, describeError(err)));
    throw err;
  } finally {
    db.close();
  }
}

function failedRunRow(
  scrapeDate: IsoDate,
  startedAt: string,
  sourceName: string,
  listDate: IsoDate | null,
  errorSummary: string,
): RunRow {
  return {
    scrapeDate,
    runStartedAt: startedAt,
    runFinishedAt: toSqlTimestamp(new Date()),
    sourceName,
    listDate,
    votersWritten: null,
    errorSummary,
  };
}
