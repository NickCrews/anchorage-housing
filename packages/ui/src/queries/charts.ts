/** What a workspace's charts and map colors count, over any table and the predicate a view gives. */
import type { Column } from '../records/types';
import type { Query } from './database';
import { filterSql, ident, isLinked, measureSql, valueSql } from './filters';

/** The rows of `table` that `predicate` keeps. */
interface Kept {
  table: string;
  predicate: string;
}

export const countSql = ({ table, predicate }: Kept): Query<{ n: number }> => `SELECT count(*)::INTEGER AS n FROM ${table} WHERE ${predicate}`;

/** One figure over the kept rows, from an aggregate such as `median(revenue)`. */
export const figureSql = (aggregate: string, { table, predicate }: Kept): Query<{ n: number }> => `SELECT (${aggregate})::DOUBLE AS n FROM ${table} WHERE ${predicate}`;

/** Rows per value of a category, the most common first, with how many values there are and the rows in all of them. A list counts once for each item. */
export const topValuesSql = (column: Column, { table, predicate }: Kept, limit: number): Query<{ v: string | null; n: number; kinds: number; total: number }> => `
  SELECT v, count(*)::INTEGER AS n, (count(*) OVER ())::INTEGER AS kinds, (sum(count(*)) OVER ())::INTEGER AS total
  FROM (SELECT ${column.kind === 'tags' ? `unnest(${ident(column.key)})` : valueSql(column)} AS v FROM ${table} WHERE ${predicate})
  GROUP BY v ORDER BY n DESC, v LIMIT ${limit}`;

export const filledSql = (column: Column, { table, predicate }: Kept): Query<{ n: number; total: number }> => `
  SELECT count(*) FILTER (WHERE ${filterSql(column, { op: 'filled', filled: true })})::INTEGER AS n, count(*)::INTEGER AS total
  FROM ${table} WHERE ${predicate}`;

/** What a histogram measures: days since 1970 for a date, so that it bins like a number. */
const binnedSql = (column: Column) => (column.kind === 'date' ? `(${ident(column.key)} - DATE '1970-01-01')` : `${measureSql(column)}::DOUBLE`);

/** The least and most of a column over the whole table, and the most without its long tail. */
export interface Extent {
  lo: number | null;
  hi: number | null;
  most: number | null;
}
export const extentSql = (column: Column, table: string): Query<Extent> => {
  const x = binnedSql(column);
  return `SELECT min(${x})::DOUBLE AS lo, max(${x})::DOUBLE AS hi, quantile_cont(${x}, 0.98)::DOUBLE AS most FROM ${table}`;
};

/** The smallest of 1, 2, 5, 10, 20, 50… that is at least `x`. */
export function niceStep(x: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(x, 1)));
  return power * ([1, 2, 5, 10].find((m) => m * power >= x) ?? 10);
}

export interface Bins {
  lo: number;
  step: number;
  count: number;
  /** Whether the last bin also counts what is past `hi`. */
  capped: boolean;
}

/** Round bins for a column. Values past `cap`, by default a long tail, are counted in the last bin. */
export function binsOf(column: Column, extent: Extent | undefined, bins: number, cap?: number): Bins {
  const [least, all, most] = [Number(extent?.lo ?? 0), Number(extent?.hi ?? 0), Number(extent?.most)];
  // Most rows link to no more than a few records, so counts are never merged but in the last bin.
  const counts = isLinked(column);
  const hi = counts ? Math.min(all, bins - 1) : cap !== undefined ? Math.min(cap, all) : column.kind !== 'date' && all > 1.5 * most ? most : all;
  const step = counts ? 1 : niceStep((hi - least) / bins);
  const lo = counts ? 0 : Math.floor(least / step) * step;
  return { lo, step, count: Math.max(1, Math.floor((hi - lo) / step) + 1), capped: hi < all };
}

/** Rows in each bin: every row, and those `kept`. `middle` is the median of the rows `own` keeps. */
export const histogramSql = (column: Column, table: string, { lo, step, count }: Pick<Bins, 'lo' | 'step' | 'count'>, { kept, own }: { kept: string; own: string }): Query<{ bin: number; every: number; kept: number; middle: number | null }> => {
  const x = binnedSql(column);
  return `
  SELECT least(greatest(floor((${x} - ${lo}) / ${step}), 0), ${count - 1})::INTEGER AS bin, count(*)::INTEGER AS every,
    count(*) FILTER (WHERE ${kept})::INTEGER AS kept,
    (SELECT median(${x})::DOUBLE FROM ${table} WHERE ${own}) AS middle
  FROM ${table} WHERE ${x} IS NOT NULL GROUP BY 1`;
};

/** The part of the map that holds the kept rows. */
export const extentOnMapSql = ({ table, predicate }: Kept): Query<{ west: number | null; south: number; east: number; north: number }> =>
  `SELECT min(lng)::DOUBLE AS west, min(lat)::DOUBLE AS south, max(lng)::DOUBLE AS east, max(lat)::DOUBLE AS north FROM ${table} WHERE ${predicate}`;
