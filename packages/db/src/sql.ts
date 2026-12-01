/**
 * Building DuckDB queries with Drizzle's Postgres query builder.
 *
 * `qb` builds a query without a connection, so the views, the scrapers and
 * anything rendering SQL for another reader share it. DuckDB syntax the
 * Postgres dialect has no notion of (`FILTER`, `IGNORE NULLS`, structs, list
 * comprehensions) is a `sql` fragment inside a built query, over the schema's
 * columns; the helpers below type those fragments.
 *
 * A `sql` fragment's value comes back from the driver undecoded: a `DATE` as
 * a `Date`, where a `day` column gives `YYYY-MM-DD`. `like(column, sql)` and
 * `filter(aggregate, condition)` keep the decoder, and the type, of the
 * column or aggregate they derive from.
 *
 * Imports only `drizzle-orm`, so it runs in the browser too.
 */

import {
  Column,
  SQL,
  Subquery,
  View,
  ViewBaseConfig,
  getViewSelectedFields,
  is,
  sql,
  type ColumnsSelection,
  type SQLWrapper,
} from 'drizzle-orm';
import { PgDialect, QueryBuilder, pgTable, pgView, text, type PgColumn } from 'drizzle-orm/pg-core';
import type { TypedQueryBuilder } from 'drizzle-orm/query-builders/query-builder';
import type { SelectResultField } from 'drizzle-orm/query-builders/select.types';

export const qb = new QueryBuilder();

const dialect = new PgDialect();

/** `query` as one DuckDB statement, its values inlined as escaped literals. */
export function toSql(query: SQLWrapper): string {
  return dialect.sqlToQuery(query.getSQL().inlineParams()).sql;
}

/** A selected column, expression, or a relation's reference to either. */
export type Field = Column | SQL | SQL.Aliased;

/** What a field decodes to. */
export type FieldData<F> = SelectResultField<F>;

type Decoder = { mapFromDriverValue(value: unknown): unknown };

function decoderOf(field: Field): Decoder | undefined {
  if (is(field, Column)) return field;
  const expression = is(field, SQL.Aliased) ? field.sql : field;
  return (expression as unknown as { decoder: Decoder }).decoder;
}

/**
 * `expression`, typed and decoded as `field` is: for an expression that
 * yields a value of the field's type, such as `least(a.date, b.date)`.
 */
export function like<F extends Field>(field: F, expression: SQL): SQL<FieldData<F>> {
  const decoder = decoderOf(field);
  return (decoder === undefined ? expression : expression.mapWith(decoder)) as SQL<FieldData<F>>;
}

/** `aggregate FILTER (WHERE condition)`, typed and decoded as `aggregate`. */
export function filter<T>(aggregate: SQL<T>, condition: SQLWrapper): SQL<T> {
  return like(aggregate, sql`${aggregate} FILTER (WHERE ${condition})`) as SQL<T>;
}

/** `field` selected under another name. */
export function rename<F extends Field, N extends string>(field: F, name: N) {
  return like(field, sql`${field}`).as(name);
}

/** `count(*)` as an `INTEGER`. DuckDB counts in `BIGINT`, which the driver returns as a `bigint`. */
export function countInt(condition?: SQLWrapper): SQL<number> {
  return condition === undefined
    ? sql<number>`count(*)::INTEGER`
    : sql<number>`(count(*) FILTER (WHERE ${condition}))::INTEGER`;
}

/**
 * A struct literal, `{'key': value, ...}`. The keys are SQL names, not
 * selection keys.
 */
export function struct(entries: Record<string, SQLWrapper>): SQL<Record<string, unknown> | null> {
  const parts = Object.entries(entries).map(
    ([key, value]) => sql`${sql.raw(`'${key.replaceAll("'", "''")}'`)}: ${value}`,
  );
  return sql`{${sql.join(parts, sql`, `)}}`;
}

/**
 * The entry of struct `value` that holds `column`, typed and decoded as
 * `column`, under the column's own name.
 */
export function structEntry<C extends Column>(value: SQLWrapper, column: C) {
  return like(column, sql`struct_extract(${value}, ${sql.raw(`'${column.name}'`)})`).as(
    column.name as C['_']['name'],
  );
}

/**
 * `source` with each of its `sql` fields readable as a column of it.
 *
 * Drizzle renders a reference to a subquery's, CTE's or view's `sql` field
 * as the bare field name, even in a join, where it is ambiguous or binds to
 * the wrong relation: `"host_id" = "host_id"`. A column of a relation renders
 * qualified, `"panel"."host_id"`, wherever the query has more than one, so
 * `qualify` hands each such field out as a column of `source`, typed and
 * decoded as the field. `cte` and `view` apply it.
 */
export function qualify<S extends Subquery | View>(source: S): Qualified<S> {
  const name = is(source, View)
    ? (source as unknown as Record<symbol, { name: string }>)[ViewBaseConfig]!.name
    : source._.alias;
  const fields: Record<string, unknown> = is(source, View)
    ? getViewSelectedFields(source)
    : source._.selectedFields;
  const columns = new Map<string, Column>();
  return new Proxy(source, {
    get(target, key, receiver) {
      if (typeof key === 'string' && Object.hasOwn(fields, key)) {
        const field = fields[key];
        if (is(field, SQL.Aliased)) {
          let column = columns.get(key);
          if (column === undefined) {
            column = columnOf(name, field);
            columns.set(key, column);
          }
          return column;
        }
      }
      return Reflect.get(target, key, receiver);
    },
  }) as Qualified<S>;
}

/** The name a relation is referred to by. */
type RelationName<S extends Subquery | View> = S extends View
  ? S['_']['name']
  : S extends Subquery<infer TAlias>
    ? TAlias
    : string;

/** A column of relation `TRelation` standing for a `sql` field of type `T`. */
export type FieldColumn<T, TRelation extends string> = PgColumn<
  {
    name: string;
    tableName: TRelation;
    dataType: 'custom';
    columnType: 'PgText';
    data: NonNullable<T>;
    driverParam: unknown;
    notNull: null extends T ? false : true;
    hasDefault: false;
    isPrimaryKey: false;
    isAutoincrement: false;
    hasRuntimeDefault: false;
    enumValues: undefined;
    baseColumn: never;
    identity: undefined;
    generated: undefined;
  },
  object,
  object
>;

/** `S` with each of its `sql` fields typed as the column `qualify` hands out for it. */
export type Qualified<S extends Subquery | View> = Omit<S, keyof S['_']['selectedFields']> & {
  [K in keyof S['_']['selectedFields']]: S['_']['selectedFields'][K] extends SQL.Aliased<infer T>
    ? FieldColumn<T, RelationName<S>>
    : S['_']['selectedFields'][K];
};

/**
 * A column of relation `relation` holding `field`'s values, decoded as
 * `field` is. A `text` column rather than a custom type: drizzle-duckdb
 * decodes an expression over a custom-type column, such as
 * `count(DISTINCT column)`, with the column's decoder instead of the
 * expression's own.
 */
function columnOf(relation: string, field: SQL.Aliased): Column {
  const column = pgTable(relation, { column: text(field.fieldAlias) }).column;
  const decoder = decoderOf(field);
  if (decoder !== undefined) column.mapFromDriverValue = (value) => decoder.mapFromDriverValue(value);
  return column;
}

/** A CTE named `alias` over `query`, its fields qualified (see `qualify`). */
export function cte<TAlias extends string, TSelection extends ColumnsSelection>(
  alias: TAlias,
  query: TypedQueryBuilder<TSelection>,
) {
  return qualify(qb.$with(alias).as(query));
}

/** A view named `name` over the query `build` returns, its fields qualified (see `qualify`). */
export function view<TName extends string, TSelection extends ColumnsSelection>(
  name: TName,
  build: (qb: QueryBuilder) => TypedQueryBuilder<TSelection>,
) {
  return qualify(pgView(name).as(build));
}

/** The fields of a built subquery, CTE or view, each a reference to it. */
export function columnsOf<S extends Subquery | View>(source: S): S['_']['selectedFields'] {
  const keys = Object.keys(
    is(source, View) ? getViewSelectedFields(source) : source._.selectedFields,
  );
  return Object.fromEntries(
    keys.map((key) => [key, (source as unknown as Record<string, unknown>)[key]]),
  ) as S['_']['selectedFields'];
}

/** The SQL name a selected field takes. */
export function fieldName(field: Field): string {
  if (is(field, SQL.Aliased)) return field.fieldAlias;
  if (is(field, Column)) return field.name;
  throw new Error('an unaliased sql expression has no name; give it one with .as()');
}

/** `fields` without `keys`: a selection's `* EXCLUDE (...)`. */
export function omit<T extends object, K extends keyof T>(fields: T, ...keys: K[]): Omit<T, K> {
  const result = { ...fields } as Record<string, unknown>;
  for (const key of keys) delete result[key as string];
  return result as Omit<T, K>;
}

/** `fields` limited to `keys`, in the order `keys` lists them. */
export function pick<T extends object, K extends keyof T>(fields: T, ...keys: K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((key) => [key, fields[key]])) as unknown as Pick<T, K>;
}
