/**
 * Filters on a table's columns, and their SQL. A table has at most one
 * filter per column, whichever of its column header, a chart or the map
 * legend set it, so a chart of a column can leave that column's own filter
 * out and keep every bar clickable.
 */
import { labelType } from '../records/labels';
import { int, mediumDate, money } from '../format';
import type { LinkedFrom } from '../records/route';
import { RECORDS, type Column } from '../records/types';

export type Filter =
  /** The value is one of these; null stands for empty. For a list column, any of its values is. */
  | { op: 'in'; values: (string | null)[] }
  /** The text, or a linked record's label, contains this. */
  | { op: 'contains'; text: string }
  /** From `min` to `max`, both included; null leaves an end open. Dates are `YYYY-MM-DD`. For a link column, how many records it links to. */
  | { op: 'range'; min: number | string | null; max: number | string | null }
  | { op: 'filled'; filled: boolean };

export type Filters = Readonly<Record<string, Filter>>;

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;

const isList = (c: Column) => c.kind === 'tags' || c.kind === 'links';
export const isLinked = (c: Column): c is Column & { kind: 'link' | 'links' } => c.kind === 'link' || c.kind === 'links';
export const isNumeric = (c: Column) => c.kind === 'int' || c.kind === 'money' || c.kind === 'year';

/** A number of the column, short enough for an axis or legend. */
export const numberLabel = (c: Column, n: number) => (c.kind === 'money' ? money(n, true) : c.kind === 'year' ? String(Math.round(n)) : int(n));
export const isCategory = (c: Column) => c.kind === 'tag' || c.kind === 'tags' || c.kind === 'bool';

/** A stored category, as readers see it. */
export const valueName = (c: Column, value: string | null): string =>
  value === null ? '(empty)' : c.kind === 'bool' ? (value === 'true' ? 'Yes' : 'No') : (c.names?.[value] ?? value);

/** A column's value as a chart, color or filter list groups it: text, null when empty. */
export const valueSql = (c: Column) => `${ident(c.key)}::VARCHAR`;

/** What a range filter or histogram of the column measures: its value, or how many records it links to. */
export const measureSql = (c: Column) =>
  c.kind === 'links' ? `coalesce(len(${ident(c.key)}), 0)` : c.kind === 'link' ? `(${ident(c.key)} IS NOT NULL)::INTEGER` : ident(c.key);

/** Each value of a category among the rows of `from` with how many have it, most common first; for a list column, each item. */
export const valueCountsSql = (c: Column, from: string) =>
  `SELECT value, count(*)::INTEGER AS n FROM (SELECT ${c.kind === 'tags' ? `unnest(${ident(c.key)})` : valueSql(c)} AS value FROM ${from}) GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 300`;

/** True for a row with nothing to show in the column, not even a name to match to a record. */
function emptySql(column: Column): string {
  const col = ident(column.key);
  const empty = isList(column) ? `coalesce(len(${col}), 0) = 0` : `${col} IS NULL`;
  return `(${empty}${column.unlinked ? ` AND ${ident(column.unlinked.name)} IS NULL` : ''})`;
}

export function filterSql(column: Column, filter: Filter): string {
  const col = ident(column.key);
  switch (filter.op) {
    case 'in': {
      const values = filter.values.filter((v) => v !== null).map(literal);
      const parts: string[] = [];
      if (values.length) {
        parts.push(isList(column) ? `list_has_any(${col}, [${values.join(', ')}])` : `${valueSql(column)} IN (${values.join(', ')})`);
      }
      if (filter.values.includes(null)) parts.push(emptySql(column));
      return parts.length ? `(${parts.join(' OR ')})` : 'false';
    }
    case 'contains': {
      const like = literal(`%${filter.text}%`);
      if (column.labelKey) return `${ident(column.labelKey)} ILIKE ${like}`;
      if (isLinked(column)) {
        const ids = `(SELECT id FROM records_labels WHERE type = ${literal(labelType(column.to))} AND label ILIKE ${like})`;
        const linked = column.kind === 'link' ? `${col} IN ${ids}` : `list_has_any(${col}, (SELECT coalesce(list(id), []) FROM ${ids}))`;
        return column.unlinked ? `(${linked} OR coalesce(${ident(column.unlinked.name)} ILIKE ${like}, false))` : linked;
      }
      return `${valueSql(column)} ILIKE ${like}`;
    }
    case 'range': {
      const bound = (v: number | string) => (column.kind === 'date' ? `DATE ${literal(String(v))}` : String(Number(v)));
      const parts: string[] = [];
      if (filter.min !== null) parts.push(`${measureSql(column)} >= ${bound(filter.min)}`);
      if (filter.max !== null) parts.push(`${measureSql(column)} <= ${bound(filter.max)}`);
      return parts.length ? `(${parts.join(' AND ')})` : 'true';
    }
    case 'filled':
      return filter.filled ? `NOT ${emptySql(column)}` : emptySql(column);
  }
}

/** A search over the id, the label and every text-like column. */
function searchSql(columns: Column[], search: string, idKey: string, labelKey: string): string {
  const like = literal(`%${search}%`);
  const searched = columns
    .filter((c) => !isNumeric(c) && c.kind !== 'date' && c.kind !== 'bool' && c.kind !== 'url')
    .map((c) => (c.labelKey ? ident(c.labelKey) : isList(c) ? `array_to_string(${ident(c.key)}, ' ')` : valueSql(c)));
  const keys = [idKey, labelKey].map((k) => `${ident(k)}::VARCHAR`);
  return `(${[...new Set([...keys, ...searched])].map((e) => `${e} ILIKE ${like}`).join(' OR ')})`;
}

export interface Narrowing {
  filters: Filters;
  search: string;
  /** Rows on this part of the map only. */
  bounds: Bounds | null;
  /** Only the records this one links to. */
  linked: LinkedFrom | null;
}

/** What to leave out of a predicate: a column's own filter, or the map's bounds. */
export interface Except {
  column?: string;
  bounds?: boolean;
}

/** The condition a row must meet, `true` when nothing narrows the table. */
export function predicateSql(
  source: { columns: Column[]; idKey: string; labelKey: string },
  { filters, search, bounds, linked }: Narrowing,
  except: Except = {},
): string {
  const parts = Object.entries(filters).flatMap(([key, filter]) => {
    const column = source.columns.find((c) => c.key === key);
    return column && key !== except.column ? [filterSql(column, filter)] : [];
  });
  if (linked) {
    const from = `SELECT unnest(${ident(linked.via)}) FROM records_${RECORDS[linked.type].plural} WHERE id = ${literal(linked.id)}`;
    parts.push(`${ident(source.idKey)} IN (${from})`);
  }
  if (search.trim()) parts.push(searchSql(source.columns, search.trim(), source.idKey, source.labelKey));
  if (bounds && !except.bounds) {
    parts.push(`(lng BETWEEN ${bounds.west} AND ${bounds.east} AND lat BETWEEN ${bounds.south} AND ${bounds.north})`);
  }
  return parts.length ? parts.join(' AND ') : 'true';
}

/** `filter` with `value` added to or taken from its values; null when none are left. */
export function toggled(filter: Filter | undefined, value: string | null): Filter | null {
  const values = filter?.op === 'in' ? filter.values : [];
  const next = values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
  return next.length ? { op: 'in', values: next } : null;
}

/** The filter in words, after the column's name: "is Girdwood", "from 2 to 5". */
export function describeFilter(column: Column, filter: Filter): string {
  switch (filter.op) {
    case 'in':
      return `is ${filter.values.map((v) => valueName(column, v)).join(' or ')}`;
    case 'contains':
      return `contains “${filter.text}”`;
    case 'range': {
      const n = (v: number | string) => (typeof v === 'number' ? v.toLocaleString('en-US') : mediumDate(Date.parse(v)));
      const of = isLinked(column) ? 'count ' : '';
      if (filter.min !== null && filter.min === filter.max) return `${of}is ${column.kind === 'year' ? filter.min : n(filter.min)}`;
      if (filter.min !== null && filter.max !== null) return `${of}from ${n(filter.min)} to ${n(filter.max)}`;
      if (filter.min !== null) return `${of}at least ${n(filter.min)}`;
      return filter.max !== null ? `${of}at most ${n(filter.max)}` : 'is anything';
    }
    case 'filled':
      return filter.filled ? 'is filled in' : 'is empty';
  }
}
