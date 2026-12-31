/**
 * The database the site's tables are built in. Node runs these modules to build
 * the site cache (`siteCache/build.ts`) and in the tests, and the page runs their queries on
 * DuckDB-WASM, so nothing in `queries/` imports React, Arrow or a connector.
 */

/** The name the published database file is attached under. */
export const ATTACHED_SCHEMA = 'str';

export interface SiteDatabase {
  run(sql: string): Promise<void>;
  rows<T>(sql: string): Promise<T[]>;
}

/** Computes `view` once: replaces it with a table of its rows. */
async function materialize(db: SiteDatabase, view: string): Promise<void> {
  await db.run(`CREATE TABLE ${view}_table AS SELECT * FROM ${view}`);
  await db.run(`DROP VIEW ${view}`);
  await db.run(`ALTER TABLE ${view}_table RENAME TO ${view}`);
}

declare const row: unique symbol;

/** SQL that returns rows of this shape. DATE columns are epoch milliseconds, and integers are numbers. */
export type Query<Row> = string & { readonly [row]?: Row };

/**
 * Recreates each of `views` in the main schema from its own SQL in the
 * attached database, in order, so that it reads the main schema's tables. Those
 * in `materialized` become tables before the views after them are created.
 */
export async function rebind(db: SiteDatabase, views: readonly string[], materialized: ReadonlySet<string>): Promise<void> {
  for (const view of views) {
    const [found] = await db.rows<{ sql: string }>(`SELECT sql FROM duckdb_views() WHERE database_name = '${ATTACHED_SCHEMA}' AND view_name = '${view}'`);
    if (!found) throw new Error(`The database has no ${view} view; it predates it.`);
    await db.run(found.sql.replace(/^CREATE VIEW/, 'CREATE OR REPLACE VIEW'));
    if (materialized.has(view)) await materialize(db, view);
  }
}
