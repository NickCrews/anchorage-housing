/** The published Parquet files, which must hold everything the pages read. */
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DuckDBInstance } from '@duckdb/node-api';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';
import { assumedStatements } from '@anchorage-housing/booking-model/estimates';
import { connectTest } from '@anchorage-housing/db/testDatabase';
import { FMR_ROWS_SQL, OFFER_ROWS_SQL } from '@anchorage-housing/price-model/rows';
import { CASES_SQL, LEFT_OUT_SQL, SUMMARY_SQL } from '@anchorage-housing/registration-problems/sql';

import { buildSiteCache, type SiteCacheIndex } from '../siteCache/build';
import { REGISTRATION_MIX_SQL } from '../src/queries/coverage';
import { DWELLING_FACTS_SQL } from '../src/queries/dwellings';
import { TIMELINE_RUNS_SQL, timelineNightsSql, timelineOpenSql } from '../src/queries/estimates';
import { INCENTIVE_DWELLINGS_SQL } from '../src/queries/incentive';
import * as linkage from '../src/queries/linkage';
import { GROUPS_READ_SQL } from '../src/queries/offers';
import { COUNCIL_DWELLINGS_SQL, OWNED_DWELLINGS_SQL, OWNERS_AND_OPERATORS_SQL } from '../src/queries/owners';
import { evidenceSql, movedSql, recordSql } from '../src/queries/profile';
import { buildRecordEstimates } from '../src/queries/records';
import * as stock from '../src/queries/stock';
import * as taxes from '../src/queries/taxes';
import { RECORD_TYPES } from '../src/records/types';
import { areaOf } from '../src/reports/areas';
import { ANN, seedCity } from './city';
import { Site } from './site';

let dir: string;
let index: SiteCacheIndex;
/** A database with the published files and nothing else, as the page has. */
let page: Site;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-site-cache-'));
  const database = join(dir, 'published.duckdb');
  const db = await connectTest(database);
  await seedCity(db, dir);
  db.close();
  await buildSiteCache(database, join(dir, 'cache'));
  index = JSON.parse(await readFile(join(dir, 'cache/latest.json'), 'utf8')) as SiteCacheIndex;
  page = new Site(await (await DuckDBInstance.create(':memory:')).connect());
  for (const table of index.tables) await page.run(`CREATE TABLE ${table} AS SELECT * FROM '${join(dir, 'cache', index.version, table)}.parquet'`);
});
afterAll(async () => {
  page.close();
  await rm(dir, { recursive: true, force: true });
});

it('has a file for each table it lists', async () => {
  expect((await readdir(join(dir, 'cache', index.version))).toSorted()).toEqual(index.tables.map((t) => `${t}.parquet`).toSorted());
});

it('leaves out which voter an owner was matched to', () => {
  expect(index.tables.filter((t) => t.startsWith('who_'))).toEqual(['who_dwellings', 'who_listings', 'who_people']);
});

it('says of no parcel who we think lives there', async () => {
  expect(index.tables.filter((t) => t.startsWith('stock_'))).toEqual(['stock_holdings', 'stock_owner_cells', 'stock_tax_cells', 'stock_values', 'stock_voter_cells']);
  const columns = await page.rows<{ name: string }>(`SELECT column_name AS name FROM duckdb_columns() WHERE table_name = 'stock_values'`);
  expect(columns.map((c) => c.name).filter((name) => ['owner_id', 'lives_here', 'sign', 'has_voter', 'place', 'kind'].includes(name))).toEqual([]);
});

it("answers the pages' queries", async () => {
  const queries = [
    ...RECORD_TYPES.map((type) => recordSql(type, '10')),
    evidenceSql(ANN),
    movedSql('person', ANN),
    ...[DWELLING_FACTS_SQL, OWNED_DWELLINGS_SQL, OWNERS_AND_OPERATORS_SQL, COUNCIL_DWELLINGS_SQL, INCENTIVE_DWELLINGS_SQL],
    ...[REGISTRATION_MIX_SQL],
    ...[TIMELINE_RUNS_SQL, timelineNightsSql('10'), timelineOpenSql('10')],
    ...[OFFER_ROWS_SQL, GROUPS_READ_SQL, FMR_ROWS_SQL, CASES_SQL, SUMMARY_SQL, LEFT_OUT_SQL],
    ...[stock, taxes].flatMap((queries) => Object.entries(queries).flatMap(([name, query]) => (name.endsWith('_SQL') && typeof query === 'string' ? [query] : []))),
    ...[stock.holdingsSql, stock.typeValuesSql, taxes.homeValuesSql, taxes.averageHouseSql, taxes.topParcelsSql].map((sql) => sql(areaOf('Downtown').where)),
    ...[taxes.findParcelsSql('1 main'), taxes.similarSql({ class: 'Houses', dwellings: 1, lot_size: 8000, year_built: null })],
    ...Object.values(linkage).filter((query) => typeof query === 'string'),
  ].filter((query) => query !== null);
  for (const query of queries) await page.rows(query);
  expect(await page.one(recordSql('listing', '10'))).toMatchObject({ registration: 'Registered' });
});

it('can rebuild the estimates when the reader changes what they assume', async () => {
  for (const { sql } of assumedStatements(DEFAULT_ASSUMPTIONS)) await page.run(sql);
  await buildRecordEstimates(page, DEFAULT_ASSUMPTIONS);
  expect(await page.rows('SELECT id FROM records_listings')).not.toEqual([]);
});
