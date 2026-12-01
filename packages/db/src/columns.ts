/**
 * Column builders for DuckDB types the Postgres dialect spells differently or
 * not at all, named for the DuckDB type. `schema.ts` and the scrapers'
 * staging tables are written with them.
 */

import { duckDbList } from '@duckdbfan/drizzle-duckdb/helpers';
import { bigint as pgBigint, customType, date, timestamp } from 'drizzle-orm/pg-core';

/** A DuckDB `BIGINT`, read and written as a `bigint`. */
export const bigint = <N extends string>(name: N) => pgBigint(name, { mode: 'bigint' });

/** A DuckDB `DATE`, read and written as `YYYY-MM-DD`. */
export const day = <N extends string>(name: N) => date(name, { mode: 'string' });

/** A naive UTC DuckDB `TIMESTAMP`, read and written as `YYYY-MM-DD HH:MM:SS`. */
export const naiveTimestamp = <N extends string>(name: N) => timestamp(name, { mode: 'string' });

/** A DuckDB `VARCHAR[]`. */
export const varcharList = <N extends string>(name: N) => duckDbList<string>(name, 'VARCHAR');

/** A list of structs; `sqlType` is the full DuckDB type, e.g. `STRUCT(a VARCHAR)[]`. */
export function structList<T>(name: string, sqlType: string) {
  return customType<{ data: T[] }>({ dataType: () => sqlType })(name);
}
