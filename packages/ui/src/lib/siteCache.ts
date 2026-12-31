/**
 * The site's tables: one Parquet file each, built from the published database
 * by `siteCache/build.ts` and loaded into the page's DuckDB when a query first
 * names them.
 */
import { isWasmDuckDbConnector, type DuckDbConnector } from '@sqlrooms/duckdb';

const FOLDER = `${import.meta.env.BASE_URL}site-cache/${__SITE_CACHE_KEY__}/`;

/** Where the tables this page load reads are. The same for the whole visit, so no two are of different days. */
interface SiteCache {
  folder: string;
  tables: Set<string>;
}

async function fetched(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not fetch ${url} (${response.status}).`);
  return response;
}

async function readIndex(): Promise<SiteCache> {
  const { version, tables } = (await (await fetched(`${FOLDER}latest.json`)).json()) as { version: string; tables: string[] };
  return { folder: `${FOLDER}${version}/`, tables: new Set(tables) };
}

let opened: Promise<SiteCache> | null = null;

/** Finds the latest tables, once per page load. After a failure the next call tries again. */
export const openSiteCache = (): Promise<SiteCache> =>
  (opened ??= readIndex().catch((err: unknown) => {
    opened = null;
    throw err;
  }));

async function loadTable(connector: DuckDbConnector, url: string, table: string): Promise<void> {
  if (!isWasmDuckDbConnector(connector)) throw new Error('Expected the in-browser (WASM) DuckDB connector.');
  const file = `${table}.parquet`;
  const bytes = await (await fetched(url)).arrayBuffer();
  await connector.getDb().registerFileBuffer(file, new Uint8Array(bytes));
  await connector.execute(`CREATE OR REPLACE TABLE ${table} AS SELECT * FROM read_parquet('${file}')`).result;
  await connector.getDb().dropFile(file);
}

const loaded = new Map<string, Promise<void>>();

/** Loads the tables `sql` names that are not loaded yet. Any word that is a table's name counts, so it may load one too many, never one too few. */
async function loadTables(connector: DuckDbConnector, sql: string): Promise<void> {
  const { folder, tables } = await openSiteCache();
  const named = [...new Set(sql.match(/\w+/g))].filter((word) => tables.has(word));
  await Promise.all(
    named.map((table) => {
      const loading =
        loaded.get(table) ??
        loadTable(connector, `${folder}${table}.parquet`, table).catch((err: unknown) => {
          loaded.delete(table);
          throw err;
        });
      loaded.set(table, loading);
      return loading;
    }),
  );
}

/** Runs a query, loading the tables it reads first. */
export async function query(connector: DuckDbConnector, sql: string) {
  await loadTables(connector, sql);
  return connector.query(sql);
}

/** Runs a statement, loading the tables it reads or replaces first. */
export async function run(connector: DuckDbConnector, sql: string): Promise<void> {
  await loadTables(connector, sql);
  await connector.execute(sql).result;
}
