/**
 * Queries whose tables, views, CTEs and columns are referenced as objects, so
 * renaming or removing a column is a type error wherever a view uses it.
 *
 * Clauses are Drizzle `sql` templates, since most views need DuckDB syntax
 * (`QUALIFY`, `FILTER`, list comprehensions) that Drizzle's query builder
 * lacks. This module adds what a template alone cannot check: a select list
 * is an object, and its keys become the typed columns of the CTE, subquery or
 * view it defines. Drizzle's own CTEs are not used because they render a
 * computed column without its table (`"last_seen"`), which is ambiguous in a
 * join.
 *
 *     const o = aliased(airbnbHostObservations, 'o');
 *     const seen = cte('seen', select(
 *       { hostId: o.hostId, lastSeen: sql`max(${o.scrapeDate})` },
 *       sql`FROM ${o} GROUP BY ${o.hostId}`,
 *     ));
 *     sql`... JOIN ${seen} ON ${seen.hostId} = ${h.hostId}`
 *
 * A key is camelCase and its column is the same name in snake_case.
 */

import {
  getTableColumns,
  getViewSelectedFields,
  is,
  SQL,
  sql,
  View,
  type BuildColumns,
  type Column,
  type ColumnsSelection,
  type SQLWrapper,
} from 'drizzle-orm';
import {
  alias,
  PgDialect,
  PgTable,
  pgTable,
  PgView,
  pgView,
  type PgColumnBuilderBase,
  type PgViewWithSelection,
} from 'drizzle-orm/pg-core';

/** A select list: each output column's key and expression. */
export type Fields = Record<string, SQLWrapper>;

type ValueOf<E> = E extends Column ? E['_']['data'] : E extends SQL<infer T> ? T : unknown;

/** The columns of a query's result, as another query refers to them. */
export type References<F extends Fields> = { readonly [K in keyof F]: SQL<ValueOf<F[K]>> };

const COLUMNS = Symbol('columns');
const CTE = Symbol('cte');

interface RelationParts<C extends Fields> extends SQLWrapper {
  readonly [COLUMNS]: C;
  shouldOmitSQLParens(): boolean;
}

/** An aliased table or view, a CTE or a subquery: its columns are properties, and in a template it renders as a FROM item. */
export type Relation<C extends Fields = Fields> = C & RelationParts<C>;

/** A CTE, selected from by name. `withCtes` defines it. */
export type Cte<C extends Fields = Fields> = Relation<C> & {
  readonly [CTE]: { readonly name: string; readonly query: SQL; readonly recursive: boolean };
};

type AnyCte = SQLWrapper & Pick<Cte, typeof CTE>;

type AnyView<C extends Fields = Record<string, Column>> = PgView<string, boolean, ColumnsSelection> & {
  readonly _: { readonly selectedFields: C };
};

/** The columns of a table, view, CTE or subquery: `...columnsOf(x)` in a select list is `x.*`. */
export function columnsOf<T extends PgTable>(table: T): T['_']['columns'];
export function columnsOf<V extends AnyView>(view: V): V['_']['selectedFields'];
export function columnsOf<C extends Fields>(relation: RelationParts<C>): C;
export function columnsOf(relation: PgTable | AnyView | RelationParts<Fields>): Fields {
  if (is(relation, PgTable)) return getTableColumns(relation);
  if (is(relation, View)) {
    const view = relation as AnyView;
    // Read through the view, so an aliased view gives aliased columns.
    const keys = Object.keys(getViewSelectedFields(view));
    return Object.fromEntries(keys.map((key) => [key, (view as unknown as Fields)[key]!]));
  }
  return (relation as RelationParts<Fields>)[COLUMNS];
}

/** `fields` without `keys`: `...omit(columnsOf(x), 'a')` is `x.* EXCLUDE (a)`. */
export function omit<F extends Fields, K extends keyof F>(fields: F, ...keys: K[]): Omit<F, K> {
  const omitted: ReadonlySet<PropertyKey> = new Set(keys);
  return Object.fromEntries(Object.entries(fields).filter(([key]) => !omitted.has(key))) as Omit<F, K>;
}

function relation<C extends Fields>(columns: C, from: SQL): Relation<C> {
  return {
    ...columns,
    [COLUMNS]: columns,
    getSQL: () => from,
    shouldOmitSQLParens: () => true,
  };
}

function snakeCase(key: string): string {
  return key.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function references<F extends Fields>(name: string, fields: F): References<F> {
  return Object.fromEntries(
    Object.keys(fields).map((key) => [key, sql`${sql.identifier(name)}.${sql.identifier(snakeCase(key))}`]),
  ) as unknown as References<F>;
}

/** `source` under the alias `name`: `FROM ${l}` renders `"listings" "l"`, and `${l.name}` renders `"l"."name"`. */
export function aliased<T extends PgTable>(source: T, name: string): Relation<T['_']['columns']>;
export function aliased<V extends AnyView>(source: V, name: string): Relation<V['_']['selectedFields']>;
export function aliased<C extends Fields>(source: Cte<C>, name: string): Relation<C>;
export function aliased(source: PgTable | AnyView | Cte, name: string): Relation {
  if (is(source, PgTable)) {
    return relation(columnsOf(alias(source, name) as PgTable), sql`${source} ${sql.identifier(name)}`);
  }
  if (is(source, View)) {
    return relation(columnsOf(alias(source as PgView, name) as AnyView), sql`${source} ${sql.identifier(name)}`);
  }
  const cte = source as Cte;
  return relation(references(name, cte[COLUMNS]), sql`${sql.identifier(cte[CTE].name)} ${sql.identifier(name)}`);
}

/** A SELECT, or several combined, that a CTE, subquery or view is defined by. */
export interface Query<F extends Fields = Fields> {
  readonly fields: F;
  /** The query with its columns in the order of `keys`, each named by `nameOf`. */
  render(keys: readonly string[], nameOf: (key: string) => string): SQL;
}

/** `query` as SQL, each column named by its key in snake_case. */
export function renderQuery(query: Query): SQL {
  return query.render(Object.keys(query.fields), snakeCase);
}

function selectQuery<F extends Fields>(keyword: string, fields: F, clauses: SQL): Query<F> {
  return {
    fields,
    render: (keys, nameOf) => {
      const list = keys.map((key) => sql`${fields[key]} AS ${sql.identifier(nameOf(key))}`);
      return sql`${sql.raw(keyword)}\n  ${sql.join(list, sql`,\n  `)}\n${clauses}`;
    },
  };
}

/** `SELECT <fields> <clauses>`; `clauses` starts at FROM. */
export function select<F extends Fields>(fields: F, clauses: SQL): Query<F> {
  return selectQuery('SELECT', fields, clauses);
}

export function selectDistinct<F extends Fields>(fields: F, clauses: SQL): Query<F> {
  return selectQuery('SELECT DISTINCT', fields, clauses);
}

/** A query with the columns of `F`, whatever their expressions. */
type SameColumns<F extends Fields> = Query<{ [K in keyof F]: SQLWrapper }>;

function requireSameKeys(want: readonly string[], have: readonly string[], where: string): void {
  const differing = [...want.filter((key) => !have.includes(key)), ...have.filter((key) => !want.includes(key))];
  if (differing.length > 0) throw new Error(`${where}: columns differ: ${differing.join(', ')}`);
}

/** SQL matches a set operation's columns by position; here they match by key. */
function combined<F extends Fields>(operator: string, first: Query<F>, rest: readonly SameColumns<F>[]): Query<F> {
  for (const query of rest) requireSameKeys(Object.keys(first.fields), Object.keys(query.fields), operator);
  return {
    fields: first.fields,
    render: (keys, nameOf) =>
      sql.join([first, ...rest].map((query) => query.render(keys, nameOf)), sql.raw(`\n${operator}\n`)),
  };
}

export function unionAll<F extends Fields>(first: Query<F>, ...rest: SameColumns<F>[]): Query<F> {
  return combined('UNION ALL', first, rest);
}

export function union<F extends Fields>(first: Query<F>, ...rest: SameColumns<F>[]): Query<F> {
  return combined('UNION', first, rest);
}

function makeCte<F extends Fields>(name: string, fields: F, query: SQL, recursive: boolean): Cte<References<F>> {
  return { ...relation(references(name, fields), sql`${sql.identifier(name)}`), [CTE]: { name, query, recursive } };
}

export function cte<F extends Fields>(name: string, query: Query<F>): Cte<References<F>> {
  return makeCte(name, query.fields, renderQuery(query), false);
}

/** A recursive CTE: `base`, then `step` over the rows found so far. */
export function recursiveCte<F extends Fields>(
  name: string,
  base: Query<F>,
  combine: typeof union | typeof unionAll,
  step: (self: Cte<References<F>>) => SameColumns<F>,
): Cte<References<F>> {
  const self = makeCte(name, base.fields, sql.empty(), true);
  return makeCte(name, base.fields, renderQuery(combine(base, step(self))), true);
}

/** `query` with `ctes` defined before it, each after those it reads. */
export function withCtes<F extends Fields>(ctes: readonly AnyCte[], query: Query<F>): Query<F> {
  const definitions = ctes.map(({ [CTE]: { name, query } }) => sql`${sql.identifier(name)} AS (\n${query}\n)`);
  const keyword = sql.raw(ctes.some((c) => c[CTE].recursive) ? 'WITH RECURSIVE' : 'WITH');
  return {
    fields: query.fields,
    render: (keys, nameOf) => sql`${keyword} ${sql.join(definitions, sql`,\n`)}\n${query.render(keys, nameOf)}`,
  };
}

/** `(<query>) "name"`, to select from. */
export function subquery<F extends Fields>(name: string, query: Query<F>): Relation<References<F>> {
  return relation(references(name, query.fields), sql`(\n${renderQuery(query)}\n) ${sql.identifier(name)}`);
}

/** `expr`, which has the type of `like`: `any_value(x)` has the type of `x`. */
export function withTypeOf<E extends SQLWrapper>(like: E, expr: SQL): SQL<ValueOf<E>> {
  void like;
  return expr as SQL<ValueOf<E>>;
}

/** `unnest(list)`: a row per element. */
export function unnest<E extends SQLWrapper>(list: E): SQL<ValueOf<E> extends readonly (infer T)[] ? T : unknown> {
  return sql`unnest(${list})`;
}

/** Nest `regexp_replace` calls over `expr`, one per [pattern, replacement], each global. */
export function replaceAll(expr: SQLWrapper, pairs: readonly (readonly [string, string])[]): SQL {
  return pairs.reduce(
    (inner, [pattern, replacement]) => sql`regexp_replace(${inner}, ${pattern}, ${replacement}, 'g')`,
    sql`${expr}`,
  );
}

/** `unnest(list)` as a FROM item, for each row of the tables before it: a row per element, in its column `item`. */
export function unnested<E extends SQLWrapper>(name: string, list: E) {
  const columns = references(name, { item: unnest(list) });
  return relation(columns, sql`${unnest(list)} AS ${sql.identifier(name)}(${sql.identifier('item')})`);
}

/** One field of a struct expression. */
export function structField<T, K extends keyof T & string>(struct: SQL<T>, key: K): SQL<T[K]> {
  return sql<T[K]>`${struct}.${sql.identifier(key)}`;
}

/** A struct literal, `{'a': x}`, typed so `structField` can check its keys. */
export function struct<F extends Fields>(fields: F): SQL<{ [K in keyof F]: ValueOf<F[K]> }> {
  const entries = Object.entries(fields).map(([key, value]) => sql`${key}: ${value}`);
  return sql`{${sql.join(entries, sql`, `)}}`;
}

/** Text stored in the database for readers of the published file. */
export interface ViewComments<K extends PropertyKey = string> {
  comment?: string;
  columnComments?: { readonly [P in K]?: string };
}

const comments = new WeakMap<object, ViewComments>();

export function commentsOf(view: PgView): ViewComments {
  return comments.get(view) ?? {};
}

/**
 * A Drizzle view defined by the query `makeQuery` returns, a function so a
 * view's aliases and CTEs are its own. The query must give exactly the
 * declared columns. A test checks the declared types against DuckDB's.
 */
export function defineView<N extends string, C extends Record<string, PgColumnBuilderBase>>(
  name: N,
  columns: C,
  makeQuery: () => SameColumns<{ [K in keyof C]: SQLWrapper }>,
  text: ViewComments<keyof C> = {},
): PgViewWithSelection<N, false, BuildColumns<N, C, 'pg'>> {
  const query = makeQuery();
  const declared: Record<string, Column> = getTableColumns(pgTable(name, columns));
  requireSameKeys(Object.keys(declared), Object.keys(query.fields), `view ${name}`);
  const view = pgView(name, columns).as(query.render(Object.keys(declared), (key) => declared[key]!.name));
  comments.set(view, text as ViewComments);
  return view;
}

const dialect = new PgDialect();

/** `query` as text, with every value inlined as a literal. */
export function sqlText(query: SQL): string {
  return dialect.sqlToQuery(sql`${query}`.inlineParams()).sql;
}
