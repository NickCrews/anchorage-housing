/** Queries for reviewing: proposals, linkage stats, and a key's example mention. */

import type { Database } from '@anchorage-housing/db/database';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

export interface Proposal {
  name_key: string;
  address_key: string;
  example_name: string;
  example_address: string | null;
  sources: string[];
  roles: string[];
  mentions: number;
  str_mentions: number;
  str_community_councils: string[] | null;
  rule: 'same_name' | 'same_address' | 'owner_of_hosted' | 'new';
  entity_id: string | null;
  entity_name: string | null;
  entity_kind: string | null;
  shares_word: boolean | null;
  related_keys: string[] | null;
}

export interface ProposalFilter {
  /** Only keys behind an active short-term rental in this community council. */
  council?: string;
  /** Include keys behind no active short-term rental. */
  all?: boolean;
  limit: number;
}

/** Proposals, most important key first; for one key, candidates before 'new', and those sharing a word first. */
export async function proposals(db: Database, filter: ProposalFilter): Promise<Proposal[]> {
  const where = [
    filter.all ? 'true' : 'str_mentions > 0',
    filter.council === undefined ? 'true' : `list_contains(str_community_councils, ${sqlLiteral(filter.council)})`,
  ];
  return db.rows<Proposal>(
    `WITH keys AS (
       SELECT DISTINCT name_key, address_key, priority FROM entity_link_proposals
       WHERE ${where.join(' AND ')}
       ORDER BY priority DESC, name_key, address_key LIMIT ${Math.trunc(filter.limit)}
     )
     SELECT p.* EXCLUDE (priority) FROM entity_link_proposals p JOIN keys USING (name_key, address_key)
     ORDER BY keys.priority DESC, p.name_key, p.address_key, p.rule = 'new', p.shares_word DESC NULLS LAST, p.entity_id`,
  );
}

export interface LinkageStats {
  source: string;
  role: string;
  mentions: number;
  linked: number;
  conflict: number;
  not_an_entity: number;
  unlinked: number;
  str_mentions: number;
  str_linked: number;
  str_unlinked: number;
}

export async function linkageStats(db: Database): Promise<LinkageStats[]> {
  return db.rows<LinkageStats>('SELECT * FROM entity_linkage_stats ORDER BY source, role');
}

/** A raw name and address with this key, for a decision's example columns. */
export async function exampleMention(
  db: Database,
  nameKey: string,
  addressKey: string,
): Promise<{ name: string; address: string | null } | undefined> {
  const [row] = await db.rows<{ name: string; address: string | null }>(
    `SELECT name, address FROM entity_mentions
     WHERE name_key = ? AND (? = '' OR address_key = ?)
     ORDER BY source, record_key LIMIT 1`,
    [nameKey, addressKey, addressKey],
  );
  return row;
}

/** The evidence keys whose holding decisions link them to `entityId`, by 'is' or 'includes'. */
export async function decidedKeys(
  db: Database,
  entityId: string,
): Promise<{ name_key: string; address_key: string; verdict: 'is' | 'includes' }[]> {
  return db.rows(
    `SELECT name_key, address_key, verdict FROM entity_decisions
     WHERE entity_id = ? AND verdict IN ('is', 'includes') ORDER BY name_key, address_key`,
    [entityId],
  );
}
