/** Queries for reviewing: proposals, voter proposals, linkage stats, and a key's example mention. */

import type { Database } from '@anchorage-housing/db/database';
import { ID_PREFIXES, votersKeyedSql } from '@anchorage-housing/db/nameViews';
import { HOMEOWNER_EXEMPTION } from '@anchorage-housing/db/views';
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
  linked_id: string | null;
  linked_name: string | null;
  linked_kind: string | null;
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
       SELECT DISTINCT name_key, address_key, priority FROM name_link_proposals
       WHERE ${where.join(' AND ')}
       ORDER BY priority DESC, name_key, address_key LIMIT ${Math.trunc(filter.limit)}
     )
     SELECT p.* EXCLUDE (priority) FROM name_link_proposals p JOIN keys USING (name_key, address_key)
     ORDER BY keys.priority DESC, p.name_key, p.address_key, p.rule = 'new', p.shares_word DESC NULLS LAST, p.linked_id`,
  );
}

export interface LinkageStats {
  source: string;
  role: string;
  mentions: number;
  linked: number;
  linked_by_rule: number;
  conflict: number;
  ignored: number;
  unlinked: number;
  str_mentions: number;
  str_linked: number;
  str_linked_by_rule: number;
  str_unlinked: number;
}

export async function linkageStats(db: Database): Promise<LinkageStats[]> {
  return db.rows<LinkageStats>('SELECT * FROM name_link_stats ORDER BY source, role');
}

export interface EvidenceKey {
  nameKey: string;
  addressKey: string;
}

export interface Example {
  name: string;
  address: string | null;
}

/**
 * For each key, a raw name and address with it, for a link's example
 * columns: a mention's, else a voter's (a voter only with an address);
 * undefined for a key that neither has. One query for the mentions and one
 * for the voters, however many keys.
 */
export async function exampleMentions(db: Database, keys: readonly EvidenceKey[]): Promise<(Example | undefined)[]> {
  if (keys.length === 0) return [];
  const values = keys.map((k, i) => `(${i}, ${sqlLiteral(k.nameKey)}, ${sqlLiteral(k.addressKey)})`).join(', ');
  const found = new Map<number, Example>();
  const mentions = await db.rows<{ i: number; example: Example }>(
    `WITH k(i, name_key, address_key) AS (VALUES ${values})
     SELECT k.i, min_by({'name': m.name, 'address': m.address}, m.source || ' ' || m.record_key) AS example
     FROM k JOIN name_mentions m ON m.name_key = k.name_key AND (k.address_key = '' OR m.address_key = k.address_key)
     GROUP BY k.i`,
  );
  for (const row of mentions) found.set(Number(row.i), row.example);
  const rest = keys.flatMap((k, i) => (found.has(i) || k.addressKey === '' ? [] : [{ ...k, i }]));
  if (rest.length) {
    const restValues = rest.map((k) => `(${k.i}, ${sqlLiteral(k.nameKey)}, ${sqlLiteral(k.addressKey)})`).join(', ');
    const voters = await db.rows<{ i: number; example: Example }>(
      `WITH k(i, name_key, address_key) AS (VALUES ${restValues}),
       v AS (${votersKeyedSql("SELECT DISTINCT unnest(string_split(name_key, ' ')) FROM k")})
       SELECT k.i, min_by({
         'name': concat_ws(' ', v.first_name, v.middle_name, v.last_name, v.suffix_name),
         'address': CASE WHEN upper(v.residence_address) = 'PRIVATE'
           THEN concat_ws(', ', v.mailing_address1, v.mailing_city, concat_ws(' ', v.mailing_state, v.mailing_zip))
           ELSE concat_ws(', ', v.residence_address, v.residence_city, v.residence_zip) END
       }, v.voter_id) AS example
       FROM k JOIN v USING (name_key, address_key)
       GROUP BY k.i`,
    );
    for (const row of voters) found.set(Number(row.i), row.example);
  }
  return keys.map((_, i) => found.get(i));
}

export interface VoterProposal {
  linked_id: string;
  linked_name: string;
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
  /** Their active short-term rental parcels plus the listings they host. */
  str_holdings: number;
}

/** A voter proposal's voter, with the line `names apply` takes to make the person that voter. */
export type VoterCandidate = Omit<VoterProposal, 'linked_id' | 'linked_name' | 'name_matches' | 'str_holdings'> & {
  decision: { former_id: string; linked_id: string; note: string };
};

/** One person, what their linked mentions say, and the voters they might be. */
export interface VoterProposalGroup {
  linked_id: string;
  linked_name: string;
  str_holdings: number;
  /** The names their linked mentions give, as the sources spell them. */
  names: string[];
  /** The mailing addresses their linked mentions give. */
  mailing_addresses: string[];
  /** The addresses of the parcels they own, with whether each has a primary residence exemption. */
  owned_parcels: { parcel_id: string; address: string | null; primary_residence_exemption: boolean }[];
  /** How many voters their name matches. */
  name_matches: number;
  candidates: VoterCandidate[];
}

export interface VoterProposalFilter {
  personId?: string;
  /** Only voters with evidence beyond the name. */
  evidence?: boolean;
  /** People to show. */
  limit: number;
}

/**
 * Voter proposals, by person: those behind more short-term rentals first;
 * for one person, voters with more evidence first, then those whose middle
 * name agrees, then those with none to compare.
 */
export async function voterProposals(db: Database, filter: VoterProposalFilter): Promise<VoterProposal[]> {
  const where = [
    filter.personId === undefined ? 'true' : `p.linked_id = ${sqlLiteral(filter.personId)}`,
    filter.evidence ? 'len(p.evidence) > 0' : 'true',
  ];
  return db.rows<VoterProposal>(
    `WITH p AS (
       SELECT p.*, (e.str_parcels + e.listings_hosted)::INTEGER AS str_holdings
       FROM person_voter_proposals p JOIN people_and_orgs e USING (linked_id)
       WHERE ${where.join(' AND ')}
     ),
     shown AS (
       SELECT DISTINCT linked_id, str_holdings FROM p
       ORDER BY str_holdings DESC, linked_id LIMIT ${Math.trunc(filter.limit)}
     )
     SELECT p.* FROM p JOIN shown USING (linked_id, str_holdings)
     ORDER BY p.str_holdings DESC, p.linked_id, len(p.evidence) DESC,
       CASE p.middle_name_agrees WHEN true THEN 0 WHEN false THEN 2 ELSE 1 END, p.voter_id`,
  );
}

/** The voter and filing ids among `ids` that the State's lists, as they are or were, do not have. */
export async function unknownStateIds(db: Database, ids: readonly string[]): Promise<string[]> {
  const stateIds = [...new Set(ids)].filter((id) => id.startsWith(ID_PREFIXES.voter) || id.startsWith(ID_PREFIXES.filing));
  if (stateIds.length === 0) return [];
  const rows = await db.rows<{ id: string }>(
    `WITH given(id) AS (VALUES ${stateIds.map((id) => `(${sqlLiteral(id)})`).join(', ')})
     SELECT id FROM given WHERE NOT EXISTS (
       SELECT 1 FROM (
         SELECT '${ID_PREFIXES.voter}' || voter_id AS known FROM state_voters
         UNION ALL SELECT '${ID_PREFIXES.voter}' || voter_id FROM former_state_voters
         UNION ALL SELECT '${ID_PREFIXES.filing}' || entity_number FROM state_entities
         UNION ALL SELECT '${ID_PREFIXES.filing}' || entity_number FROM former_state_entities
       ) WHERE known = given.id
     ) ORDER BY id`,
  );
  return rows.map((r) => r.id);
}

/** voterProposals, one group per person, with what their linked mentions say: the input for an agent deciding. */
export async function voterProposalGroups(db: Database, filter: VoterProposalFilter): Promise<VoterProposalGroup[]> {
  const rows = await voterProposals(db, filter);
  const ids = [...new Set(rows.map((r) => r.linked_id))];
  if (ids.length === 0) return [];
  const list = ids.map(sqlLiteral).join(', ');
  const mentions = await db.rows<{ linked_id: string; names: string[]; mailing_addresses: string[] | null }>(
    `SELECT linked_id, list(DISTINCT name ORDER BY name) AS names,
       list(DISTINCT address ORDER BY address) FILTER (WHERE address_key <> '' AND address IS NOT NULL AND source <> 'registrations') AS mailing_addresses
     FROM name_links WHERE linked_id IN (${list}) GROUP BY linked_id`,
  );
  const parcels = await db.rows<{ linked_id: string; parcel_id: string; address: string | null; primary_residence_exemption: boolean }>(
    `SELECT DISTINCT l.linked_id, p.parcel_id, p.parcel_address AS address,
       coalesce(p.exemption_types_all ILIKE '%${HOMEOWNER_EXEMPTION}%', false) AS primary_residence_exemption
     FROM name_links l JOIN property_parcels p ON p.parcel_id = l.record_key
     WHERE l.source = 'property_parcels' AND l.linked_id IN (${list})
     ORDER BY p.parcel_id`,
  );
  const groups = new Map<string, VoterProposalGroup>();
  for (const r of rows) {
    let group = groups.get(r.linked_id);
    if (!group) {
      const m = mentions.find((x) => x.linked_id === r.linked_id);
      group = {
        linked_id: r.linked_id,
        linked_name: r.linked_name,
        str_holdings: r.str_holdings,
        names: m?.names ?? [],
        mailing_addresses: m?.mailing_addresses ?? [],
        owned_parcels: parcels
          .filter((x) => x.linked_id === r.linked_id)
          .map(({ parcel_id, address, primary_residence_exemption }) => ({ parcel_id, address, primary_residence_exemption })),
        name_matches: r.name_matches,
        candidates: [],
      };
      groups.set(r.linked_id, group);
    }
    const { linked_id, linked_name, name_matches, str_holdings, ...voter } = r;
    group.candidates.push({
      ...voter,
      decision: {
        former_id: linked_id,
        linked_id: `${ID_PREFIXES.voter}${r.voter_id}`,
        note: r.evidence.length ? `voter: ${r.evidence.join(', ')}` : '',
      },
    });
  }
  return [...groups.values()];
}
