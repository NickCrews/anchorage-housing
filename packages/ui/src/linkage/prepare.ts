import type { DuckDbConnector } from '@sqlrooms/duckdb';

import { createTable, materialize } from '../lib/keptTables';

const ATTACHED_SCHEMA = 'str';

/** Computed once from the attached database and kept as a table. */
const BASE = 'entity_mentions';

/**
 * Views of the attached database that read `entity_mentions`, directly or
 * through each other, in dependency order. Each is recreated in the main
 * schema from its own SQL, so it reads the computed table instead of
 * recomputing every mention.
 */
const ENTITY_VIEWS = ['entity_mentions_resolved', 'entity_mention_links', 'listings_active_with_entities', 'entities', 'state_entity_names', 'entity_filings', 'parcel_owner_officials', 'entity_voters', 'entity_places'];

/** The same, for what a reviewer has left to link: slow to compute, and read by the linkage page alone. */
const REVIEW_VIEWS = [
  'entity_group_holdings',
  'entity_unlinked_keys',
  'entity_link_proposals',
  'entity_linkage_stats',
  'entity_mail_drop_proposals',
  'entity_decisions_unmatched',
];

/**
 * Views read often or costly to compute, kept as tables after the rebinding.
 * Each is materialized before the views after it in its list are
 * created, so those read the table.
 */
const MATERIALIZED = new Set(['entity_mentions_resolved', 'entities', 'state_entity_names', 'entity_filings', 'parcel_owner_officials', 'entity_voters', 'entity_places', 'entity_unlinked_keys', 'entity_link_proposals']);

/** Recreates each of `views` in the main schema from its own SQL in the attached database. */
async function rebind(connector: DuckDbConnector, views: string[]): Promise<void> {
  for (const view of views) {
    const result = await connector.query(
      `SELECT sql FROM duckdb_views() WHERE database_name = '${ATTACHED_SCHEMA}' AND view_name = '${view}'`,
    );
    const sql = result.getChild('sql')?.get(0) as string | undefined;
    if (!sql) throw new Error(`The database has no ${view} view; it predates the entity views.`);
    await connector.execute(sql.replace(/^CREATE VIEW/, 'CREATE OR REPLACE VIEW')).result;
    if (MATERIALIZED.has(view)) await materialize(connector, view);
  }
}

/**
 * Readies the entity views in the main schema. DuckDB-WASM runs out of
 * memory when every query recomputes them from the raw sources,
 * so this computes `entity_mentions` once, rebinds the views that read it,
 * and materializes the costly ones. Every other table and view of the
 * attached database gets a main-schema view of the same name, so the rebound
 * views' unqualified names resolve; a view that no longer binds is skipped.
 */
async function prepareEntities(connector: DuckDbConnector): Promise<void> {
  const own = new Set([BASE, ...ENTITY_VIEWS, ...REVIEW_VIEWS]);
  const missing = await connector.query(`
    SELECT table_name FROM duckdb_tables() WHERE database_name = '${ATTACHED_SCHEMA}' AND schema_name = 'main'
    UNION
    SELECT view_name FROM duckdb_views() WHERE database_name = '${ATTACHED_SCHEMA}' AND schema_name = 'main'
    EXCEPT
    SELECT table_name FROM duckdb_tables() WHERE database_name = current_database() AND schema_name = 'main'
    EXCEPT
    SELECT view_name FROM duckdb_views() WHERE database_name = current_database() AND schema_name = 'main'`);
  for (const name of missing.getChild('table_name')?.toArray() ?? []) {
    if (own.has(name)) continue;
    try {
      await connector.execute(`CREATE OR REPLACE VIEW "${name}" AS SELECT * FROM ${ATTACHED_SCHEMA}."${name}"`).result;
    } catch {
      // A view left from an older schema that no longer binds; nothing here reads it.
    }
  }
  await createTable(connector, BASE, `CREATE OR REPLACE TABLE ${BASE} AS SELECT * FROM ${ATTACHED_SCHEMA}.${BASE}`);
  await rebind(connector, ENTITY_VIEWS);
}

let entities: Promise<void> | null = null;
let review: Promise<void> | null = null;

/** The entity views, readied once per page load however many callers ask. */
export const ensureEntities = (connector: DuckDbConnector): Promise<void> => (entities ??= prepareEntities(connector));

/** Those and the views of what is left to link, for the linkage page. */
export const ensureLinkage = (connector: DuckDbConnector): Promise<void> => (review ??= ensureEntities(connector).then(() => rebind(connector, REVIEW_VIEWS)));
