/**
 * Combined owners: which parcels have one owner, though the Muni's records
 * spell the owner's name several ways or name a different company on each.
 *
 * Each parcel gets keys, such as its owner's name or the company that owns the
 * owner. Parcels that share a key have one owner, and so do those joined
 * through others. `RULES` says what makes a key.
 */

import { sqlLiteral, sqlList } from '@anchorage-housing/utils/sql';
import type { Database } from '@anchorage-housing/db/database';
import { addressKeyText, ID_PREFIXES, nameKeyText } from '@anchorage-housing/db/nameViews';
import { derivedCombinedOwners } from '@anchorage-housing/db/schema';
import { livingUnitsText } from '@anchorage-housing/db/views';

/** What can show that two parcels have one owner, in the order `rules` lists them. */
export const RULES = [
  // A company's name, or a person's that is long enough to be theirs alone, at any address.
  'same_name',
  // Any name, with the same mailing address, or two that begin alike there.
  'same_name_and_address',
  // `name_links` links both to one person or organization, or to some that `owner_groups` joins.
  'linked',
  // The State's filings give both companies an owner in common, or give a company the other parcel's owner.
  'state_filing',
  // Companies at one mailing address, most of which the other rules show to have one owner. Never a government, whose tenants can get its mail.
  'shared_office',
] as const;
type Rule = (typeof RULES)[number];

/** Titles of those who own a company or control it. A limited partner only invests, often in many owners' projects. */
const OWNING_TITLES = ['Member', 'Shareholder', 'Partner', 'General Partner', 'Owner'];
/** How many parent companies up a company's owners are followed. */
const MAX_PARENTS = 6;
/** How many different words a person's or trust's name needs to be taken for one owner's wherever their mail goes. */
const TELLING_WORDS = 4;
/** How many words at the start two companies' names at one address must share to be one owner's. */
const LEADING_WORDS = 3;
/** The fewest companies at an address, and the share of them with one owner, for it to be that owner's office. */
const OFFICE_NAMES = 5;
const OFFICE_SHARE = 0.6;

const GOVERNMENT = String.raw`\b(MUNICIPALITY OF|STATE OF ALASKA|UNITED STATES|U S A|USA|ARR|ALASKA RAILROAD|ALASKA HOUSING FINANCE|HOUSING AUTHORITY|UNIVERSITY OF ALASKA|SCHOOL DISTRICT)\b`;
const NONPROFIT = String.raw`\b(CHURCH|PARISH|ARCHDIOCESE|DIOCESE|HABITAT FOR HUMANITY|VOLUNTEERS OF AMERICA|SALVATION ARMY|PRESBYTERIAN|BAPTIST|LUTHERAN)\b`;
/** Words of an organization's name, some as the Muni's records cut them. */
const COMPANY = String.raw`\b(LLC|L L C|LL|INC|CORP|CORPORATION|CO|COMPANY|LP|LLP|LTD|LIMITED|PARTNERS|PARTNERSHIP|PRTNRSHP|HOLDINGS|PROPERTIES|ENTERPRISES|INVESTMENTS|ASSN|ASSOC|ASSOCIATION|ASSOCIATES|GROUP|APARTME\w*|APPARTMENTS|APRTMENTS|APTS|CONDOS|VILLAGE|PLAZA|MANOR|TOWNHOMES|TOWNHOUSES|AUTHORITY|BANK|SERVICES|FOUNDATION|HOUSING)\b`;
const TRUST = String.raw`\b(TRUST|TRST|TRUS|TRU|TR|TTEES?|TRUSTEES?|REVOCABLE|LIVING|LIV|REV)\b`;
/** Words that many people's and trusts' names share. */
const COMMON =
  'TRUST TRU TRUS TRST TRUSTEE TRUSTEES COTRUSTEES TTEE TTEES TR TE REVOCABLE REV LIV IRREVOCABLE LIVING FAMILY JOINT COMMUNITY PROPERTY PROP DECLARATION SURVIVORS OF JR SR II III IV ESTATE AK ALASKA AKA TOD'.split(' ');

/** A name without whom its mail is in care of, and what it does business as. */
const owned = (name: string) => `coalesce(nullif(trim(regexp_replace(upper(${name}), '(\\bC/O\\b|\\bATTN\\b|\\bDBA\\b).*$', '')), ''), ${name})`;

/** The Muni's parcel records cut many owner names at this length. */
const NAME_CUT = 30;
/** A company's name in words, in order, with its kind spelled one way. */
const spelled = (name: string) =>
  [
    ["['’.]", ''],
    ['[^A-Z0-9]+', ' '],
    ['\\b(L L C|LIMITED LIABILITY COMPANY|LIMITED LIABILITY CO|LTD LIABILITY COMPANY)\\b', 'LLC'],
    ['\\bLIMITED PARTNERSHIP\\b', 'LP'],
  ].reduce((sql, [pattern, to]) => `regexp_replace(${sql}, ${sqlLiteral(pattern!)}, '${to}', 'g')`, `upper(${name})`);

/** Two costly views, read more than once. */
const COMPANIES_SQL = 'CREATE OR REPLACE TEMP TABLE owner_companies AS SELECT * FROM state_company_names';
const LINKS_SQL = `
  CREATE OR REPLACE TEMP TABLE owner_links AS
  SELECT record_key, linked_id FROM name_links WHERE source = 'property_parcels' AND linked_id IS NOT NULL`;

/**
 * The owner of each parcel, without those the Muni does not name, and its State filing.
 * The filing has the owner's name, or a name that starts with it: a cut one that
 * no other filing starts with, or one with the owner's mailing address. What a name is linked to goes first.
 */
const OWNERS_SQL = `
  CREATE OR REPLACE TEMP TABLE owner_parcels AS
  WITH names AS (
    SELECT owner_name, ${nameKeyText(owned('owner_name'))} AS name_key, trim(regexp_replace(upper(${owned('owner_name')}), '[.]|%\\s*[A-Z].*$', '', 'g')) AS plain
    FROM (SELECT DISTINCT owner_name FROM property_parcels WHERE owner_name NOT ILIKE '%OWNER OF RECORD%')
  ),
  mailed AS (
    SELECT owner_address, owner_zip, ${addressKeyText('owner_address', 'owner_zip')} AS mail_key FROM (SELECT DISTINCT owner_address, owner_zip FROM property_parcels)
  ),
  owners AS (
    SELECT p.parcel_id, p.owner_name, n.name_key, n.plain, coalesce(${livingUnitsText()}, 0) AS living_units,
           -- A mail drop says nothing of who shares it.
           CASE WHEN m.mail_key NOT IN (SELECT address_key FROM curated_mail_drops) THEN nullif(m.mail_key, '') END AS mail_key
    FROM property_parcels p JOIN names n USING (owner_name)
    LEFT JOIN mailed m ON m.owner_address IS NOT DISTINCT FROM p.owner_address AND m.owner_zip IS NOT DISTINCT FROM p.owner_zip
    WHERE n.name_key IS NOT NULL AND n.name_key NOT IN (SELECT name_key FROM curated_ignored_names)
  ),
  -- The company the name is linked to, which a reviewer may have said.
  linked AS (
    SELECT record_key AS parcel_id, substr(any_value(linked_id), ${ID_PREFIXES.filing.length + 1}) AS entity_number
    FROM owner_links GROUP BY 1 HAVING count(DISTINCT linked_id) = 1 AND any_value(linked_id) LIKE '${ID_PREFIXES.filing}%'
  ),
  unfiled AS (
    SELECT DISTINCT owner_name, trim(${spelled('plain')}) AS words, length(owner_name) = ${NAME_CUT} AS is_cut, mail_key
    FROM owners WHERE name_key NOT IN (SELECT name_key FROM owner_companies) AND regexp_matches(plain, '\\S+\\s+\\S+\\s+\\S')
  ),
  filed AS (
    SELECT entity_number, words, split_part(words, ' ', 1) AS first_word, ${addressKeyText('mailing_line1', 'mailing_zip')} AS mail_key
    FROM (SELECT *, trim(${spelled('legal_name')}) AS words FROM state_entities WHERE entity_number IN (SELECT entity_number FROM owner_companies))
    WHERE split_part(words, ' ', 1) IN (SELECT split_part(words, ' ', 1) FROM unfiled)
  ),
  begun AS (
    SELECT u.owner_name, u.mail_key, f.entity_number, u.is_cut, coalesce(f.mail_key = u.mail_key, false) AS same_mail
    FROM unfiled u JOIN filed f ON f.first_word = split_part(u.words, ' ', 1)
      AND (starts_with(f.words, u.words || ' ') OR (u.is_cut AND starts_with(f.words, u.words)))
  ),
  found AS (
    SELECT owner_name, mail_key,
           CASE WHEN count(*) FILTER (WHERE same_mail) = 1 THEN any_value(entity_number) FILTER (WHERE same_mail)
                WHEN count(*) = 1 AND bool_and(is_cut) THEN any_value(entity_number) END AS entity_number
    FROM begun GROUP BY 1, 2
  )
  SELECT p.*,
         CASE WHEN regexp_matches(p.plain, ${sqlLiteral(GOVERNMENT)}) THEN 'government'
              WHEN regexp_matches(p.plain, ${sqlLiteral(NONPROFIT)}) OR se.entity_type = 'Nonprofit Corporation' THEN 'nonprofit'
              -- A person's name has more than one word.
              WHEN se.entity_number IS NOT NULL OR NOT contains(p.plain, ' ') OR regexp_matches(p.plain, ${sqlLiteral(COMPANY)}) THEN 'company'
              WHEN regexp_matches(p.plain, ${sqlLiteral(TRUST)}) THEN 'trust' ELSE 'person' END AS kind,
         se.entity_number
  FROM owners p LEFT JOIN owner_companies c USING (name_key)
  LEFT JOIN linked l USING (parcel_id)
  LEFT JOIN found f ON f.owner_name = p.owner_name AND f.mail_key IS NOT DISTINCT FROM p.mail_key
  LEFT JOIN state_entities se ON se.entity_number = coalesce(l.entity_number, c.entity_number, f.entity_number)`;

/** Each company that owns a parcel, and those that own it: the company itself, then its owners' owners. `via` is the name of the one between, if any. */
const PARENTS_SQL = `
  CREATE OR REPLACE TEMP TABLE owner_parents AS
  WITH RECURSIVE officials AS (
    SELECT DISTINCT parent_entity_number, official_last_or_entity_name AS name, official_entity_number FROM state_entity_officials
    WHERE official_first_name IS NULL AND official_last_or_entity_name IS NOT NULL AND official_title IN ${sqlList(OWNING_TITLES)}
  ),
  names AS (SELECT name, ${nameKeyText('name')} AS name_key FROM (SELECT DISTINCT name FROM officials)),
  owning AS (
    SELECT o.parent_entity_number AS entity_number, o.name, n.name_key, coalesce(o.official_entity_number, c.entity_number) AS owner_number
    FROM officials o JOIN names n USING (name) LEFT JOIN owner_companies c USING (name_key)
  ),
  reach AS (
    SELECT DISTINCT entity_number AS company, entity_number AS reached, NULL::VARCHAR AS name, NULL::VARCHAR AS name_key, NULL::VARCHAR AS via, 0 AS steps FROM owner_parcels WHERE entity_number IS NOT NULL
    UNION
    SELECT r.company, o.owner_number, o.name, o.name_key, r.name_key, r.steps + 1 FROM reach r JOIN owning o ON o.entity_number = r.reached WHERE r.steps < ${MAX_PARENTS}
  )
  SELECT DISTINCT company, reached, name, name_key, via FROM reach`;

/** Every key of every parcel, with the rule that made it. */
const KEYS_SQL = `
  WITH people AS (
    SELECT DISTINCT p.company, trim(concat_ws(' ', o.official_first_name, o.official_last_or_entity_name)) AS name
    FROM owner_parents p JOIN state_entity_officials o ON o.parent_entity_number = p.reached
    WHERE o.official_first_name IS NOT NULL AND o.official_title IN ${sqlList(OWNING_TITLES)}
  ),
  -- Names without numbers and the words many share. A person's surname is first.
  worded AS (
    SELECT DISTINCT name_key, mail_key, string_split_regex(plain, '[^A-Z0-9]+') AS words, kind IN ('person', 'trust') AS is_people,
           list_filter(string_split(name_key, ' '), lambda w: len(w) > 1 AND NOT regexp_matches(w, '^[0-9]+$') AND w NOT IN ${sqlList(COMMON)}) AS telling
    FROM owner_parcels WHERE mail_key IS NOT NULL
  ),
  alike AS (
    SELECT a.mail_key, a.name_key AS one, b.name_key AS other FROM worded a JOIN worded b ON a.mail_key = b.mail_key AND a.words[1] = b.words[1] AND a.name_key < b.name_key
    WHERE a.is_people = b.is_people
      AND CASE WHEN a.is_people THEN len(list_intersect(a.telling, b.telling)) >= 2
               ELSE len(a.words) >= ${LEADING_WORDS} AND a.words[:${LEADING_WORDS}] = b.words[:${LEADING_WORDS}] END
  ),
  company_people AS (
    SELECT o.parcel_id, o.mail_key, k.name_key, list_filter(string_split(k.name_key, ' '), lambda w: len(w) > 1) AS words
    FROM owner_parcels o JOIN (SELECT company, ${nameKeyText('name')} AS name_key FROM people) k ON k.company = o.entity_number
    WHERE o.mail_key IS NOT NULL
  )
  SELECT parcel_id, 'same_name' AS rule, 'name ' || name_key AS key FROM owner_parcels
  WHERE kind NOT IN ('person', 'trust')
     OR len(list_filter(string_split(name_key, ' '), lambda w: len(w) > 1 AND NOT regexp_matches(w, '^[0-9]+$') AND w NOT IN ${sqlList(COMMON)})) >= ${TELLING_WORDS}
  UNION ALL
  SELECT parcel_id, 'same_name_and_address', 'name at ' || name_key || '|' || mail_key FROM owner_parcels WHERE mail_key IS NOT NULL
  UNION ALL
  SELECT o.parcel_id, 'same_name_and_address', 'alike ' || a.one || '|' || a.other || '|' || a.mail_key
  FROM alike a JOIN owner_parcels o ON o.mail_key = a.mail_key AND o.name_key IN (a.one, a.other)
  UNION ALL
  SELECT l.record_key, 'linked', 'group ' || coalesce(g.group_id, l.linked_id) FROM owner_links l LEFT JOIN owner_groups g USING (linked_id)
  UNION ALL
  -- A parcel in the name of a company that owns others has that company's name for a key.
  SELECT o.parcel_id, 'state_filing', 'filing ' || p.reached FROM owner_parcels o JOIN owner_parents p ON p.company = o.entity_number WHERE p.reached IS NOT NULL
  UNION ALL
  SELECT o.parcel_id, 'state_filing', 'company ' || p.name_key FROM owner_parcels o JOIN owner_parents p ON p.company = o.entity_number WHERE p.name_key IS NOT NULL
  UNION ALL
  SELECT parcel_id, 'state_filing', 'company ' || name_key FROM owner_parcels WHERE kind NOT IN ('person', 'trust')
  UNION ALL
  -- Names repeat between people, so a person has to share the mailing address too.
  SELECT parcel_id, 'state_filing', 'person ' || name_key || '|' || mail_key FROM company_people
  UNION ALL
  SELECT unnest([c.parcel_id, o.parcel_id]), 'state_filing', 'own ' || c.parcel_id || ' ' || o.parcel_id
  FROM company_people c JOIN owner_parcels o USING (mail_key)
  WHERE o.kind IN ('person', 'trust') AND len(c.words) > 1 AND list_has_all(string_split(o.name_key, ' '), c.words)`;

/** Sets of parcels, joined two at a time. */
class Sets {
  private readonly parent = new Map<string, string>();
  find(id: string): string {
    let root = id;
    for (let up = this.parent.get(root); up !== undefined; up = this.parent.get(root)) root = up;
    for (let at = id; at !== root; ) {
      const up = this.parent.get(at)!;
      this.parent.set(at, root);
      at = up;
    }
    return root;
  }
  /** The set of both, known by its smallest id. */
  join(a: string, b: string): void {
    const [low, high] = [this.find(a), this.find(b)].sort();
    if (low !== high) this.parent.set(high!, low!);
  }
}

interface OwnerParcel {
  parcel_id: string;
  owner_name: string;
  name_key: string;
  living_units: number;
  mail_key: string | null;
  kind: string;
  entity_number: string | null;
}

const groupBy = <T>(rows: Iterable<T>, key: (row: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
};

/** Work out `derived_combined_owners` afresh, after the name links. */
export async function combineOwners(db: Database): Promise<void> {
  await db.run(COMPANIES_SQL);
  await db.run(LINKS_SQL);
  await db.run(OWNERS_SQL);
  await db.run(PARENTS_SQL);
  const parcels = await db.rows<OwnerParcel>('SELECT * FROM owner_parcels ORDER BY parcel_id');
  const keys = await db.rows<{ parcel_id: string; rule: Rule; key: string }>(KEYS_SQL);
  const parents = await db.rows<{ company: string; name: string; name_key: string; entity_type: string | null }>(`
    SELECT p.company, min(coalesce(e.legal_name, p.name)) AS name, p.name_key, any_value(e.entity_type) AS entity_type
    FROM owner_parents p LEFT JOIN state_entities e ON e.entity_number = p.reached WHERE p.name_key IS NOT NULL GROUP BY p.company, p.name_key`);

  const ownings = await db.rows<{ via: string; name_key: string }>('SELECT DISTINCT via, name_key FROM owner_parents WHERE via IS NOT NULL AND name_key IS NOT NULL');
  const ownersOf = new Map([...groupBy(ownings, (o) => o.via)].map(([company, by]) => [company, by.map((o) => o.name_key)]));

  const known = new Set(parcels.map((p) => p.parcel_id));
  const sets = new Sets();
  const rulesOf = new Map<string, Set<Rule>>();
  const joinAll = (ids: string[], rule: Rule) => {
    for (const id of ids) {
      sets.join(ids[0]!, id);
      const rules = rulesOf.get(id);
      if (rules) rules.add(rule);
      else rulesOf.set(id, new Set([rule]));
    }
  };
  for (const rows of groupBy(keys, (k) => `${k.rule} ${k.key}`).values()) {
    const ids = [...new Set(rows.map((r) => r.parcel_id))].filter((id) => known.has(id));
    if (ids.length > 1) joinAll(ids, rows[0]!.rule);
  }

  // Decided for every address before any is joined, so the order of the addresses does not matter.
  const companies = parcels.filter((p) => p.mail_key !== null && p.kind !== 'person' && p.kind !== 'trust' && p.kind !== 'government');
  const offices: string[][] = [];
  for (const here of groupBy(companies, (p) => p.mail_key!).values()) {
    const owners = [...groupBy(here, (p) => sets.find(p.parcel_id)).values()].map((ps) => new Set(ps.map((p) => p.name_key)).size);
    const names = new Set(here.map((p) => p.name_key)).size;
    if (owners.length > 1 && names >= OFFICE_NAMES && Math.max(...owners) >= OFFICE_SHARE * names) offices.push(here.map((p) => p.parcel_id));
  }
  for (const ids of offices) joinAll(ids, 'shared_office');

  const parentsOf = groupBy(parents, (p) => p.company);
  const rows = [...groupBy(parcels, (p) => sets.find(p.parcel_id))].flatMap(([id, held]) => {
    const { name, kind } = mainName(held, parentsOf, ownersOf);
    return held.map((p) => ({
      parcelId: p.parcel_id,
      combinedOwnerId: `own${id}`,
      combinedOwnerName: name,
      // What a public or nonprofit owner holds through a company is still theirs.
      ownerKind: kind === 'government' || kind === 'nonprofit' ? kind : p.kind,
      livingUnits: p.living_units,
      rules: RULES.filter((rule) => rulesOf.get(p.parcel_id)?.has(rule)),
    }));
  });
  await db.run('DELETE FROM derived_combined_owners');
  await db.appendRows(derivedCombinedOwners, rows);
  for (const table of ['owner_parcels', 'owner_parents', 'owner_companies', 'owner_links']) await db.run(`DROP TABLE ${table}`);
}

/** Whether `company` is owned by `owner`, itself or through others. */
function isUnder(company: string, owner: string, ownersOf: Map<string, string[]>): boolean {
  const seen = new Set([company]);
  for (const at of seen) for (const up of ownersOf.get(at) ?? []) seen.add(up);
  return company !== owner && seen.has(owner);
}

/** A name without whom its mail is in care of. */
const shown = (name: string) => name.replace(/\s*(%\s*[A-Z]|\bC\/O\b|\bATTN\b).*$/, '') || name;

/**
 * The name that says most about who a combined owner is: that on the parcels with the most
 * living units, then the most parcels, unless one company behind them covers more. A
 * government or nonprofit goes before others that cover as much. Where another company behind
 * them covers at least half as much, they own the parcels together, and
 * neither names the owner unless it is a government or nonprofit.
 */
function mainName(
  held: OwnerParcel[],
  parentsOf: Map<string, { name: string; name_key: string; entity_type: string | null }[]>,
  ownersOf: Map<string, string[]>,
): { name: string; kind: string } {
  const names = new Map<string, { key: string; name: string; kind: string; units: number; parcels: number; onParcels: boolean }>();
  const count = (key: string, name: string, kind: string, units: number, onParcels: boolean) => {
    const found = names.get(key);
    if (!found) names.set(key, { key, name, kind, units, parcels: 1, onParcels });
    else {
      if (onParcels && !found.onParcels) Object.assign(found, { name, kind, onParcels });
      found.units += units;
      found.parcels++;
    }
  };
  for (const p of held) {
    count(p.name_key, shown(p.owner_name), p.kind, p.living_units, true);
    for (const parent of (p.entity_number && parentsOf.get(p.entity_number)) || []) {
      if (parent.name_key === p.name_key) continue;
      const kind = new RegExp(GOVERNMENT).test(parent.name.toUpperCase()) ? 'government' : parent.entity_type === 'Nonprofit Corporation' || new RegExp(NONPROFIT).test(parent.name.toUpperCase()) ? 'nonprofit' : 'company';
      count(parent.name_key, parent.name, kind, p.living_units, false);
    }
  }
  const isPublic = (n: { kind: string }) => n.kind === 'government' || n.kind === 'nonprofit';
  const covering = (a: { units: number; parcels: number }, b: { units: number; parcels: number }) => b.units - a.units || b.parcels - a.parcels;
  const ranked = [...names.values()].sort((a, b) => covering(a, b) || Number(isPublic(b)) - Number(isPublic(a)) || Number(b.onParcels) - Number(a.onParcels) || (a.name < b.name ? -1 : 1));
  const first = ranked[0]!;
  const areApart = (a: { key: string }, b: { key: string }) => !isUnder(a.key, b.key, ownersOf) && !isUnder(b.key, a.key, ownersOf);
  const covers = (n: { units: number }) => n.units * 2 >= first.units;
  const publicOwner = ranked.find((n) => isPublic(n) && covers(n));
  if (!first.onParcels && publicOwner) return publicOwner;
  const partner = ranked.find((n) => n !== first && !n.onParcels && areApart(n, first));
  const isShared = !first.onParcels && partner !== undefined && covers(partner);
  return isShared ? ranked.find((n) => n.onParcels)! : first;
}
