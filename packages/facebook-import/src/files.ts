/**
 * The published Facebook tables as files, one Parquet file per table. The
 * private archive stays on the machine that runs the import; these files are
 * how its result reaches the published database. They hold only what the
 * `facebook_` tables hold.
 *
 * - `facebook_*.parquet`: the seven tables an import replaces, whole.
 * - `facebook_import_runs.parquet`: the one row of the import they came from.
 * - `muni_address_geocodes.parquet`: the geocodes of the offers' addresses.
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import { todayUtc } from '@anchorage-housing/utils/dates';
import { log } from '@anchorage-housing/utils/log';

import { addressesInMuni, geocodeOfferAddresses, type GeocodeOptions, type PlacedOffers } from './geocode.ts';
import { emptyTable, geocodedAddresses, recordGeocodes } from './store.ts';

/** The tables an import replaces whole. */
export const REPLACED_TABLES = [
  'facebook_post_occurrences',
  'facebook_offers',
  'facebook_offer_prices',
  'facebook_offer_excerpts',
  'facebook_post_classifications',
  'facebook_groups',
  'facebook_fetch_windows',
] as const;

const RUNS = 'facebook_import_runs';
const GEOCODES = 'muni_address_geocodes';

function fileOf(dir: string, table: string): string {
  return `'${join(dir, `${table}.parquet`).replaceAll("'", "''")}'`;
}

/** Write the published tables to `dir`, sorted so that the same rows give the same files. */
export async function saveTables(db: Database, dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const queries: [string, string][] = [
    ...REPLACED_TABLES.map((table): [string, string] => [table, `FROM ${table}`]),
    [RUNS, `FROM ${RUNS} WHERE error_summary IS NULL ORDER BY run_started_at DESC LIMIT 1`],
    [GEOCODES, `FROM ${GEOCODES} WHERE address IN (SELECT address FROM facebook_offers)`],
  ];
  for (const [table, query] of queries) {
    await db.run(`COPY (FROM (${query}) ORDER BY ALL) TO ${fileOf(dir, table)} (FORMAT parquet, COMPRESSION zstd)`);
  }
}

async function columnsOf(db: Database, from: string): Promise<string> {
  const columns = await db.rows<{ column_name: string }>(`SELECT column_name FROM (DESCRIBE FROM ${from})`);
  return columns.map((c) => c.column_name).join(', ');
}

/**
 * Replace the `facebook_` tables with the files `saveTables` wrote to `dir`,
 * add the geocodes the database lacks a match for, and log the import they came from, in
 * one transaction. Throws, leaving the database as it was, when a file's
 * columns differ from its table's or the posts are not the number the import
 * wrote. Loading the same files again changes nothing.
 */
export async function loadFacebookTables(options: { dbPath: string; dir: string }): Promise<boolean> {
  const { dbPath, dir } = options;
  const db = await connect(dbPath);
  try {
    for (const table of [...REPLACED_TABLES, RUNS, GEOCODES]) {
      const [inFile, inTable] = [await columnsOf(db, fileOf(dir, table)), await columnsOf(db, table)];
      if (inFile !== inTable) {
        throw new Error(`${table}.parquet has columns ${inFile}; the table has ${inTable}. Run the import again with --save`);
      }
    }
    const written = await db.value(`SELECT post_occurrences_written FROM ${fileOf(dir, RUNS)}`);
    const posts = await db.count(`SELECT count(*) FROM ${fileOf(dir, 'facebook_post_occurrences')}`);
    if (posts === 0 || posts !== Number(written)) {
      throw new Error(`the files hold ${posts} posts, but their import wrote ${written}`);
    }
    await db.transaction(async () => {
      for (const table of REPLACED_TABLES) {
        await emptyTable(db, table);
        await db.run(`INSERT INTO ${table} FROM ${fileOf(dir, table)}`);
      }
      await db.run(
        `DELETE FROM ${GEOCODES} WHERE matched_address IS NULL
           AND address IN (SELECT address FROM ${fileOf(dir, GEOCODES)} WHERE matched_address IS NOT NULL)`,
      );
      await db.run(
        `INSERT INTO ${GEOCODES} FROM ${fileOf(dir, GEOCODES)} WHERE address NOT IN (SELECT address FROM ${GEOCODES})`,
      );
      await db.run(
        `INSERT INTO ${RUNS} FROM ${fileOf(dir, RUNS)} WHERE run_started_at NOT IN (SELECT run_started_at FROM ${RUNS})`,
      );
    });
    log.info(`loaded ${posts} posts from ${dir}`);
    return true;
  } finally {
    db.close();
  }
}

/**
 * Ask the geocoder about the saved offers' addresses that have no match in
 * the database, after loading the files into it, and save the answers in
 * `dir`. This needs only the files, not the private archive.
 */
export async function geocodeSavedTables(options: { dbPath: string; dir: string; geocode?: GeocodeOptions }): Promise<boolean> {
  const { dbPath, dir } = options;
  await loadFacebookTables({ dbPath, dir });
  const db = await connect(dbPath);
  try {
    const placed: PlacedOffers = {
      groups: await db.rows('SELECT group_id AS "groupId", place_hint AS "placeHint" FROM facebook_groups'),
      postOccurrences: await db.rows('SELECT post_occurrence_id AS "postOccurrenceId", group_id AS "groupId" FROM facebook_post_occurrences'),
      offers: await db.rows('SELECT post_occurrence_id AS "postOccurrenceId", address, place_hint AS "placeHint" FROM facebook_offers'),
    };
    const addresses = addressesInMuni(placed, await geocodedAddresses(db));
    const geocodes = await geocodeOfferAddresses(addresses, todayUtc(), options.geocode);
    await db.transaction(() => recordGeocodes(db, geocodes));
    await saveTables(db, dir);
    log.info(`geocoded ${geocodes.filter((g) => g.matchedAddress).length} of ${addresses.length} addresses without a match; saved in ${dir}`);
    return true;
  } finally {
    db.close();
  }
}
