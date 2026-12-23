/** Column builders for the DuckDB types the tables and views use. */

import { duckDbList } from '@duckdbfan/drizzle-duckdb';
import { bigint, customType, date, timestamp } from 'drizzle-orm/pg-core';

/** A DuckDB `DATE`, read and written as `YYYY-MM-DD`. */
export const day = (name: string) => date(name, { mode: 'string' });

/** A naive UTC DuckDB `TIMESTAMP`, read and written as `YYYY-MM-DD HH:MM:SS`. */
export const naiveTimestamp = (name: string) => timestamp(name, { mode: 'string' });

export const id = (name: string) => bigint(name, { mode: 'bigint' });

/** A DuckDB `HUGEINT`, the type `sum` gives a column of integers. */
export const hugeint = customType<{ data: bigint }>({ dataType: () => 'HUGEINT' });

/** Bytes, such as a WKB geometry. */
export const blob = customType<{ data: Uint8Array }>({ dataType: () => 'blob' });

export const varcharList = (name: string) => duckDbList<string>(name, 'VARCHAR');

export const idList = (name: string) => duckDbList<bigint>(name, 'BIGINT');

/** A list of structs; `sqlType` is the full DuckDB type, e.g. `STRUCT(a VARCHAR)[]`. */
export function structList<T>(name: string, sqlType: string) {
  return customType<{ data: T[] }>({ dataType: () => sqlType })(name);
}
