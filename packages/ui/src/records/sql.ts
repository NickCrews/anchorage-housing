import { Vector, type Table } from 'apache-arrow';
import { useEffect, useState } from 'react';

import { query as runQuery } from '../lib/siteCache';
import { stamped } from '../lib/stamp';
import { roomStore, useRoomStore } from '../store';

export type Row = Record<string, unknown>;

/** Arrow values as plain JS: lists as arrays, structs as objects, 64-bit integers as numbers. */
function plain(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof Vector) return Array.from(value.toArray() as ArrayLike<unknown>, plain);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const v = value as { toJSON?: () => unknown };
    if (typeof v.toJSON === 'function') {
      const out: Row = {};
      for (const [k, x] of Object.entries(v.toJSON() as Row)) out[k] = plain(x);
      return out;
    }
  }
  return value;
}

/** Runs `sql` once the tables it reads are loaded; resolves to an Arrow table. */
export async function queryTable(sql: string): Promise<Table> {
  const { dataInit, db } = roomStore.getState();
  await dataInit.load();
  return (await runQuery(await db.getConnector(), sql)) as unknown as Table;
}

/** Runs `sql` once the tables it reads are loaded; resolves to plain rows. */
export async function queryRows(sql: string): Promise<Row[]> {
  return (await queryTable(sql)).toArray().map((row) => plain(row) as Row);
}

/**
 * Recent results by query. The tables `useQuery` reads change only when the
 * estimates do, which `stamped` marks, so a query's text names its result; headers, charts and
 * counts that ask the same thing share one, and reopening a table is instant.
 */
const recent = new Map<string, Promise<Row[]>>();
const RECENT_LIMIT = 400;

/** One array for every render without rows, so effects that depend on them don't rerun. */
const NONE: Row[] = [];

function recentRows(sql: string): Promise<Row[]> {
  const found = recent.get(sql);
  if (found) {
    recent.delete(sql);
    recent.set(sql, found);
    return found;
  }
  const rows = queryRows(sql);
  recent.set(sql, rows);
  rows.catch(() => recent.delete(sql));
  if (recent.size > RECENT_LIMIT) recent.delete(recent.keys().next().value!);
  return rows;
}

/**
 * The rows of `query` (null skips it), rerun when it or the estimates it reads change. The last
 * rows stay in `previous` while the next ones load, so a chart can keep
 * drawing instead of blinking.
 */
export function useQuery(
  query: string | null,
): { rows: Row[]; previous: Row[]; loading: boolean; error: string | null } {
  const version = useRoomStore((s) => s.estimates.version);
  const sql = query === null ? null : stamped(query, version);
  const [state, setState] = useState<{ sql: string | null; rows: Row[]; error: string | null }>({ sql: null, rows: NONE, error: null });
  useEffect(() => {
    if (sql === null) return;
    let live = true;
    recentRows(sql).then(
      (rows) => live && setState({ sql, rows, error: null }),
      (err: unknown) => live && setState({ sql, rows: NONE, error: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      live = false;
    };
  }, [sql]);
  const current = state.sql === sql;
  return { rows: current ? state.rows : NONE, previous: state.rows, loading: sql !== null && !current, error: current ? state.error : null };
}
