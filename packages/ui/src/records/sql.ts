import type { DuckDbConnector } from '@sqlrooms/duckdb';
import { Vector, type Table } from 'apache-arrow';
import { useEffect, useState } from 'react';

import { ensureOwners, ensureRecords, ensureStock } from '../lib/siteDatabase';
import { stamped } from '../lib/stamp';
import { roomStore, useRoomStore } from '../store';

export type Row = Record<string, unknown>;

/**
 * What a query reads: the attached database and the `est_*` tables, or the
 * `records_*` tables too, which take longer to build, or also the owners
 * report's `who_*` tables or the `stock_*` tables of all parcels, built from those.
 */
export type Needs = 'database' | 'records' | 'owners' | 'stock';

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

async function connectorWith(needs: Needs): Promise<DuckDbConnector> {
  const { dataInit, db } = roomStore.getState();
  await dataInit.load();
  const connector = await db.getConnector();
  if (needs !== 'database') await ensureRecords(connector, roomStore.getState().estimates.assumptions);
  if (needs === 'owners') await ensureOwners(connector);
  if (needs === 'stock') await ensureStock(connector);
  return connector;
}

/** Run `sql` once what it needs is ready; resolves to an Arrow table. */
export async function queryTable(sql: string, needs: Needs = 'records'): Promise<Table> {
  return (await connectorWith(needs)).query(sql) as unknown as Promise<Table>;
}

/** Run `sql` once what it needs is ready; resolves to plain rows. */
export async function queryRows(sql: string, needs: Needs = 'records'): Promise<Row[]> {
  return (await queryTable(sql, needs)).toArray().map((row) => plain(row) as Row);
}

/**
 * Recent results by query. The tables `useQuery` reads change only when the
 * estimates do, which `stamped` marks, so a query's text names its result; headers, charts and
 * counts that ask the same thing share one, and reopening a table is instant.
 */
const recent = new Map<string, Promise<Row[]>>();
const RECENT_LIMIT = 400;

function recentRows(sql: string, needs: Needs): Promise<Row[]> {
  const found = recent.get(sql);
  if (found) {
    recent.delete(sql);
    recent.set(sql, found);
    return found;
  }
  const rows = queryRows(sql, needs);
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
  needs: Needs = 'records',
): { rows: Row[]; previous: Row[]; loading: boolean; error: string | null } {
  const version = useRoomStore((s) => s.estimates.version);
  const sql = query === null ? null : stamped(query, version);
  const [state, setState] = useState<{ sql: string | null; rows: Row[]; error: string | null }>({ sql: null, rows: [], error: null });
  useEffect(() => {
    if (sql === null) return;
    let live = true;
    recentRows(sql, needs).then(
      (rows) => live && setState({ sql, rows, error: null }),
      (err: unknown) => live && setState({ sql, rows: [], error: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      live = false;
    };
  }, [sql, needs]);
  const current = state.sql === sql;
  return { rows: current ? state.rows : [], previous: state.rows, loading: sql !== null && !current, error: current ? state.error : null };
}
