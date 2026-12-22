/**
 * Every view this package defines, in dependency order, with the statements
 * that create it. `connect` runs these.
 */

import { is, SQL, Table, Column, View, type SQLWrapper } from 'drizzle-orm';
import { getViewConfig, isPgView, type PgView } from 'drizzle-orm/pg-core';

import * as dwellingViews from './dwellingViews.ts';
import * as entityViews from './entityViews.ts';
import { commentsOf, sqlText } from './query.ts';
import * as views from './views.ts';

export interface ViewDefinition {
  readonly name: string;
  readonly view: PgView;
  /** The views its query reads directly. */
  readonly reads: readonly PgView[];
  /** The statements that create it, or replace it, with its comments. */
  readonly statements: readonly string[];
}

/** Collect the views `chunk`, part of a query, selects from. */
function collectViews(chunk: unknown, found: Set<PgView>): void {
  if (isPgView(chunk)) {
    found.add(chunk);
  } else if (is(chunk, SQL)) {
    for (const part of chunk.queryChunks) collectViews(part, found);
  } else if (Array.isArray(chunk)) {
    for (const part of chunk) collectViews(part, found);
  } else if (typeof chunk === 'object' && chunk !== null && 'getSQL' in chunk) {
    // A column's getSQL is the column itself.
    if (is(chunk, Column) || is(chunk, Table) || is(chunk, View)) return;
    const inner = (chunk as SQLWrapper).getSQL();
    if (inner.queryChunks[0] !== chunk) collectViews(inner, found);
  }
}

function identifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function literal(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

function define(view: PgView): ViewDefinition {
  const { name, query, selectedFields } = getViewConfig(view);
  if (query === undefined) throw new Error(`view ${name} has no query`);
  const reads = new Set<PgView>();
  collectViews(query, reads);

  const statements = [`CREATE OR REPLACE VIEW ${identifier(name)} AS\n${sqlText(query)};`];
  const { comment, columnComments = {} } = commentsOf(view);
  if (comment !== undefined) statements.push(`COMMENT ON VIEW ${identifier(name)} IS ${literal(comment)};`);
  for (const [key, text] of Object.entries(columnComments)) {
    if (text === undefined) continue;
    const column = selectedFields[key] as Column;
    statements.push(`COMMENT ON COLUMN ${identifier(name)}.${identifier(column.name)} IS ${literal(text)};`);
  }
  return { name, view, reads: [...reads], statements };
}

/** `definitions`, each after the views it reads. */
function inDependencyOrder(definitions: readonly ViewDefinition[]): ViewDefinition[] {
  const byView = new Map(definitions.map((definition) => [definition.view, definition]));
  const ordered = new Set<ViewDefinition>();
  const visit = (definition: ViewDefinition): void => {
    if (ordered.has(definition)) return;
    for (const read of definition.reads) {
      const dependency = byView.get(read);
      if (dependency === undefined) {
        throw new Error(`view ${definition.name} reads ${getViewConfig(read).name}, which its module does not export`);
      }
      visit(dependency);
    }
    ordered.add(definition);
  };
  definitions.forEach(visit);
  return [...ordered];
}

export const VIEWS: readonly ViewDefinition[] = inDependencyOrder(
  [views, entityViews, dwellingViews].flatMap((module) => Object.values(module).filter(isPgView).map(define)),
);

/** Views that a database may hold and this package does not define. */
const DROPPED_VIEWS = ['host_portfolios', 'license_pages_latest'];

/** The SQL `connect` runs to drop `DROPPED_VIEWS` and create every view. */
export function viewsSql(): string {
  return [
    ...DROPPED_VIEWS.map((name) => `DROP VIEW IF EXISTS ${identifier(name)};`),
    ...VIEWS.flatMap(({ statements }) => statements),
  ].join('\n');
}
