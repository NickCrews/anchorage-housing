import type { DuckDbConnector } from '@sqlrooms/duckdb';

const ATTACHED_SCHEMA = 'str';

/**
 * Views of the attached database that read `party_mentions_resolved`,
 * in dependency order. Each is recreated in the main schema so that it reads
 * the materialized copy instead of recomputing every mention.
 */
const DEPENDENT_VIEWS = [
  'party_groups',
  'listings_active_with_parties',
  'parties',
  'party_group_holdings',
  'party_unlinked_keys',
  'party_link_proposals',
  'party_linkage_stats',
  'party_mail_drop_proposals',
  'party_decisions_unmatched',
];

/** Views read often or costly to compute, kept as tables after the rebinding. */
const MATERIALIZED = ['parties', 'party_unlinked_keys', 'party_link_proposals'];

/**
 * Readies the main schema for the linkage page. DuckDB-WASM runs out of
 * memory when every panel recomputes the party views from the raw sources,
 * so this computes `party_mentions_resolved` once, rebinds the views that
 * read it, and materializes the costly ones. Every other table and party
 * view of the attached database gets a main-schema view of the same name, so
 * the rebound views' unqualified names resolve.
 */
export async function prepareLinkage(connector: DuckDbConnector): Promise<void> {
  const own = new Set(['party_mentions_resolved', ...DEPENDENT_VIEWS]);
  const missing = await connector.query(`
    SELECT table_name FROM duckdb_tables() WHERE database_name = '${ATTACHED_SCHEMA}' AND schema_name = 'main'
    UNION
    SELECT view_name FROM duckdb_views()
    WHERE database_name = '${ATTACHED_SCHEMA}' AND schema_name = 'main' AND starts_with(view_name, 'party_')
    EXCEPT
    SELECT table_name FROM duckdb_tables() WHERE database_name = current_database() AND schema_name = 'main'
    EXCEPT
    SELECT view_name FROM duckdb_views() WHERE database_name = current_database() AND schema_name = 'main'`);
  for (const name of missing.getChild('table_name')?.toArray() ?? []) {
    if (own.has(name)) continue;
    await connector.execute(`CREATE OR REPLACE VIEW "${name}" AS SELECT * FROM ${ATTACHED_SCHEMA}."${name}"`).result;
  }
  await connector.execute(
    `CREATE OR REPLACE TABLE party_mentions_resolved AS SELECT * FROM ${ATTACHED_SCHEMA}.party_mentions_resolved`,
  ).result;
  for (const view of DEPENDENT_VIEWS) {
    const result = await connector.query(
      `SELECT sql FROM duckdb_views() WHERE database_name = '${ATTACHED_SCHEMA}' AND view_name = '${view}'`,
    );
    const sql = result.getChild('sql')?.get(0) as string | undefined;
    if (!sql) throw new Error(`The database has no ${view} view; it predates the party views.`);
    await connector.execute(sql.replace(/^CREATE VIEW/, 'CREATE OR REPLACE VIEW')).result;
  }
  for (const view of MATERIALIZED) {
    await connector.execute(`CREATE OR REPLACE TABLE ${view}_table AS SELECT * FROM ${view}`).result;
    await connector.execute(`DROP VIEW ${view}`).result;
    await connector.execute(`ALTER TABLE ${view}_table RENAME TO ${view}`).result;
  }
}
