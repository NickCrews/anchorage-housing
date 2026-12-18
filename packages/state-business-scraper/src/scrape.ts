/**
 * The state business scrape: download the Division of Corporations, Business
 * and Professional Licensing's four database files, check them, then replace
 * `state_business_licenses`, `state_entities` and `state_entity_officials`
 * and log the scrape in one transaction.
 */

import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';

import { connect } from '@anchorage-housing/db/connect';
import { report } from '@anchorage-housing/utils/checks';
import { toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { HttpStatusError } from '@anchorage-housing/utils/http';
import { describeError, log } from '@anchorage-housing/utils/log';
import { Pacer } from '@anchorage-housing/utils/pace';
import { withRetries } from '@anchorage-housing/utils/retry';

import { runChecks } from './checks.ts';
import {
  DOWNLOAD_NAMES,
  DOWNLOADS,
  logRun,
  newestLicenseIssueDate,
  replaceTables,
  stageDownloads,
  type DownloadName,
  type RunRow,
} from './store.ts';

/** Saves the file at `url` to `path`. */
export type Download = (url: string, path: string) => Promise<void>;

/** The largest file, the entities, is about 45 MB. */
const DOWNLOAD_TIMEOUT_MS = 600_000;

/** One download at a time, retried. */
export function liveDownload(): Download {
  const pacer = new Pacer({ rate: 0.2, service: "the State of Alaska's database downloads" });
  return (url, path) =>
    withRetries(
      async () => {
        const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
        if (!response.ok || response.body === null) {
          await response.body?.cancel();
          throw new HttpStatusError(response.status, url);
        }
        await pipeline(Readable.fromWeb(response.body as ReadableStream), createWriteStream(path));
      },
      { label: `downloading ${url}`, attempts: 4, backoffMs: 10_000, pacer },
    );
}

export interface ScrapeStateBusinessOptions {
  dbPath: string;
  scrapeDate?: IsoDate;
  /** For tests: saves each download. */
  download?: Download;
}

/** Resolves to true iff every error-severity check passed and the tables were replaced. */
export async function scrapeStateBusiness(options: ScrapeStateBusinessOptions): Promise<boolean> {
  const scrapeDate = options.scrapeDate ?? todayUtc();
  const startedAt = toSqlTimestamp(new Date());
  const download = options.download ?? liveDownload();
  log.info(`=== anchorage-housing state business scrape: ${scrapeDate} ===`);

  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-state-business-'));
  const db = await connect(options.dbPath);
  const fail = async (summary: string): Promise<false> => {
    log.error(summary);
    await logRun(db, {
      scrapeDate,
      runStartedAt: startedAt,
      runFinishedAt: toSqlTimestamp(new Date()),
      licensesWritten: null,
      entitiesWritten: null,
      officialsWritten: null,
      newestLicenseIssueDate: null,
      errorSummary: summary,
    });
    log.info(`=== state business scrape ${scrapeDate}: FAILED ===`);
    return false;
  };
  try {
    const paths = {} as Record<DownloadName, string>;
    for (const name of DOWNLOAD_NAMES) {
      paths[name] = join(dir, `${name}.csv`);
      try {
        await download(DOWNLOADS[name], paths[name]);
      } catch (err) {
        return await fail(`downloading ${name} failed: ${describeError(err)}`);
      }
      log.info(`downloaded ${name}`);
    }

    let read;
    try {
      read = await stageDownloads(db, paths);
    } catch (err) {
      return await fail(`reading the downloads failed: ${describeError(err)}`);
    }

    const checks = await runChecks(db, read, scrapeDate);
    if (!report(checks)) {
      const failed = checks.filter((c) => !c.passed && c.severity === 'error').map((c) => c.name);
      return await fail(`the downloads failed ${failed.join(', ')}; the state_ tables were not replaced`);
    }

    const written = await db.transaction(async () => {
      const counts = await replaceTables(db, scrapeDate);
      const run: RunRow = {
        scrapeDate,
        runStartedAt: startedAt,
        runFinishedAt: toSqlTimestamp(new Date()),
        licensesWritten: counts.state_business_licenses,
        entitiesWritten: counts.state_entities,
        officialsWritten: counts.state_entity_officials,
        newestLicenseIssueDate: await newestLicenseIssueDate(db),
        errorSummary: null,
      };
      await logRun(db, run);
      return counts;
    });
    for (const [table, count] of Object.entries(written)) log.info(`${table}: ${count} rows`);
    log.info(`=== state business scrape ${scrapeDate}: PASSED ===`);
    return true;
  } finally {
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
}
