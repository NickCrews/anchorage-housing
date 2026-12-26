import { ATTACHED_SCHEMA, rebind, type SiteDatabase } from './database';

/** Computed once from the attached database and kept as a table. */
const BASE = 'name_mentions';

/**
 * Views of the attached database that read `name_mentions`, directly or
 * through each other, in dependency order. Each is recreated in the main
 * schema from its own SQL, so it reads the computed table instead of
 * recomputing every mention.
 */
const NAME_VIEWS = ['name_facts', 'linked_names', 'name_mentions_resolved', 'name_links', 'listings_active_with_names', 'people_and_orgs', 'state_company_names', 'org_filings', 'parcel_owner_officials', 'person_voters', 'linked_places', 'parcel_owner_voters'];

/** The same, for what a reviewer has left to link: slow to compute, and read by the linkage page alone. */
const REVIEW_VIEWS = [
  'owner_group_holdings',
  'unlinked_names',
  'name_link_proposals',
  'name_link_stats',
  'mail_drop_proposals',
  'name_facts_unmatched',
];

/**
 * Views read often or costly to compute, kept as tables after the rebinding.
 * Each is materialized before the views after it in its list are
 * created, so those read the table.
 */
const MATERIALIZED = new Set(['linked_names', 'name_mentions_resolved', 'people_and_orgs', 'state_company_names', 'org_filings', 'parcel_owner_officials', 'person_voters', 'linked_places', 'parcel_owner_voters', 'unlinked_names', 'name_link_proposals']);

/**
 * Readies the views of names and who they are in the main schema. DuckDB-WASM runs out of
 * memory when every query recomputes them from the raw sources,
 * so this computes `name_mentions` once, rebinds the views that read it,
 * and materializes the costly ones. Every other table and view of the
 * attached database gets a main-schema view of the same name, so the rebound
 * views' unqualified names resolve; a view that no longer binds is skipped.
 */
export async function prepareNames(db: SiteDatabase): Promise<void> {
  const own = new Set([BASE, ...NAME_VIEWS, ...REVIEW_VIEWS]);
  const missing = await db.rows<{ name: string }>(`
    SELECT table_name AS name FROM duckdb_tables() WHERE database_name = '${ATTACHED_SCHEMA}' AND schema_name = 'main'
    UNION
    SELECT view_name FROM duckdb_views() WHERE database_name = '${ATTACHED_SCHEMA}' AND schema_name = 'main'
    EXCEPT
    SELECT table_name FROM duckdb_tables() WHERE database_name = current_database() AND schema_name = 'main'
    EXCEPT
    SELECT view_name FROM duckdb_views() WHERE database_name = current_database() AND schema_name = 'main'`);
  for (const { name } of missing) {
    if (own.has(name)) continue;
    try {
      await db.run(`CREATE OR REPLACE VIEW "${name}" AS SELECT * FROM ${ATTACHED_SCHEMA}."${name}"`);
    } catch {
      // A view left from an older schema that no longer binds; nothing here reads it.
    }
  }
  await db.createTable(BASE, `CREATE OR REPLACE TABLE ${BASE} AS SELECT * FROM ${ATTACHED_SCHEMA}.${BASE}`);
  await rebind(db, NAME_VIEWS, MATERIALIZED);
}

/** Readies what a reviewer has left to link, after `prepareNames`. */
export const prepareReview = (db: SiteDatabase): Promise<void> => rebind(db, REVIEW_VIEWS, MATERIALIZED);
