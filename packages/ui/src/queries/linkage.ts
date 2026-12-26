/** How much of the records is linked, and what is left: the tables of the linkage page. */
import { sqlLiteral } from '@anchorage-housing/utils/sql';

import type { Query } from './database';

type Row = Record<string, unknown>;

/** The councils with a mention of an active STR. */
export const COUNCILS_SQL: Query<{ council: string }> = `
  SELECT DISTINCT community_council AS council FROM name_mentions
  WHERE str_active AND community_council IS NOT NULL ORDER BY 1`;

/** How many mentions each source has, and how many are linked. */
export const SOURCE_STATS_SQL: Query<Row> = `SELECT * FROM name_link_stats ORDER BY source, role`;

/** Each council's active-STR mentions by role, and how many are linked or ignored. */
export const COUNCIL_COVERAGE_SQL: Query<Row> = `
  SELECT community_council,
    count(*) FILTER (role = 'owner') AS owners,
    count(*) FILTER (role = 'owner' AND status IN ('linked', 'ignored')) AS owners_done,
    count(*) FILTER (role = 'registrant') AS registrants,
    count(*) FILTER (role = 'registrant' AND status IN ('linked', 'ignored')) AS registrants_done,
    count(*) FILTER (role = 'host') AS hosts,
    count(*) FILTER (role = 'host' AND status IN ('linked', 'ignored')) AS hosts_done,
    count(*) FILTER (status = 'conflict') AS conflicts
  FROM name_mentions_resolved
  WHERE str_active
  GROUP BY ALL
  ORDER BY owners + registrants + hosts DESC`;

/** Unlinked evidence keys and who they might be, for one council or all. */
export const proposalsSql = (council: string | null): Query<Row> => `
  SELECT * FROM name_link_proposals
  WHERE ${council === null ? 'true' : `list_contains(str_community_councils, ${sqlLiteral(council)})`}
  ORDER BY priority DESC, name_key, address_key, rule
  LIMIT 200`;

/** Evidence keys whose links disagree. */
export const CONFLICTS_SQL: Query<Row> = `
  SELECT name_key, address_key, any_value(name) AS example_name, any_value(address) AS example_address,
    count(*) AS mentions, any_value(conflict_ids) AS linked_ids
  FROM name_mentions_resolved WHERE status = 'conflict'
  GROUP BY name_key, address_key ORDER BY mentions DESC`;

/** The people and organizations linked to the most names and addresses, for one council or all. */
export const widestSql = (council: string | null): Query<Row> => `
  SELECT p.* FROM people_and_orgs p
  WHERE ${
    council === null
      ? 'true'
      : `p.linked_id IN (
    SELECT linked_id FROM name_links WHERE str_active AND community_council = ${sqlLiteral(council)})`
  }
  ORDER BY p.name_keys + p.address_keys DESC, p.mentions DESC
  LIMIT 50`;

/** Addresses, but known mail drops, whose mentions link to more than one owner group. */
export const SHARED_ADDRESSES_SQL: Query<Row> = `
  SELECT r.address_key, count(DISTINCT g.group_id) AS groups, list(DISTINCT r.linked_id ORDER BY r.linked_id)[:8] AS linked_ids,
    list(DISTINCT r.name ORDER BY r.name)[:6] AS example_names
  FROM name_links r
  JOIN owner_groups g USING (linked_id)
  WHERE r.address_key <> ''
    AND r.address_key NOT IN (SELECT address_key FROM curated_mail_drops)
  GROUP BY r.address_key HAVING count(DISTINCT g.group_id) > 1
  ORDER BY groups DESC, r.address_key LIMIT 100`;

/** Links that no mention matches. */
export const UNMATCHED_SQL: Query<Row> = `SELECT * FROM name_facts_unmatched ORDER BY decided_on DESC, name_key LIMIT 200`;

/** Addresses that may be mail drops. */
export const MAIL_DROP_PROPOSALS_SQL: Query<Row> = `SELECT * FROM mail_drop_proposals ORDER BY surnames DESC LIMIT 50`;

/** Links by who made them. */
export const BY_REVIEWER_SQL: Query<Row> = `
  SELECT decided_by, verdict, address_key = '' AS any_address, count(*) AS links,
    max(decided_on) AS last_decided
  FROM name_facts GROUP BY ALL ORDER BY links DESC`;

/** Mentions whose name or address contains `term`. */
export const mentionsSql = (term: string): Query<Row> => `
  SELECT source, role, name, address, name_key, address_key, status, linked_ids, str_active
  FROM name_mentions_resolved
  WHERE name ILIKE ${sqlLiteral(`%${term}%`)} OR address ILIKE ${sqlLiteral(`%${term}%`)}
  ORDER BY str_active DESC, name LIMIT 100`;

/** One person or organization. */
export const personSql = (linkedId: string): Query<Row> => `SELECT * EXCLUDE (note, example_names, roles) FROM people_and_orgs WHERE linked_id = ${sqlLiteral(linkedId)}`;

/** The relations a person or organization is in, on either side. */
export const relationsSql = (linkedId: string): Query<Row> => `
  SELECT linked_id, relation, org_id, decided_by, note FROM org_relations
  WHERE linked_id = ${sqlLiteral(linkedId)} OR org_id = ${sqlLiteral(linkedId)}`;

/** The mentions linked to a person or organization. */
export const mentionsOfSql = (linkedId: string): Query<Row> => `
  SELECT source, role, record_key, name, address, community_council, str_active, rule, ids_named
  FROM name_links WHERE linked_id = ${sqlLiteral(linkedId)}
  ORDER BY str_active DESC, role, name LIMIT 500`;

/** The records of one kind on one day, by how they are linked. */
export interface Coverage {
  day: number;
  link: string;
  reviewed: number;
  by_rule: number;
  conflict: number;
  unlinked: number;
  not_applicable: number;
}

export const coverageSql = (scope: string): Query<Coverage> => `SELECT * EXCLUDE (scope) FROM str.linkage_history WHERE scope = ${sqlLiteral(scope)} ORDER BY day`;

const decidedOn = (tables: string[]) => tables.map((t) => `SELECT decided_on FROM str.${t}`).join(' UNION ALL ');

/** What reviewers have recorded, by the day they last changed it. */
export const REVIEWED_SQL: Query<{ day: number; names: number; dwellings: number }> = `
  SELECT decided_on AS day, count(*) FILTER (kind = 'names')::INT AS names, count(*) FILTER (kind = 'dwellings')::INT AS dwellings
  FROM (
    SELECT 'names' AS kind, decided_on FROM (${decidedOn(['curated_people', 'curated_orgs', 'curated_host_links', 'curated_cohost_links', 'curated_name_links', 'curated_ignored_names', 'curated_org_relations', 'curated_mail_drops'])})
    UNION ALL
    SELECT 'dwellings', decided_on FROM (${decidedOn(['curated_dwellings', 'curated_listing_dwellings', 'curated_registration_dwellings', 'curated_listing_registrations', 'curated_lodging_decisions'])})
  ) WHERE decided_on IS NOT NULL GROUP BY 1 ORDER BY 1`;

/** Whether the runs that link the records work, and whether what they made holds together. */
export const HEALTH_SQL: Query<{
  names_days: number | null;
  names_facts: number | null;
  dwellings_days: number | null;
  dwellings_error: string | null;
  dwellings: number | null;
  conflicts: number;
  private_linked: number;
  missing: number;
  unresolved: number;
}> = `
  WITH known AS (SELECT person_id AS id FROM str.curated_people UNION SELECT org_id FROM str.curated_orgs
    UNION SELECT linked_id FROM str.curated_name_links WHERE verdict <> 'is_not' UNION SELECT linked_id FROM str.curated_host_links WHERE verdict <> 'is_not'
    UNION SELECT linked_id FROM str.curated_cohost_links WHERE verdict <> 'is_not')
  SELECT
    (SELECT date_diff('hour', max(loaded_at), now()::TIMESTAMP) / 24 FROM str.curated_name_load_runs) AS names_days,
    (SELECT arg_max(facts, loaded_at) FROM str.curated_name_load_runs) AS names_facts,
    (SELECT date_diff('hour', max(run_finished_at) FILTER (error_summary IS NULL), now()::TIMESTAMP) / 24 FROM str.dwelling_resolve_runs) AS dwellings_days,
    (SELECT arg_max(coalesce(error_summary, ''), run_finished_at) FROM str.dwelling_resolve_runs) AS dwellings_error,
    (SELECT count(DISTINCT dwelling_id) FROM str.dwelling_links)::INT AS dwellings,
    (SELECT coalesce(sum(conflict), 0) FROM str.linkage_history WHERE scope = 'all' AND day = (SELECT max(day) FROM str.linkage_history))::INT AS conflicts,
    (SELECT count(*) FROM str.derived_name_links l JOIN str.state_voters v ON l.linked_id = 'psnvoter' || v.voter_id WHERE upper(v.residence_address) = 'PRIVATE')::INT AS private_linked,
    (SELECT count(*) FROM known WHERE (starts_with(id, 'psnvoter')
        AND id[9:] NOT IN (SELECT voter_id FROM str.state_voters UNION ALL SELECT voter_id FROM str.former_state_voters))
      OR (starts_with(id, 'orgstate')
        AND id[9:] NOT IN (SELECT entity_number FROM str.state_entities UNION ALL SELECT entity_number FROM str.former_state_entities)))::INT AS missing,
    (SELECT count(*) FROM str.curated_former_ids f WHERE f.linked_id NOT IN (SELECT linked_id FROM str.linked_names))::INT AS unresolved`;
