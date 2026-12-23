/**
 * The Facebook import: validate every bundle in the private archive, parse
 * each distinct post text (reusing cached results), build the published
 * rows, geocode the addresses of offers in the Muni, check the rows, then
 * replace the facebook_ tables and log the import in one transaction.
 *
 * The archive is `data/private/facebook` by default:
 *
 * - `exports/<bundle_id>/`: bundles, as `packages/facebook-export` specifies.
 * - `parse-cache/`: parse results by parser and text key.
 *
 * None of it is published. With `saveDir`, the published tables are also
 * written there as files, which `loadFacebookTables` loads elsewhere. Each import rebuilds the tables from every
 * bundle, so dropping a bundle from the archive drops its posts.
 */

import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { connect } from '@anchorage-housing/db/connect';
import { Database } from '@anchorage-housing/db/database';
import { readBundle, type Bundle } from '@anchorage-housing/facebook-export/bundle';
import { validateBundle } from '@anchorage-housing/facebook-export/validate';
import { parseWithCache } from '@anchorage-housing/facebook-parser/cache';
import type { Parser, PostText } from '@anchorage-housing/facebook-parser/types';
import { report } from '@anchorage-housing/utils/checks';
import { toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError, log } from '@anchorage-housing/utils/log';

import { hashText } from './anonymize.ts';
import { runChecks } from './checks.ts';
import { addressesInMuni, geocodeOfferAddresses, type GeocodeOptions } from './geocode.ts';
import { buildRows, mergeBundles } from './rows.ts';
import { saveTables } from './files.ts';
import { geocodedAddresses, logRun, recordGeocodes, replaceFacebookTables, type RunRow } from './store.ts';

export const DEFAULT_ARCHIVE_DIR = 'data/private/facebook';

export interface ImportFacebookOptions {
  dbPath: string;
  parser: Parser;
  archiveDir?: string;
  importDate?: IsoDate;
  /** Parse at most this many new texts; the rest are published without offers. Default no limit. */
  parseLimit?: number;
  /** Skip geocoding, e.g. offline. */
  skipGeocoding?: boolean;
  geocode?: GeocodeOptions;
  /** Also save the published tables as files in this directory; see `files.ts`. */
  saveDir?: string;
}

/** Bundle directories in the archive, by name. */
export function bundleDirs(archiveDir: string): string[] {
  const exports = join(archiveDir, 'exports');
  return readdirSync(exports)
    .map((name) => join(exports, name))
    .filter((dir) => statSync(dir).isDirectory())
    .sort();
}

/**
 * Resolves to true iff every bundle validated, every error-severity check
 * passed and the tables were replaced.
 */
export async function importFacebook(options: ImportFacebookOptions): Promise<boolean> {
  const importDate = options.importDate ?? todayUtc();
  const archiveDir = options.archiveDir ?? DEFAULT_ARCHIVE_DIR;
  const startedAt = toSqlTimestamp(new Date());
  const parser = options.parser;
  const parserName = `${parser.name}@${parser.version}`;
  log.info(`=== anchorage-housing Facebook import: ${importDate}, parser ${parserName} ===`);

  const db = await connect(options.dbPath);
  const failed = async (summary: string, bundleIds: string | null) => {
    log.error(summary);
    await logRun(db, failedRun(importDate, startedAt, bundleIds, parserName, summary));
    log.info(`=== Facebook import ${importDate}: FAILED ===`);
    return false;
  };
  try {
    // ---- read phase --------------------------------------------------------
    const dirs = bundleDirs(archiveDir);
    if (!dirs.length) return await failed(`no bundles in ${join(archiveDir, 'exports')}`, null);
    const bundles: Bundle[] = [];
    const scratch = await Database.open(':memory:');
    try {
      for (const dir of dirs) {
        const checks = await validateBundle(dir);
        log.info(`bundle ${dir}:`);
        if (!report(checks)) return await failed(`bundle ${dir} failed validation`, null);
        bundles.push(await readBundle(scratch, dir));
      }
    } finally {
      scratch.close();
    }
    const merged = mergeBundles(bundles);
    const bundleIds = merged.bundleIds.join(',');
    log.info(`${merged.posts.length} posts from ${bundles.length} bundles`);

    // ---- parse phase -------------------------------------------------------
    const texts: PostText[] = merged.posts
      .filter((p) => p.text)
      .map((p) => ({ textKey: hashText(p.text), text: p.text, postedOn: p.post.posted_at?.slice(0, 10) ?? null }));
    const parse = await parseWithCache(parser, texts, join(archiveDir, 'parse-cache'), {
      ...(options.parseLimit !== undefined ? { limit: options.parseLimit } : {}),
    });

    const rows = buildRows(merged, parse.parsed, parserName);
    const checks = runChecks(rows, merged);
    if (!report(checks)) {
      const names = checks.filter((c) => !c.passed && c.severity === 'error').map((c) => c.name);
      return await failed(`the rows failed ${names.join(', ')}; the facebook_ tables were not replaced`, bundleIds);
    }

    // ---- geocode phase -----------------------------------------------------
    const geocodes = options.skipGeocoding
      ? []
      : await geocodeOfferAddresses(addressesInMuni(rows, await geocodedAddresses(db)), importDate, options.geocode);

    // ---- write phase -------------------------------------------------------
    await db.transaction(async () => {
      await replaceFacebookTables(db, rows);
      await recordGeocodes(db, geocodes);
      await logRun(db, {
        importDate,
        runStartedAt: startedAt,
        runFinishedAt: toSqlTimestamp(new Date()),
        bundleIds,
        parser: parserName,
        postOccurrencesWritten: rows.postOccurrences.length,
        offersWritten: rows.offers.length,
        textsParsed: parse.parsedNow,
        textsFromCache: parse.fromCache,
        addressesGeocoded: geocodes.length,
        errorSummary: null,
      });
    });
    log.info(
      `facebook_post_occurrences: ${rows.postOccurrences.length}; facebook_offers: ${rows.offers.length}; ` +
        `prices: ${rows.prices.length}; geocoded ${geocodes.filter((g) => g.matchedAddress).length} of ${geocodes.length} new addresses`,
    );
    if (options.saveDir) {
      await saveTables(db, options.saveDir);
      log.info(`saved the published tables in ${options.saveDir}`);
    }
    log.info(`=== Facebook import ${importDate}: PASSED ===`);
    return true;
  } catch (err) {
    log.error(`Facebook import failed: ${describeError(err)}`);
    await logRun(db, failedRun(importDate, startedAt, null, parserName, describeError(err)));
    throw err;
  } finally {
    db.close();
  }
}

function failedRun(importDate: IsoDate, startedAt: string, bundleIds: string | null, parser: string, errorSummary: string): RunRow {
  return {
    importDate,
    runStartedAt: startedAt,
    runFinishedAt: toSqlTimestamp(new Date()),
    bundleIds,
    parser,
    postOccurrencesWritten: null,
    offersWritten: null,
    textsParsed: null,
    textsFromCache: null,
    addressesGeocoded: null,
    errorSummary,
  };
}
