/**
 * Writes for the Facebook import. The tables are defined in
 * `@anchorage-housing/db/schema`.
 */

import type { Database } from '@anchorage-housing/db/database';
import {
  facebookFetchWindows,
  facebookGroups,
  facebookImportRuns,
  facebookOfferPrices,
  facebookOfferExcerpts,
  facebookOffers,
  facebookPostClassifications,
  facebookPostOccurrences,
  muniAddressGeocodes,
} from '@anchorage-housing/db/schema';

import type { Rows } from './rows.ts';

export type RunRow = typeof facebookImportRuns.$inferInsert;
export type GeocodeRow = typeof muniAddressGeocodes.$inferInsert;

/**
 * Empty the table. Dropped and recreated from its own DDL
 * rather than emptied with DELETE, which grows a DuckDB file by the deleted
 * keys' index blocks.
 */
export async function emptyTable(db: Database, name: string): Promise<void> {
  const ddl = await db.value(
    'SELECT sql FROM duckdb_tables() ' +
      "WHERE database_name = current_database() AND schema_name = 'main' AND table_name = ?",
    [name],
  );
  if (typeof ddl !== 'string') throw new Error(`${name} does not exist`);
  await db.run(`DROP TABLE ${name}`);
  await db.run(ddl);
}

async function replaceTable<T extends Parameters<Database['appendRows']>[0]>(
  db: Database,
  name: string,
  table: T,
  rows: readonly T['$inferInsert'][],
): Promise<void> {
  await emptyTable(db, name);
  await db.appendRows(table, rows);
}

/** Replace the published Facebook tables with `rows`. */
export async function replaceFacebookTables(db: Database, rows: Rows): Promise<void> {
  await replaceTable(db, 'facebook_post_occurrences', facebookPostOccurrences, rows.postOccurrences);
  await replaceTable(db, 'facebook_offers', facebookOffers, rows.offers);
  await replaceTable(db, 'facebook_offer_prices', facebookOfferPrices, rows.prices);
  await replaceTable(db, 'facebook_offer_excerpts', facebookOfferExcerpts, rows.excerpts);
  await replaceTable(db, 'facebook_post_classifications', facebookPostClassifications, rows.classifications);
  await replaceTable(db, 'facebook_groups', facebookGroups, rows.groups);
  await replaceTable(db, 'facebook_fetch_windows', facebookFetchWindows, rows.fetchWindows);
}

/** Addresses the geocoder has matched. The others are asked about again. */
export async function geocodedAddresses(db: Database): Promise<Set<string>> {
  const rows = await db.rows<{ address: string }>('SELECT address FROM muni_address_geocodes WHERE matched_address IS NOT NULL');
  return new Set(rows.map((r) => r.address));
}

/** Store geocodes. A row replaces any earlier row for the same address. */
export async function recordGeocodes(db: Database, geocodes: readonly GeocodeRow[]): Promise<void> {
  if (!geocodes.length) return;
  await db.run('CREATE OR REPLACE TEMP TABLE stg_fb_geocodes AS SELECT * FROM muni_address_geocodes LIMIT 0');
  await db.appendRows(muniAddressGeocodes, geocodes, { into: 'stg_fb_geocodes' });
  await db.run('DELETE FROM muni_address_geocodes WHERE address IN (SELECT address FROM stg_fb_geocodes)');
  await db.run('INSERT INTO muni_address_geocodes SELECT * FROM stg_fb_geocodes');
  await db.run('DROP TABLE stg_fb_geocodes');
}

export async function logRun(db: Database, row: RunRow): Promise<void> {
  await db.appendRows(facebookImportRuns, [row]);
}
