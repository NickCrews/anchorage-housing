/**
 * Opens the database so that a query can only read it, and runs one query
 * with a row cap and a time limit.
 */

import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';

/** Long enough for a full scan of the calendar table; short enough that one
 * slow query does not hold the single connection for long. */
export const QUERY_TIMEOUT_MS = 30_000;

export type ReadOnlyDatabase = {
  connection: DuckDBConnection;
  close: () => void;
};

export type QueryResult = {
  columns: { name: string; type: string }[];
  rows: Record<string, unknown>[];
  /** True when the query returned more than `maxRows` rows and the rest were dropped. */
  truncated: boolean;
};

/**
 * Opens `path` read-only. `enable_external_access = false` blocks reading
 * other files and URLs (read_csv, ATTACH, httpfs, INSTALL), and
 * `lock_configuration` stops a query from turning either setting back.
 */
export async function openReadOnly(path: string): Promise<ReadOnlyDatabase> {
  const instance = await DuckDBInstance.create(path, {
    access_mode: 'READ_ONLY',
    enable_external_access: 'false',
    autoinstall_known_extensions: 'false',
    autoload_known_extensions: 'false',
    memory_limit: process.env.DUCKDB_MEMORY_LIMIT ?? '700MB',
    threads: process.env.DUCKDB_THREADS ?? '2',
    lock_configuration: 'true',
  });
  const connection = await instance.connect();
  return {
    connection,
    close: () => {
      connection.closeSync();
      instance.closeSync();
    },
  };
}

export async function runQuery(
  db: ReadOnlyDatabase,
  sql: string,
  maxRows: number,
  timeoutMs = QUERY_TIMEOUT_MS,
): Promise<QueryResult> {
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    db.connection.interrupt();
  }, timeoutMs);
  try {
    const reader = await db.connection.runAndReadUntil(sql, maxRows + 1);
    const names = reader.columnNames();
    const types = reader.columnTypes().map((t) => t.toString());
    const rows = reader.getRowObjectsJson();
    return {
      columns: names.map((name, i) => ({ name, type: types[i] ?? 'UNKNOWN' })),
      rows: rows.slice(0, maxRows),
      truncated: rows.length > maxRows,
    };
  } catch (err) {
    if (timedOut) throw new Error(`Query took longer than ${timeoutMs / 1000} s and was stopped`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
