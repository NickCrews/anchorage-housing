/** Queries for reviewing: proposals, voter proposals, linkage stats, and a key's example mention. */

import type { Database } from '@anchorage-housing/db/database';
import { votersKeyedSql } from '@anchorage-housing/db/entityViews';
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

/** A raw name and address with this key, for a decision's example columns: a mention's, else a voter's. */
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
  if (row || addressKey === '') return row;
  const [voter] = await db.rows<{ name: string; address: string | null }>(
    `WITH v AS (${votersKeyedSql(`VALUES ${nameKey.split(' ').map((w) => `(${sqlLiteral(w)})`).join(', ')}`)})
     SELECT concat_ws(' ', first_name, middle_name, last_name, suffix_name) AS name,
       CASE WHEN upper(residence_address) = 'PRIVATE'
         THEN concat_ws(', ', mailing_address1, mailing_city, concat_ws(' ', mailing_state, mailing_zip))
         ELSE concat_ws(', ', residence_address, residence_city, residence_zip) END AS address
     FROM v WHERE name_key = ? AND address_key = ?
     ORDER BY voter_id LIMIT 1`,
    [nameKey, addressKey],
  );
  return voter;
}

export interface VoterProposal {
  entity_id: string;
  entity_name: string;
  voter_id: string;
  voter_name: string;
  name_key: string;
  address_key: string;
  evidence: ('residence_is_mailing' | 'mailing_is_mailing' | 'owns_residence')[];
  middle_name_agrees: boolean | null;
  name_matches: number;
  residence_address: string | null;
  residence_city: string | null;
  residence_zip: string | null;
  mailing_address: string;
  registration_date: string | null;
  /** The entity's active short-term rental parcels plus the listings it hosts. */
  str_holdings: number;
}

/** A voter proposal's voter, with the line `entities apply` takes to link it. */
export type VoterCandidate = Omit<VoterProposal, 'entity_id' | 'entity_name' | 'name_matches' | 'str_holdings'> & {
  decision: { name_key: string; address_key: string; entity_id: string; verdict: 'is' };
};

/** One person entity, what its linked mentions say, and the voters it might be. */
export interface VoterProposalGroup {
  entity_id: string;
  entity_name: string;
  str_holdings: number;
  /** The names its linked mentions give, as the sources spell them. */
  names: string[];
  /** The mailing addresses its linked mentions give. */
  mailing_addresses: string[];
  /** The addresses of the parcels it owns, with whether each has a primary residence exemption. */
  owned_parcels: { parcel_id: string; address: string | null; primary_residence_exemption: boolean }[];
  /** How many voters its name matches. */
  name_matches: number;
  candidates: VoterCandidate[];
}

export interface VoterProposalFilter {
  entity?: string;
  /** Only voters with evidence beyond the name. */
  evidence?: boolean;
  /** Entities to show. */
  limit: number;
}

/**
 * Voter proposals, by entity: entities behind more short-term rentals first;
 * for one entity, voters with more evidence first, then those whose middle
 * name agrees, then those with none to compare.
 */
export async function voterProposals(db: Database, filter: VoterProposalFilter): Promise<VoterProposal[]> {
  const where = [
    filter.entity === undefined ? 'true' : `p.entity_id = ${sqlLiteral(filter.entity)}`,
    filter.evidence ? 'len(p.evidence) > 0' : 'true',
  ];
  return db.rows<VoterProposal>(
    `WITH p AS (
       SELECT p.*, (e.str_parcels + e.listings_hosted)::INTEGER AS str_holdings
       FROM entity_voter_proposals p JOIN entities e USING (entity_id)
       WHERE ${where.join(' AND ')}
     ),
     shown AS (
       SELECT DISTINCT entity_id, str_holdings FROM p
       ORDER BY str_holdings DESC, entity_id LIMIT ${Math.trunc(filter.limit)}
     )
     SELECT p.* FROM p JOIN shown USING (entity_id, str_holdings)
     ORDER BY p.str_holdings DESC, p.entity_id, len(p.evidence) DESC,
       CASE p.middle_name_agrees WHEN true THEN 0 WHEN false THEN 2 ELSE 1 END, p.voter_id`,
  );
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

/** voterProposals, one group per entity, with what its linked mentions say: the input for an agent deciding. */
export async function voterProposalGroups(db: Database, filter: VoterProposalFilter): Promise<VoterProposalGroup[]> {
  const rows = await voterProposals(db, filter);
  const ids = [...new Set(rows.map((r) => r.entity_id))];
  if (ids.length === 0) return [];
  const list = ids.map(sqlLiteral).join(', ');
  const mentions = await db.rows<{ entity_id: string; names: string[]; mailing_addresses: string[] | null }>(
    `SELECT entity_id, list(DISTINCT name ORDER BY name) AS names,
       list(DISTINCT address ORDER BY address) FILTER (WHERE address_key <> '' AND address IS NOT NULL AND source <> 'registrations') AS mailing_addresses
     FROM entity_mention_links WHERE entity_id IN (${list}) GROUP BY entity_id`,
  );
  const parcels = await db.rows<{ entity_id: string; parcel_id: string; address: string | null; primary_residence_exemption: boolean }>(
    `SELECT DISTINCT l.entity_id, p.parcel_id, p.parcel_address AS address,
       coalesce(p.exemption_types_all ILIKE '%PRIMARY RES%', false) AS primary_residence_exemption
     FROM entity_mention_links l JOIN property_parcels p ON p.parcel_id = l.record_key
     WHERE l.source = 'property_parcels' AND l.entity_id IN (${list})
     ORDER BY p.parcel_id`,
  );
  const groups = new Map<string, VoterProposalGroup>();
  for (const r of rows) {
    let group = groups.get(r.entity_id);
    if (!group) {
      const m = mentions.find((x) => x.entity_id === r.entity_id);
      group = {
        entity_id: r.entity_id,
        entity_name: r.entity_name,
        str_holdings: r.str_holdings,
        names: m?.names ?? [],
        mailing_addresses: m?.mailing_addresses ?? [],
        owned_parcels: parcels
          .filter((x) => x.entity_id === r.entity_id)
          .map(({ parcel_id, address, primary_residence_exemption }) => ({ parcel_id, address, primary_residence_exemption })),
        name_matches: r.name_matches,
        candidates: [],
      };
      groups.set(r.entity_id, group);
    }
    const { entity_id, entity_name, name_matches, str_holdings, ...voter } = r;
    group.candidates.push({
      ...voter,
      decision: { name_key: r.name_key, address_key: r.address_key, entity_id, verdict: 'is' },
    });
  }
  return [...groups.values()];
}
