import { useSql } from '@sqlrooms/duckdb';
import { useMemo } from 'react';
import { useDatabase } from '../components/Loading';
import type { Query } from '../queries/database';
import { stamped } from './stamp';
import { useRoomStore } from '../store';

/** Plain JS values: Arrow hands back BigInt for 64-bit integers, which charts cannot plot. */
function plain(value: unknown): unknown {
  return typeof value === 'bigint' ? Number(value) : value;
}

/**
 * Runs `query` once the database and the estimate tables are ready, loading
 * them if nothing has yet, and returns its rows as plain objects. DATE
 * columns arrive as epoch milliseconds.
 */
export function useRows<Row extends object>(
  query: Query<Row>,
  { enabled = true }: { enabled?: boolean } = {},
): { rows: Row[]; isLoading: boolean; error: Error | null } {
  const ready = useDatabase() === 'ready';
  const version = useRoomStore((s) => s.estimates.version);
  const { data, isLoading, error } = useSql<Row>({ query: stamped(query, version), enabled: ready && enabled });
  const rows = useMemo(
    () =>
      (data?.toArray() ?? []).map((row) => {
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(row as Record<string, unknown>)) out[key] = plain(value);
        return out as Row;
      }),
    [data],
  );
  return { rows, isLoading: !ready || isLoading, error };
}

/** The first row of `query`, or undefined while it loads. */
export function useRow<Row extends object>(query: Query<Row>, options?: { enabled?: boolean }) {
  const { rows, ...rest } = useRows<Row>(query, options);
  return { row: rows[0] as Row | undefined, ...rest };
}
