/** The page's database, as `queries/` uses it, and its tables that are built on demand, once per page load however many callers ask. */
import type { Assumptions } from '@anchorage-housing/booking-model/assumptions';
import type { DuckDbConnector } from '@sqlrooms/duckdb';

import type { SiteDatabase } from '../queries/database';
import { prepareNames, prepareReview } from '../queries/names';
import { prepareOwners } from '../queries/owners';
import { buildRecordEstimates, prepareRecords } from '../queries/records';
import { prepareStock } from '../queries/stock';
import { createTable, materialize } from './keptTables';

export const siteDatabase = (connector: DuckDbConnector): SiteDatabase => ({
  run: async (sql) => void (await connector.execute(sql).result),
  rows: async <T>(sql: string) => (await connector.query(sql)).toArray().map((row) => row.toJSON() as T),
  createTable: (table, statement) => createTable(connector, table, statement),
  materialize: (view) => materialize(connector, view),
});

let names: Promise<void> | null = null;
let review: Promise<void> | null = null;
let records: Promise<void> | null = null;
let owners: Promise<void> | null = null;
let stock: Promise<void> | null = null;

/** The views of names and who they are. */
const ensureNames = (connector: DuckDbConnector): Promise<void> => (names ??= prepareNames(siteDatabase(connector)));

/** Those, and the views of what is left to link, for the linkage page. */
export const ensureLinkage = (connector: DuckDbConnector): Promise<void> => (review ??= ensureNames(connector).then(() => prepareReview(siteDatabase(connector))));

/** The `records_*` tables. */
export const ensureRecords = (connector: DuckDbConnector, assumptions: Assumptions): Promise<void> =>
  (records ??= ensureNames(connector).then(() => prepareRecords(siteDatabase(connector), assumptions)));

/** The owners report's `who_*` tables. The record tables must be ready. */
export const ensureOwners = (connector: DuckDbConnector): Promise<void> => (owners ??= prepareOwners(siteDatabase(connector)));

/** The `stock_*` tables of the reports on all housing. The record tables must be ready. */
export const ensureStock = (connector: DuckDbConnector): Promise<void> => (stock ??= prepareStock(siteDatabase(connector)));

/** Brings the records' estimates up to date with `est_listing_months`, if the records have been built. */
export async function rebuildRecordEstimates(connector: DuckDbConnector, assumptions: Assumptions): Promise<void> {
  if (!records) return;
  await records;
  await buildRecordEstimates(siteDatabase(connector), assumptions);
}
