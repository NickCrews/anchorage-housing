import type { Query } from '../queries/database';
import { useQuery } from '../records/sql';

/** The rows of a typed `query`, loading what it reads first. DATE columns are epoch milliseconds. */
export function useRows<Row extends object>(
  query: Query<Row>,
  { enabled = true }: { enabled?: boolean } = {},
): { rows: Row[]; isLoading: boolean; error: Error | null } {
  const { rows, loading, error } = useQuery(enabled ? query : null);
  return { rows: rows as Row[], isLoading: loading, error: error === null ? null : new Error(error) };
}

/** The first row of `query`, or undefined while it loads. */
export function useRow<Row extends object>(query: Query<Row>, options?: { enabled?: boolean }) {
  const { rows, ...rest } = useRows<Row>(query, options);
  return { row: rows[0] as Row | undefined, ...rest };
}
