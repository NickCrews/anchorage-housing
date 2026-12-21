import type { DuckDbConnector } from '@sqlrooms/duckdb';
import { Vector } from 'apache-arrow';
import { useEffect, useState } from 'react';

import { roomStore, useRoomStore } from '../store';
import { ensureRecords } from './prepare';

export type Row = Record<string, unknown>;

/** A SQL string literal. */
export const sqlString = (value: string) => `'${value.replaceAll("'", "''")}'`;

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

async function connector(): Promise<DuckDbConnector> {
  return roomStore.getState().db.getConnector();
}

/** Run `sql` once the records tables are ready; resolves to plain rows. */
export async function queryRows(sql: string): Promise<Row[]> {
  const c = await connector();
  await ensureRecords(c);
  const result = await c.query(sql);
  return result.toArray().map((row) => plain(row) as Row);
}

/** Whether the database is attached and the records tables are built; the error if building failed. */
export function useRecordsReady(): { ready: boolean; error: string | null } {
  const dataReady = useRoomStore((s) => s.dataInit.status) === 'ready';
  const [state, setState] = useState<{ ready: boolean; error: string | null }>({ ready: false, error: null });
  useEffect(() => {
    if (!dataReady) return;
    let live = true;
    connector()
      .then(ensureRecords)
      .then(
        () => live && setState({ ready: true, error: null }),
        (err: unknown) => live && setState({ ready: false, error: err instanceof Error ? err.message : String(err) }),
      );
    return () => {
      live = false;
    };
  }, [dataReady]);
  return state;
}

/** The rows of `sql` (null skips it), rerun when `sql` changes. */
export function useQuery(sql: string | null): { rows: Row[]; loading: boolean; error: string | null } {
  const { ready } = useRecordsReady();
  const [state, setState] = useState<{ sql: string | null; rows: Row[]; error: string | null }>({ sql: null, rows: [], error: null });
  useEffect(() => {
    if (!ready || sql === null) return;
    let live = true;
    queryRows(sql).then(
      (rows) => live && setState({ sql, rows, error: null }),
      (err: unknown) => live && setState({ sql, rows: [], error: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      live = false;
    };
  }, [ready, sql]);
  return { rows: state.sql === sql ? state.rows : [], loading: sql !== null && state.sql !== sql, error: state.sql === sql ? state.error : null };
}
