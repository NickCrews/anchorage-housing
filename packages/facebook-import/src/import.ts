/**
 * The Facebook import: validate every bundle in the private archive, look
 * up the committed reading of each distinct post text, build the published
 * rows, geocode the addresses of offers in the Muni, check the rows, then
 * replace the facebook_ tables and log the import in one transaction.
 *
 * The archive is `data/private/facebook` by default:
 *
 * - `exports/<bundle_id>/`: bundles, as `packages/facebook-export` specifies.
 * - `unread/`: posts to read and their answers; see `readings.ts`.
 *
 * A post whose text has no reading is published without offers. None of
 * the archive is published. With `saveDir`, the published tables are also
 * written there as files, which `loadFacebookTables` loads elsewhere. Each import rebuilds the tables from every
 * bundle, so dropping a bundle from the archive drops its posts.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { connect } from '@anchorage-housing/db/connect';
import { Database } from '@anchorage-housing/db/database';
import { readBundle, type Bundle } from '@anchorage-housing/facebook-export/bundle';
import { validateBundle } from '@anchorage-housing/facebook-export/validate';
import { parsedPost, READINGS_PATH, readReadings, type Reading } from '@anchorage-housing/facebook-parser/readings';
import type { ParsedPost } from '@anchorage-housing/facebook-parser/types';
import { report } from '@anchorage-housing/utils/checks';
import { toSqlTimestamp, todayUtc, type IsoDate } from '@anchorage-housing/utils/dates';
import { describeError, log } from '@anchorage-housing/utils/log';

import { runChecks } from './checks.ts';
import { addressesInMuni, geocodeOfferAddresses, type GeocodeOptions } from './geocode.ts';
import { buildRows, mergeBundles, postTexts } from './rows.ts';
import { saveTables } from './files.ts';
import { geocodedAddresses, logRun, recordGeocodes, replaceFacebookTables, type RunRow } from './store.ts';

export const DEFAULT_ARCHIVE_DIR = 'data/private/facebook';

export interface ImportFacebookOptions {
  dbPath: string;
  /** The readings file. Default the committed one. */
  readingsPath?: string;
  archiveDir?: string;
  importDate?: IsoDate;
  /** Skip geocoding, e.g. offline. */
  skipGeocoding?: boolean;
  geocode?: GeocodeOptions;
  /** Also save the published tables as files in this directory; see `files.ts`. */
  saveDir?: string;
}

/** The readings in a file, by text key; none when there is no file. */
export function savedReadings(path = READINGS_PATH): Map<string, Reading> {
  return existsSync(path) ? readReadings(readFileSync(path, 'utf8')) : new Map();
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
  log.info(`=== anchorage-housing Facebook import: ${importDate} ===`);

  const db = await connect(options.dbPath);
  const failed = async (summary: string, bundleIds: string | null) => {
    log.error(summary);
    await logRun(db, failedRun(importDate, startedAt, bundleIds, summary));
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

    // ---- readings phase ----------------------------------------------------
    const readings = savedReadings(options.readingsPath);
    const texts = postTexts(merged);
    const parsed = new Map<string, ParsedPost>();
    for (const { textKey, text } of texts) {
      const reading = readings.get(textKey);
      if (reading) parsed.set(textKey, parsedPost(reading, text));
    }
    log.info(`${parsed.size} of ${texts.length} distinct texts have a reading; \`pnpm readings unread\` lists the rest`);

    const rows = buildRows(merged, parsed);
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
        parser: [...new Set([...parsed.values()].map((p) => p.parser))].sort().join(',') || null,
        postOccurrencesWritten: rows.postOccurrences.length,
        offersWritten: rows.offers.length,
        textsParsed: parsed.size,
        textsFromCache: null,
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
    await logRun(db, failedRun(importDate, startedAt, null, describeError(err)));
    throw err;
  } finally {
    db.close();
  }
}

function failedRun(importDate: IsoDate, startedAt: string, bundleIds: string | null, errorSummary: string): RunRow {
  return {
    importDate,
    runStartedAt: startedAt,
    runFinishedAt: toSqlTimestamp(new Date()),
    bundleIds,
    parser: null,
    postOccurrencesWritten: null,
    offersWritten: null,
    textsParsed: null,
    textsFromCache: null,
    addressesGeocoded: null,
    errorSummary,
  };
}
