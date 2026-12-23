/**
 * The tables computed from the database, kept in Cache Storage between
 * visits. Estimating bookings and linking records takes many seconds in the
 * browser; reading the results back takes one or two.
 *
 * A kept table is used only for the same database file and the same SQL: its
 * key covers the file's tag and every statement run through `createTable`
 * up to and including its own.
 */
import type { DuckDbConnector } from '@sqlrooms/duckdb';
import { tableToIPC } from 'apache-arrow';

const CACHE = 'anchorage-housing-tables';
const TYPES = 'x-column-types';

/** The open file's tag; null keeps nothing. */
let file: string | null = null;
let statements = '';
/** What `keepTables` has yet to keep. */
const unkept: { key: string; table: string }[] = [];
/** Tables that no longer hold what their statement gives. */
const replaced = new Set<string>();

/** Called when a database file is opened, before any table is created. */
export function startTables(tag: string | null): void {
  file = tag;
  statements = '';
  unkept.length = 0;
  replaced.clear();
}

/** Called before `table` is filled with something other than what `createTable` gave it, so it is not kept. */
export function replacing(table: string): void {
  replaced.add(table);
}

/** `/kept-tables/<file>/<table>/<statements' digest>`. */
async function keyOf(table: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(statements));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${folder()}${table}/${hex}`;
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Types Arrow carries between DuckDB and JS and back unchanged. Others, such as BIGINT, which JS would round, travel as text. */
const DIRECT = new Set(['VARCHAR', 'INTEGER', 'DOUBLE', 'BOOLEAN', 'DATE', 'VARCHAR[]']);

type ColumnType = [name: string, type: string];

/** Where the open file's tables are kept. */
const folder = () => `/kept-tables/${encodeURIComponent(file ?? '')}/`;

async function restore(connector: DuckDbConnector, key: string, table: string): Promise<boolean> {
  try {
    const kept = await (await caches.open(CACHE)).match(key);
    if (!kept) return false;
    const types = JSON.parse(decodeURIComponent(kept.headers.get(TYPES)!)) as ColumnType[];
    const raw = `${table}_kept`;
    await connector.execute(`DROP TABLE IF EXISTS ${raw}`).result;
    await connector.loadArrow(new Uint8Array(await kept.arrayBuffer()), raw);
    const columns = types.map(([name, type]) => (DIRECT.has(type) ? quoted(name) : `${quoted(name)}::${type} AS ${quoted(name)}`));
    await connector.execute(`CREATE OR REPLACE TABLE ${table} AS SELECT ${columns.join(', ')} FROM ${raw}`).result;
    await connector.execute(`DROP TABLE ${raw}`).result;
    return true;
  } catch {
    // Without a readable copy the table is computed.
    return false;
  }
}

/**
 * Creates `table` with `statement`, a `CREATE OR REPLACE TABLE`, or from its
 * kept copy. Call it for the same tables in the same order on every visit.
 */
export async function createTable(connector: DuckDbConnector, table: string, statement: string): Promise<void> {
  statements += `${statement}\n`;
  const key = file && globalThis.crypto?.subtle ? await keyOf(table) : null;
  if (key && (await restore(connector, key, table))) return;
  await connector.execute(statement).result;
  if (key) unkept.push({ key, table });
}

/** Creates a view that later tables read, so a change to it recomputes them. */
export async function createView(connector: DuckDbConnector, statement: string): Promise<void> {
  statements += `${statement}\n`;
  await connector.execute(statement).result;
}

/** Computes `view` once: replaces it with a table of its rows. */
export async function materialize(connector: DuckDbConnector, view: string): Promise<void> {
  const definition = await connector.query(`SELECT sql FROM duckdb_views() WHERE NOT internal AND database_name = current_database() AND view_name = '${view}'`);
  const table = `${view}_table`;
  statements += `${String(definition.getChild('sql')?.get(0))}\n`;
  await createTable(connector, table, `CREATE OR REPLACE TABLE ${table} AS SELECT * FROM ${view}`);
  await connector.execute(`DROP VIEW ${view}`).result;
  await connector.execute(`ALTER TABLE ${table} RENAME TO ${view}`).result;
  const waiting = unkept.find((t) => t.table === table);
  if (waiting) waiting.table = view;
}

/** Keeps every table computed on this visit, and drops the ones kept for another file or older SQL. */
export async function keepTables(connector: DuckDbConnector): Promise<void> {
  if (unkept.length === 0) return;
  const cache = await caches.open(CACHE);
  for (const old of await cache.keys()) if (!old.url.includes(folder())) await cache.delete(old);
  while (unkept.length > 0) {
    const { key, table } = unkept.shift()!;
    const siblings = key.slice(0, key.lastIndexOf('/') + 1);
    for (const old of await cache.keys()) if (old.url.includes(siblings)) await cache.delete(old);
    const described = await connector.query(`SELECT column_name, data_type FROM duckdb_columns() WHERE database_name = current_database() AND table_name = '${table}' ORDER BY column_index`);
    const types = described.toArray().map((r): ColumnType => [String(r.column_name), String(r.data_type)]);
    const columns = types.map(([name, type]) => (DIRECT.has(type) ? quoted(name) : `${quoted(name)}::VARCHAR AS ${quoted(name)}`));
    const rows = await connector.query(`SELECT ${columns.join(', ')} FROM ${table}`);
    if (replaced.has(table)) continue;
    await cache.put(key, new Response(tableToIPC(rows, 'stream') as BodyInit, { headers: { [TYPES]: encodeURIComponent(JSON.stringify(types)) } }));
  }
}
