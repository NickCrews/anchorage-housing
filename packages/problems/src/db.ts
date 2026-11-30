import * as duckdb from '@duckdb/duckdb-wasm';
import { useEffect, useState } from 'react';

/** Served by `vite.config.ts` in dev and by the Worker in production. */
const DB_URL = '/anchorage_str.duckdb';
const DB_FILE = 'anchorage_str.duckdb';

/**
 * Starts DuckDB in a web worker, fetches the database and attaches it
 * read-only as the default catalog. The DuckDB bundles load from jsDelivr:
 * each `.wasm` is over the 25 MiB limit on a Workers static asset.
 */
async function open(): Promise<duckdb.AsyncDuckDBConnection> {
  const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
  // A cross-origin worker script needs a same-origin wrapper.
  const workerUrl = URL.createObjectURL(
    new Blob([`importScripts(${JSON.stringify(bundle.mainWorker)});`], { type: 'text/javascript' }),
  );
  const db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING), new Worker(workerUrl));
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  URL.revokeObjectURL(workerUrl);

  const response = await fetch(DB_URL);
  if (!response.ok) throw new Error(`Could not fetch ${DB_URL} (${response.status}): ${await response.text()}`);
  await db.registerFileBuffer(DB_FILE, new Uint8Array(await response.arrayBuffer()));
  const connection = await db.connect();
  await connection.query(`ATTACH '${DB_FILE}' AS str (READ_ONLY)`);
  await connection.query('USE str');
  await shimMissingColumns(connection);
  return connection;
}

/**
 * Columns the queries read that a database from an older scraper lacks, as
 * [view, column, SQL type]. Each missing one is added as NULL by a temporary
 * view of the same name, which shadows the attached view.
 */
const NEWER_COLUMNS: [string, string, string][] = [
  ['listings_active_with_host', 'claims_exempt', 'BOOLEAN'],
  ['listings_active_with_host', 'building_type', 'VARCHAR'],
];

async function shimMissingColumns(connection: duckdb.AsyncDuckDBConnection) {
  const present = new Set(
    (
      await connection.query(
        "SELECT table_name || '.' || column_name AS name FROM duckdb_columns() WHERE database_name = 'str'",
      )
    )
      .toArray()
      .map((row) => String(row.toJSON().name)),
  );
  const missing = new Map<string, string[]>();
  for (const [view, column, type] of NEWER_COLUMNS) {
    if (!present.has(`${view}.${column}`)) missing.set(view, [...(missing.get(view) ?? []), `NULL::${type} AS ${column}`]);
  }
  for (const [view, columns] of missing) {
    await connection.query(`CREATE TEMP VIEW ${view} AS SELECT *, ${columns.join(', ')} FROM str.main.${view}`);
  }
}

let connection: Promise<duckdb.AsyncDuckDBConnection> | undefined;

/** Top-level values as plain JS: 64-bit integers arrive as BigInt, and DATEs as epoch milliseconds. */
function plain(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof Date) return value.getTime();
  return value;
}

/** Runs `query` once the database is attached and returns its rows as plain objects. */
export function useRows<Row extends Record<string, unknown>>(
  query: string,
): { rows: Row[]; isLoading: boolean; error: Error | null } {
  const [state, setState] = useState<{ rows: Row[]; isLoading: boolean; error: Error | null }>({
    rows: [],
    isLoading: true,
    error: null,
  });
  useEffect(() => {
    let cancelled = false;
    connection ??= open();
    connection
      .then((c) => c.query(query))
      .then((table) => {
        const rows = table.toArray().map((row) => {
          const out: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(row.toJSON() as Record<string, unknown>)) out[key] = plain(value);
          return out as Row;
        });
        if (!cancelled) setState({ rows, isLoading: false, error: null });
      })
      .catch((err: unknown) => {
        const error = err instanceof Error ? err : new Error(String(err));
        if (!cancelled) setState({ rows: [], isLoading: false, error });
      });
    return () => {
      cancelled = true;
    };
  }, [query]);
  return state;
}

/** The first row of `query`, or undefined while it loads. */
export function useRow<Row extends Record<string, unknown>>(query: string) {
  const { rows, ...rest } = useRows<Row>(query);
  return { row: rows[0] as Row | undefined, ...rest };
}
