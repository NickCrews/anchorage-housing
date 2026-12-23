/**
 * The entity views: who the people and organizations behind owners, hosts,
 * registrants and licensees are.
 *
 * A **mention** is one appearance of an entity in a source: a parcel's owner of
 * record, a registration's registrant, an Airbnb host account, a license's
 * licensee. Its **evidence key** is its normalized name and address
 * (`name_key`, `address_key`). Decisions in `curated_entity_decisions` are
 * made about evidence keys, not about mentions, so a new mention with a key
 * already decided (the same company at the same address, on a parcel bought
 * yesterday) is linked without anyone deciding again.
 *
 * Linking is never automatic. `entity_link_proposals` proposes; a person or
 * agent decides, by appending to `entities/decisions.csv`.
 *
 * Changing `nameKeySql` or `addressKeySql` changes keys that decisions were
 * made about. Re-key the decisions file in the same change: each decision
 * keeps an example name and address for that.
 */

import { MUNICIPALITY_ZIPS } from '@anchorage-housing/utils/municipalityZips';
import { sqlList } from '@anchorage-housing/utils/sql';

/** The entity a decision links a key to when the key names no entity: 'Airbnb', 'None'. */
export const NOT_AN_ENTITY_ID = 'E000000';

/** One person or one organization each: a couple is two `person` entities. */
export const ENTITY_KINDS = ['person', 'company', 'trust', 'government', 'nonprofit', 'none'] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export const ENTITY_RELATIONS = ['member_of', 'trustee_of', 'manages_for', 'agent_for'] as const;
export type EntityRelation = (typeof ENTITY_RELATIONS)[number];

/**
 * A decision's verdict about an evidence key and an entity. 'is': the key
 * names that entity alone. 'includes': it names that entity among others, as
 * 'SMITH JOHN & JANE' names two people. 'is_not': it does not name it.
 */
export const VERDICTS = ['is', 'includes', 'is_not'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** Nest `regexp_replace` calls over `expr`, one per [pattern, replacement], each global. */
function replaceAll(expr: string, pairs: readonly (readonly [string, string])[]): string {
  return pairs.reduce((inner, [pattern, replacement]) => `regexp_replace(${inner}, '${pattern}', '${replacement}', 'g')`, expr);
}

/**
 * A mailing city and state as one place: 'Eagle River, AK' for 'EAGLE RIVER'
 * and ' eagle  river ' alike. Sources differ in capitals and spaces. Military
 * post offices and bases keep their capitals: 'APO, AP'.
 */
export function placeSql(city: string, state: string): string {
  const words = `list_filter(string_split_regex(lower(${city}), '\\s+'), lambda w: w <> '')`;
  const word = `CASE
        WHEN w IN ('apo', 'fpo', 'dpo', 'jber') THEN upper(w)
        WHEN regexp_matches(w, '^mc[a-z]{3}') THEN 'Mc' || upper(w[3]) || w[4:]
        ELSE upper(w[1]) || w[2:]
    END`;
  return `concat_ws(', ', nullif(array_to_string(list_transform(${words}, lambda w: ${word}), ' '), ''), upper(trim(${state})))`;
}

/**
 * A name's key: upper case, without apostrophes ('LET'S' is 'LETS'), shares ('50%'), care-of agents (after
 * '%'), private mailbox numbers, '(TOD)', punctuation, 'THE', 'AND' and '&',
 * with company suffixes spelled one way, and its words sorted and
 * deduplicated, so 'SMITH JOHN & JANE', 'Jane and John Smith' and 'SMITH
 * JANE & JOHN' share one key. NULL for a name with no words.
 */
export function nameKeySql(expr: string): string {
  const cleaned = replaceAll(`upper(${expr})`, [
    ["[''’]", ''],
    [String.raw`\d+(\.\d+)?\s*%\s*(EACH\b|EA\b)?`, ' '],
    ['%.*$', ''],
    [String.raw`\bPMB\s*#?\s*\S+`, ' '],
    [String.raw`\(TOD\)`, ' '],
    ['[^A-Z0-9& ]', ' '],
    [String.raw`\bL L C\b|\bLIMITED LIABILITY (COMPANY|CO)\b|\bLTD LIABILITY (COMPANY|CO)\b`, 'LLC'],
    [String.raw`\bINCORPORATED\b`, 'INC'],
    [String.raw`\bCORPORATION\b`, 'CORP'],
    [String.raw`\bCOMPANY\b`, 'CO'],
    [String.raw`\b(THE|AND)\b|&`, ' '],
    [String.raw`\s+`, ' '],
  ]);
  return `nullif(array_to_string(list_sort(list_distinct(string_split(trim(${cleaned}), ' '))), ' '), '')`;
}

/**
 * An address's key: the street line, upper case, without punctuation and
 * unit words, with street types and directions abbreviated, then the 5-digit
 * zip, then 'PMB <n>' when the owner name carries one. '' when there is no
 * street line, so a decision with an empty address_key ("any address")
 * covers mentions with none.
 */
export function addressKeySql(line: string, zip: string, pmb = 'NULL'): string {
  const street = replaceAll(`upper(${line})`, [
    ['[.,#]', ' '],
    [String.raw`\bP\s*O\s*BOX\b|\bPOST OFFICE BOX\b`, 'PO BOX'],
    [String.raw`\bAVENUE\b`, 'AVE'],
    [String.raw`\bSTREET\b`, 'ST'],
    [String.raw`\bDRIVE\b`, 'DR'],
    [String.raw`\bROAD\b`, 'RD'],
    [String.raw`\bCIRCLE\b`, 'CIR'],
    [String.raw`\bBOULEVARD\b`, 'BLVD'],
    [String.raw`\bLANE\b`, 'LN'],
    [String.raw`\bCOURT\b`, 'CT'],
    [String.raw`\bPLACE\b`, 'PL'],
    [String.raw`\bHIGHWAY\b`, 'HWY'],
    [String.raw`\bPARKWAY\b`, 'PKWY'],
    [String.raw`\bTERRACE\b`, 'TER'],
    [String.raw`\bNORTHEAST\b`, 'NE'],
    [String.raw`\bNORTHWEST\b`, 'NW'],
    [String.raw`\bSOUTHEAST\b`, 'SE'],
    [String.raw`\bSOUTHWEST\b`, 'SW'],
    [String.raw`\bNORTH\b`, 'N'],
    [String.raw`\bSOUTH\b`, 'S'],
    [String.raw`\bEAST\b`, 'E'],
    [String.raw`\bWEST\b`, 'W'],
    [String.raw`\b(SUITE|STE|UNIT|APT|APARTMENT|NO)\b`, ' '],
    [String.raw`\s+`, ' '],
  ]);
  const zip5 = `coalesce(left(regexp_replace(${zip}, '[^0-9]', '', 'g'), 5), '')`;
  return (
    `CASE WHEN nullif(trim(${line}), '') IS NULL THEN '' ` +
    `ELSE trim(trim(${street}) || ' ' || ${zip5} || coalesce(' PMB ' || ${pmb}, '')) END`
  );
}

/** The private mailbox number an owner name carries ('JONES DONALD G  PMB 715'), or NULL. */
const PMB_SQL = String.raw`nullif(regexp_extract(upper(owner_name), '\bPMB\s*#?\s*(\S+)', 1), '')`;

/**
 * A name key's distinctive words, as a space-separated string: without
 * company and trust words, place names and single letters. Two names that
 * share one are worth a reviewer's look; names that share only 'LLC' are not.
 */
export function significantWordsSql(nameKey: string): string {
  return `trim(${replaceAll(nameKey, [
    [
      String.raw`\b(LLC|INC|CORP|CO|LP|LLP|LTD|TRUST|TRUSTEE|TRUSTEES|REVOCABLE|IRREVOCABLE|LIVING|FAMILY|ESTATE|PROPERTIES|PROPERTY|RENTALS|RENTAL|HOLDINGS|INVESTMENTS|GROUP|MANAGEMENT|ALASKA|AK|ANCHORAGE|GIRDWOOD|JR|SR|II|III|[A-Z0-9])\b`,
      ' ',
    ],
    [String.raw`\s+`, ' '],
  ])})`;
}

/** Whether two significant-words strings share a word. */
function sharesWordSql(a: string, b: string): string {
  return `(${a} <> '' AND ${b} <> '' AND len(list_intersect(string_split(${a}, ' '), string_split(${b}, ' '))) > 0)`;
}

/** Address keys at which more than this many distinct surnames get mail are proposed as mail drops. */
export const MAIL_DROP_MIN_SURNAMES = 8;

/**
 * One branch of `entity_mentions`: a source's records under one role. `name`
 * and the address parts are SQL over `from`'s alias `x`.
 */
interface MentionSource {
  source: string;
  role: string;
  from: string;
  where: string;
  recordKey: string;
  name: string;
  /** For display: the address as the source gives it. */
  address: string;
  city: string;
  state: string;
  /** The street line, zip and private mailbox number the address key is made from. */
  line: string;
  zip: string;
  pmb: string;
  strActive: string;
  communityCouncil: string;
  parcelId: string;
}

const ZIP_AT_END = String.raw`regexp_extract({}, '(\d{5})(-\d{4})?\s*$', 1)`;

const MENTION_SOURCES: readonly MentionSource[] = [
  {
    source: 'property_parcels',
    role: 'owner',
    from: 'property_parcels x LEFT JOIN str_parcels s USING (parcel_id)',
    where: "x.owner_name IS NOT NULL AND upper(x.owner_name) <> 'PROPERTY OWNER OF RECORD'",
    recordKey: 'x.parcel_id',
    name: 'x.owner_name',
    address: "concat_ws(', ', x.owner_address, x.owner_city, concat_ws(' ', x.owner_state, x.owner_zip))",
    city: 'x.owner_city',
    state: 'x.owner_state',
    line: 'x.owner_address',
    zip: 'x.owner_zip',
    pmb: PMB_SQL.replaceAll('owner_name', 'x.owner_name'),
    strActive: 's.parcel_id IS NOT NULL',
    communityCouncil: 's.community_council',
    parcelId: 'x.parcel_id',
  },
  {
    source: 'registrations',
    role: 'registrant',
    from: 'registrations x',
    where: 'x.business_name IS NOT NULL',
    recordKey: 'x.registration_id',
    name: 'x.business_name',
    // The rental's address, not the registrant's, so it is shown but not
    // part of the key: two registrants of units in one building share
    // nothing but the building.
    address: 'x.registered_address',
    city: 'NULL',
    state: 'NULL',
    line: 'NULL',
    zip: 'NULL',
    pmb: 'NULL',
    strActive: 'coalesce(x.is_active, false)',
    communityCouncil: 'x.community_council',
    parcelId: 'x.parcel_id',
  },
  {
    source: 'licenses',
    role: 'licensee',
    from: 'licenses x',
    where: "x.business_name IS NOT NULL AND x.license_type IS DISTINCT FROM 'Short-Term Rentals'",
    recordKey: 'x.cityview_license_id::VARCHAR',
    name: 'x.business_name',
    address: 'x.address',
    city: 'NULL',
    state: 'NULL',
    line: "split_part(x.address, ',', 1)",
    zip: ZIP_AT_END.replace('{}', 'x.address'),
    pmb: 'NULL',
    strActive: 'false',
    communityCouncil: 'x.community_council',
    parcelId: 'x.parcel_id',
  },
  {
    source: 'state_business_licenses',
    role: 'licensee',
    from: 'state_business_licenses x',
    where: 'x.owners IS NOT NULL',
    recordKey: 'x.license_number',
    name: 'x.owners',
    address: "concat_ws(', ', x.mailing_line1, x.mailing_city, concat_ws(' ', x.mailing_state, x.mailing_zip))",
    city: 'x.mailing_city',
    state: 'x.mailing_state',
    line: 'x.mailing_line1',
    zip: 'x.mailing_zip',
    pmb: 'NULL',
    strActive: 'false',
    communityCouncil: 'NULL',
    parcelId: 'NULL',
  },
  {
    // The name the business trades under; entity_mentions drops it where its
    // key is the licensee's.
    source: 'state_business_licenses',
    role: 'trade_name',
    from: 'state_business_licenses x',
    where: 'x.business_name IS NOT NULL',
    recordKey: 'x.license_number',
    name: 'x.business_name',
    address: "concat_ws(', ', x.mailing_line1, x.mailing_city, concat_ws(' ', x.mailing_state, x.mailing_zip))",
    city: 'x.mailing_city',
    state: 'x.mailing_state',
    line: 'x.mailing_line1',
    zip: 'x.mailing_zip',
    pmb: 'NULL',
    strActive: 'false',
    communityCouncil: 'NULL',
    parcelId: 'NULL',
  },
];

const STR_PARCELS_CTE = `str_parcels AS (
    SELECT parcel_id, min(community_council) AS community_council
    FROM registrations_active WHERE parcel_id IS NOT NULL GROUP BY parcel_id
)`;

/**
 * A source's mentions, with keys from the caches where they hold the value
 * and computed here where they do not. CASE runs the computation only for
 * the rows that need it.
 */
function mentionBranchSql(m: MentionSource): string {
  return `SELECT
        '${m.source}' AS source, ${m.recordKey} AS record_key, '${m.role}' AS role,
        ${m.name} AS name, ${m.address} AS address, ${m.city} AS city, ${m.state} AS state,
        CASE WHEN nk.name IS NULL THEN ${nameKeySql(m.name)} ELSE nk.name_key END AS name_key,
        CASE WHEN ak.line IS NULL THEN ${addressKeySql(m.line, m.zip, m.pmb)} ELSE ak.address_key END AS address_key,
        ${m.strActive} AS str_active, ${m.communityCouncil} AS community_council, ${m.parcelId} AS parcel_id
    FROM ${m.from}
    LEFT JOIN derived_name_keys nk ON nk.name = ${m.name}
    LEFT JOIN derived_address_keys ak
        ON ak.line = coalesce(${m.line}, '') AND ak.zip = coalesce(${m.zip}, '') AND ak.pmb = coalesce(${m.pmb}, '')
    WHERE ${m.where}`;
}

/**
 * Fill the key caches with every name and address the sources hold that
 * they lack. Run by `connect`, and before publishing, so the published file
 * needs no regexes to read `entity_mentions`.
 */
export function refreshEntityKeysSql(): string {
  const names = MENTION_SOURCES.map((m) => `SELECT ${m.name} AS name FROM ${m.from} WHERE ${m.where}`).join('\n    UNION\n    ');
  const addresses = MENTION_SOURCES.map(
    (m) =>
      `SELECT coalesce(${m.line}, '') AS line, coalesce(${m.zip}, '') AS zip, coalesce(${m.pmb}, '') AS pmb FROM ${m.from} WHERE ${m.where}`,
  ).join('\n    UNION\n    ');
  return `
INSERT INTO derived_name_keys
WITH ${STR_PARCELS_CTE}, names AS (
    ${names}
)
SELECT name, ${nameKeySql('name')} FROM names
WHERE name NOT IN (SELECT name FROM derived_name_keys);

INSERT INTO derived_address_keys
WITH ${STR_PARCELS_CTE}, addresses AS (
    ${addresses}
)
SELECT line, zip, pmb, ${addressKeySql("nullif(line, '')", "nullif(zip, '')", "nullif(pmb, '')")} FROM addresses a
WHERE NOT EXISTS (
    SELECT 1 FROM derived_address_keys k WHERE k.line = a.line AND k.zip = a.zip AND k.pmb = a.pmb
);
`;
}

/** A voter name part's words, for matching against an entity's name: upper case, without apostrophes, split at anything else. */
function nameWordsSql(expr: string): string {
  return `string_split(trim(regexp_replace(regexp_replace(upper(coalesce(${expr}, '')), '[''’]', '', 'g'), '[^A-Z0-9]+', ' ', 'g')), ' ')`;
}

/** A voter's evidence key, over `state_voters` columns. */
const VOTER_NAME_KEY_SQL = nameKeySql("concat_ws(' ', first_name, middle_name, last_name, suffix_name)");

/** A voter's residence street line, with the list's 'LP' and 'WY' spelled as owners and parcels spell them. */
const VOTER_RESIDENCE_SQL = replaceAll('upper(residence_address)', [
  [String.raw`\bLP\b`, 'LOOP'],
  [String.raw`\bWY\b`, 'WAY'],
]);

/** The residence, or the mailing address where the residence is confidential ('PRIVATE'). */
const VOTER_ADDRESS_KEY_SQL = `CASE WHEN upper(residence_address) = 'PRIVATE' OR nullif(trim(residence_address), '') IS NULL
    THEN ${addressKeySql('mailing_address1', 'mailing_zip')}
    ELSE ${addressKeySql(VOTER_RESIDENCE_SQL, 'residence_zip')} END`;

/**
 * Voters whose surname's first word is one of the words in `words` (a query
 * with a column \`word\`), with their evidence keys. Computing keys for every
 * voter takes a second or two; this computes them for the voters a set of
 * decisions could name.
 */
export function votersKeyedSql(words: string): string {
  return `SELECT
        v.*,
        ${VOTER_NAME_KEY_SQL} AS name_key,
        ${VOTER_ADDRESS_KEY_SQL} AS address_key
    FROM state_voters v
    WHERE ${nameWordsSql('v.last_name')}[1] IN (${words})`;
}

const MENTION_VIEWS_SQL = `
-- One row per mention: an entity's appearance in a source, under a role. The
-- record_key identifies the record within its source.
CREATE OR REPLACE VIEW entity_mentions AS
WITH ${STR_PARCELS_CTE},
host_councils AS (
    SELECT host_id, min(registration_community_council) AS community_council
    FROM listings_active_with_registration WHERE host_id IS NOT NULL GROUP BY host_id
),
raw AS (
    ${MENTION_SOURCES.map(mentionBranchSql).join('\n    UNION ALL\n    ')}
    UNION ALL
    -- A host account is its own evidence: Airbnb shows only a first name.
    SELECT
        'hosts', h.host_id::VARCHAR, 'host',
        h.name, NULL, NULL, NULL,
        'AIRBNB HOST ' || h.host_id::VARCHAR, '',
        h.is_active AND c.host_id IS NOT NULL, c.community_council, NULL
    FROM hosts h
    LEFT JOIN host_councils c USING (host_id)
    WHERE h.valid_to IS NULL
)
SELECT * FROM raw
WHERE name_key IS NOT NULL
-- A trade name that is the licensee's own name adds nothing.
QUALIFY NOT (role = 'trade_name' AND bool_or(role = 'licensee') OVER (PARTITION BY source, record_key, name_key));

-- The decisions that hold: the latest for each (name_key, address_key,
-- entity_id).
CREATE OR REPLACE VIEW entity_decisions AS
SELECT *
FROM curated_entity_decisions
QUALIFY row_number() OVER (PARTITION BY name_key, address_key, entity_id ORDER BY seq DESC) = 1;

-- Every mention with the entities its key is linked to. status: 'linked' to
-- entity_ids, one entity or the several a name lists; 'conflict' when the
-- decisions disagree, with the entities they name in conflict_entity_ids;
-- 'not_an_entity' when linked to ${NOT_AN_ENTITY_ID}; 'unlinked' when no
-- decision covers its key.
--
-- A decision about a name at one address is more specific than one about the
-- name at any address (address_key ''), and the most specific level with a
-- decision for an entity decides for that entity; an 'is_not' there cancels
-- an 'is' or 'includes' at the other. Among the entities linked, only those at
-- the most specific level count. The key is linked when they are one 'is', or
-- any number of 'includes' (a name listing several entities); anything else
-- is a conflict.
CREATE OR REPLACE VIEW entity_mentions_resolved AS
WITH m AS (
    SELECT * FROM entity_mentions
),
keys AS (
    SELECT DISTINCT name_key, address_key FROM m
),
candidates AS (
    SELECT
        k.name_key, k.address_key, d.entity_id, d.verdict, d.seq,
        CASE WHEN d.address_key = k.address_key THEN 2 ELSE 1 END AS specificity
    FROM keys k
    JOIN entity_decisions d
        ON d.name_key = k.name_key AND (d.address_key = k.address_key OR d.address_key = '')
),
per_entity AS (
    SELECT * FROM candidates
    QUALIFY row_number() OVER (
        PARTITION BY name_key, address_key, entity_id ORDER BY specificity DESC, seq DESC
    ) = 1
),
linked AS (
    SELECT * FROM per_entity WHERE verdict IN ('is', 'includes')
    QUALIFY specificity = max(specificity) OVER (PARTITION BY name_key, address_key)
),
links AS (
    SELECT
        name_key,
        address_key,
        list(entity_id ORDER BY entity_id) AS entity_ids,
        CASE
            WHEN count(*) FILTER (verdict = 'is') = 1 AND count(*) = 1 THEN
                CASE WHEN min(entity_id) = '${NOT_AN_ENTITY_ID}' THEN 'not_an_entity' ELSE 'linked' END
            WHEN count(*) FILTER (verdict = 'is') = 0 THEN 'linked'
            ELSE 'conflict'
        END AS status,
        CASE max(specificity) WHEN 2 THEN 'name_and_address' ELSE 'name' END AS linked_by
    FROM linked
    GROUP BY name_key, address_key
)
SELECT
    m.*,
    CASE WHEN l.status = 'linked' THEN l.entity_ids END AS entity_ids,
    CASE WHEN l.status = 'conflict' THEN l.entity_ids END AS conflict_entity_ids,
    l.linked_by,
    coalesce(l.status, 'unlinked') AS status
FROM m
LEFT JOIN links l USING (name_key, address_key);

-- One row per linked mention and entity: a mention of 'SMITH JOHN & JANE'
-- linked to both is two rows. entities_named is how many entities the
-- mention names.
CREATE OR REPLACE VIEW entity_mention_links AS
SELECT
    m.* EXCLUDE (entity_ids, conflict_entity_ids, status),
    unnest(m.entity_ids) AS entity_id,
    len(m.entity_ids)::INTEGER AS entities_named
FROM entity_mentions_resolved m
WHERE m.status = 'linked';

-- Decisions that match no mention and no voter: a typo, a key from before a
-- change to the normalization, or a record that left its source.
CREATE OR REPLACE VIEW entity_decisions_unmatched AS
WITH unmatched AS (
    SELECT d.*
    FROM entity_decisions d
    WHERE NOT EXISTS (
        SELECT 1 FROM entity_mentions m
        WHERE m.name_key = d.name_key AND (d.address_key = '' OR m.address_key = d.address_key)
    )
),
voters AS (
    ${votersKeyedSql("SELECT DISTINCT unnest(string_split(name_key, ' ')) FROM unmatched")}
)
SELECT u.*
FROM unmatched u
WHERE NOT EXISTS (
    SELECT 1 FROM voters v WHERE v.name_key = u.name_key AND v.address_key = u.address_key
);

-- The relations that hold: the latest for each (entity, relation, other entity), if 'is'.
CREATE OR REPLACE VIEW entity_relations AS
SELECT entity_id, relation, other_entity_id, decided_on, decided_by, note
FROM curated_entity_relations
QUALIFY row_number() OVER (PARTITION BY entity_id, relation, other_entity_id ORDER BY seq DESC) = 1
    AND verdict = 'is';

-- Entities joined by member_of or trustee_of, transitively: a person, their
-- LLC and their trust form one group. group_id is the smallest entity_id in
-- it. An entity with no such relation is a group of one. manages_for and
-- agent_for do not join groups: a manager's clients are not one owner.
CREATE OR REPLACE VIEW entity_groups AS
WITH RECURSIVE edges AS (
    SELECT entity_id AS a, other_entity_id AS b FROM entity_relations WHERE relation IN ('member_of', 'trustee_of')
    UNION
    SELECT other_entity_id, entity_id FROM entity_relations WHERE relation IN ('member_of', 'trustee_of')
),
reach(entity_id, reached) AS (
    SELECT entity_id, entity_id FROM curated_entities
    UNION
    SELECT r.entity_id, e.b FROM reach r JOIN edges e ON e.a = r.reached
)
SELECT entity_id, min(reached) AS group_id
FROM reach
GROUP BY entity_id;
`;

/**
 * CTEs `listing_links`: one row per active listing, role ('host' or 'owner')
 * and linked entity, from the CTE named `links` of entity_mention_links rows.
 * Built from that CTE, not from listings_active_with_entities, so a view reads
 * entity_mention_links once: each read of a view binds all the views under it.
 */
function listingLinksCtes(links: string): string {
  return `active_listings AS (
    SELECT listing_id, host_id, registration_parcel_id FROM listings_active_with_registration
),
listing_links AS (
    SELECT l.listing_id, 'host' AS role, h.entity_id
    FROM active_listings l JOIN ${links} h ON h.source = 'hosts' AND h.record_key = l.host_id::VARCHAR
    UNION ALL
    SELECT l.listing_id, 'owner', o.entity_id
    FROM active_listings l JOIN ${links} o ON o.source = 'property_parcels' AND o.record_key = l.registration_parcel_id
)`;
}

const ENTITY_SUMMARY_SQL = `
-- Each active listing with the entities behind it: its host's, and through
-- the registration it shows, its registrant's and its parcel's owners'. Each
-- is a list, empty where the mention is not linked: a parcel owned by a
-- couple has two owner entities.
CREATE OR REPLACE VIEW listings_active_with_entities AS
WITH ids AS (
    SELECT source, record_key, entity_ids FROM entity_mentions_resolved
    WHERE source IN ('hosts', 'registrations', 'property_parcels') AND status = 'linked'
)
SELECT
    l.listing_id,
    l.name,
    l.listing_type,
    l.host_id,
    l.registration_id,
    l.registration_parcel_id AS parcel_id,
    l.registration_community_council AS community_council,
    coalesce(h.entity_ids, []) AS host_entity_ids,
    coalesce(r.entity_ids, []) AS registrant_entity_ids,
    coalesce(o.entity_ids, []) AS owner_entity_ids
FROM listings_active_with_registration l
LEFT JOIN ids h ON h.source = 'hosts' AND h.record_key = l.host_id::VARCHAR
LEFT JOIN ids r ON r.source = 'registrations' AND r.record_key = l.registration_id
LEFT JOIN ids o ON o.source = 'property_parcels' AND o.record_key = l.registration_parcel_id;

-- One row per entity, with what the sources say it holds, and its group
-- (entity_groups). Counts, not labels:
-- owner_entities_hosted_for is how many other owner entities' listings the
-- entity hosts, and where a host becomes a manager is drawn downstream.
CREATE OR REPLACE VIEW entities AS
WITH m AS (
    SELECT * FROM entity_mention_links
),
mentions AS (
    SELECT
        entity_id,
        count(*)::INTEGER AS mentions,
        list(DISTINCT role ORDER BY role) AS roles,
        count(DISTINCT name_key)::INTEGER AS name_keys,
        count(DISTINCT address_key) FILTER (WHERE address_key <> '')::INTEGER AS address_keys,
        list(DISTINCT name ORDER BY name)[1:5] AS example_names,
        list(DISTINCT ${placeSql('city', 'state')} ORDER BY ${placeSql('city', 'state')})
            FILTER (WHERE state IS NOT NULL) AS mailing_places,
        bool_or(state IS NOT NULL AND upper(state) <> 'AK') AS mail_outside_alaska,
        count(*) FILTER (WHERE source = 'state_business_licenses' AND role = 'licensee')::INTEGER AS state_business_licenses
    FROM m GROUP BY entity_id
),
owned AS (
    SELECT
        m.entity_id,
        count(*)::INTEGER AS parcels,
        sum(coalesce(p.total_living_units, 0))::INTEGER AS living_units,
        count(*) FILTER (WHERE m.str_active)::INTEGER AS str_parcels,
        list(p.parcel_address ORDER BY p.parcel_address)
            FILTER (WHERE p.exemption_types_all ILIKE '%PRIMARY RES%') AS homeowner_exemption_addresses
    FROM m JOIN property_parcels p ON p.parcel_id = m.record_key
    WHERE m.source = 'property_parcels'
    GROUP BY m.entity_id
),
${listingLinksCtes('m')},
hosted AS (
    SELECT
        h.entity_id,
        count(DISTINCT h.listing_id)::INTEGER AS listings_hosted,
        count(DISTINCT o.entity_id) FILTER (WHERE o.entity_id <> h.entity_id)::INTEGER
            AS owner_entities_hosted_for
    FROM listing_links h
    LEFT JOIN listing_links o ON o.listing_id = h.listing_id AND o.role = 'owner'
    WHERE h.role = 'host'
    GROUP BY h.entity_id
),
listed AS (
    SELECT entity_id, count(DISTINCT listing_id)::INTEGER AS listings_of_owned_parcels
    FROM listing_links WHERE role = 'owner'
    GROUP BY entity_id
),
registered AS (
    SELECT entity_id, count(*)::INTEGER AS registrations_active
    FROM m WHERE source = 'registrations' AND str_active GROUP BY entity_id
)
SELECT
    c.entity_id,
    g.group_id,
    c.kind,
    c.name,
    c.note,
    coalesce(mentions.mentions, 0) AS mentions,
    mentions.roles,
    coalesce(mentions.name_keys, 0) AS name_keys,
    coalesce(mentions.address_keys, 0) AS address_keys,
    mentions.example_names,
    mentions.mailing_places,
    coalesce(mentions.mail_outside_alaska, false) AS mail_outside_alaska,
    coalesce(owned.parcels, 0) AS parcels,
    coalesce(owned.living_units, 0) AS living_units,
    coalesce(owned.str_parcels, 0) AS str_parcels,
    owned.homeowner_exemption_addresses,
    coalesce(listed.listings_of_owned_parcels, 0) AS listings_of_owned_parcels,
    coalesce(hosted.listings_hosted, 0) AS listings_hosted,
    coalesce(hosted.owner_entities_hosted_for, 0) AS owner_entities_hosted_for,
    coalesce(registered.registrations_active, 0) AS registrations_active,
    coalesce(mentions.state_business_licenses, 0) AS state_business_licenses
FROM curated_entities c
LEFT JOIN entity_groups g USING (entity_id)
LEFT JOIN mentions USING (entity_id)
LEFT JOIN owned USING (entity_id)
LEFT JOIN hosted USING (entity_id)
LEFT JOIN listed USING (entity_id)
LEFT JOIN registered USING (entity_id)
WHERE c.entity_id <> '${NOT_AN_ENTITY_ID}';

-- One row per entity group (entity_groups): what its entities hold together,
-- each parcel and listing counted once however many of them it names. The
-- answer to "how much does this owner hold" when the owner holds through
-- companies and trusts.
CREATE OR REPLACE VIEW entity_group_holdings AS
WITH m AS (
    SELECT * FROM entity_mention_links
),
groups AS (
    SELECT * FROM entity_groups
),
members AS (
    SELECT g.group_id, c.entity_id, c.name, c.kind
    FROM curated_entities c JOIN groups g USING (entity_id)
    WHERE c.entity_id <> '${NOT_AN_ENTITY_ID}'
),
mail AS (
    SELECT
        g.group_id,
        list(DISTINCT ${placeSql('m.city', 'm.state')} ORDER BY ${placeSql('m.city', 'm.state')})
            FILTER (WHERE m.state IS NOT NULL) AS mailing_places,
        bool_or(m.state IS NOT NULL AND upper(m.state) <> 'AK') AS mail_outside_alaska
    FROM m JOIN groups g USING (entity_id)
    GROUP BY g.group_id
),
owned AS (
    SELECT g.group_id, m.record_key AS parcel_id, m.str_active
    FROM m JOIN groups g USING (entity_id)
    WHERE m.source = 'property_parcels'
    GROUP BY ALL
),
parcels AS (
    SELECT
        o.group_id,
        count(*)::INTEGER AS parcels,
        sum(coalesce(p.total_living_units, 0))::INTEGER AS living_units,
        count(*) FILTER (WHERE o.str_active)::INTEGER AS str_parcels,
        list(p.parcel_address ORDER BY p.parcel_address)
            FILTER (WHERE p.exemption_types_all ILIKE '%PRIMARY RES%') AS homeowner_exemption_addresses
    FROM owned o JOIN property_parcels p USING (parcel_id)
    GROUP BY o.group_id
),
${listingLinksCtes('m')},
listings AS (
    SELECT
        g.group_id,
        count(DISTINCT x.listing_id) FILTER (WHERE x.role = 'owner')::INTEGER AS listings_of_owned_parcels,
        count(DISTINCT x.listing_id) FILTER (WHERE x.role = 'host')::INTEGER AS listings_hosted
    FROM listing_links x JOIN groups g USING (entity_id)
    GROUP BY g.group_id
),
member_lists AS (
    SELECT
        group_id,
        count(*)::INTEGER AS entities,
        list(name ORDER BY entity_id) AS entity_names,
        list(DISTINCT kind ORDER BY kind) AS kinds
    FROM members
    GROUP BY group_id
)
SELECT
    e.group_id,
    e.entities,
    e.entity_names,
    e.kinds,
    coalesce(p.parcels, 0) AS parcels,
    coalesce(p.living_units, 0) AS living_units,
    coalesce(p.str_parcels, 0) AS str_parcels,
    coalesce(x.listings_of_owned_parcels, 0) AS listings_of_owned_parcels,
    coalesce(x.listings_hosted, 0) AS listings_hosted,
    p.homeowner_exemption_addresses,
    a.mailing_places,
    coalesce(a.mail_outside_alaska, false) AS mail_outside_alaska
FROM member_lists e
LEFT JOIN parcels p USING (group_id)
LEFT JOIN listings x USING (group_id)
LEFT JOIN mail a USING (group_id);
`;

/** The query of entity_unlinked_keys, over `resolved`: entity_mentions_resolved or a CTE of it. */
function unlinkedKeysSql(resolved: string): string {
  return `SELECT
    name_key,
    address_key,
    min(name) AS example_name,
    min(address) AS example_address,
    list(DISTINCT source ORDER BY source) AS sources,
    list(DISTINCT role ORDER BY role) AS roles,
    count(*)::INTEGER AS mentions,
    count(*) FILTER (WHERE str_active)::INTEGER AS str_mentions,
    list(DISTINCT community_council ORDER BY community_council)
        FILTER (WHERE community_council IS NOT NULL AND str_active) AS str_community_councils,
    ${significantWordsSql('name_key')} AS significant_words,
    count(*) FILTER (WHERE str_active) * 1000 + count(*) AS priority
FROM ${resolved}
WHERE status = 'unlinked'
GROUP BY name_key, address_key`;
}

const PROPOSAL_VIEWS_SQL = `
-- Address keys that look shared by unrelated entities, not yet decided: at
-- least ${MAIL_DROP_MIN_SURNAMES} distinct first words among the owner names
-- there that name no company, trust or government. A proposal: a mailbox
-- store, an apartment building's office or a property manager.
CREATE OR REPLACE VIEW entity_mail_drop_proposals AS
SELECT
    address_key,
    count(DISTINCT split_part(name_key, ' ', 1))::INTEGER AS surnames,
    count(*)::INTEGER AS mentions,
    list(DISTINCT name ORDER BY name)[1:8] AS example_names
FROM entity_mentions
WHERE role = 'owner' AND address_key <> ''
    AND NOT regexp_matches(name_key, '\\b(LLC|INC|CORP|CO|LP|LTD|TRUST|ASSOCIATION|ASSN|MUNICIPALITY|STATE|UNITED STATES)\\b')
    AND address_key NOT IN (SELECT address_key FROM curated_mail_drops)
GROUP BY address_key
HAVING count(DISTINCT split_part(name_key, ' ', 1)) >= ${MAIL_DROP_MIN_SURNAMES};

-- Unlinked evidence keys, one row each, with what they are tied to. priority
-- orders the review: keys behind active short-term rentals first.
CREATE OR REPLACE VIEW entity_unlinked_keys AS
${unlinkedKeysSql('entity_mentions_resolved')};

-- For each unlinked evidence key, the entities it might belong to, and why:
--
-- same_name        a linked key with the same name at another address
-- same_address     a linked key at the same address (not a mail drop) with
--                  another name; shares_word says whether the names share a
--                  distinctive word
-- owner_of_hosted  for a host account: an entity that owns the parcel of one
--                  of the host's active listings; shares_word says whether
--                  the host's name is a word of the owner's
-- new              no linked candidate: make a new entity. related_keys lists
--                  other unlinked keys with the same name or address, which
--                  the new entity may cover too.
--
-- A candidate a decision has rejected ('is_not') for the key is left out.
CREATE OR REPLACE VIEW entity_link_proposals AS
WITH r AS (
    SELECT * FROM entity_mentions_resolved
),
u AS (
    ${unlinkedKeysSql('r')}
),
mention_links AS (
    SELECT source, record_key, name_key, address_key, unnest(entity_ids) AS entity_id
    FROM r WHERE status = 'linked'
),
linked AS (
    SELECT DISTINCT name_key, address_key, entity_id, ${significantWordsSql('name_key')} AS significant_words
    FROM mention_links
),
drops AS (SELECT address_key FROM curated_mail_drops),
same_name AS (
    SELECT u.name_key, u.address_key, l.entity_id, 'same_name' AS rule, true AS shares_word
    FROM u JOIN linked l ON l.name_key = u.name_key AND l.address_key <> u.address_key
),
same_address AS (
    SELECT u.name_key, u.address_key, l.entity_id, 'same_address' AS rule,
        ${sharesWordSql('u.significant_words', 'l.significant_words')} AS shares_word
    FROM u JOIN linked l ON l.address_key = u.address_key AND l.name_key <> u.name_key
    WHERE u.address_key <> '' AND u.address_key NOT IN (SELECT address_key FROM drops)
),
host_listings AS (
    SELECT DISTINCT ('AIRBNB HOST ' || l.host_id::VARCHAR) AS name_key, o.entity_id
    FROM listings_active_with_registration l
    JOIN mention_links o ON o.source = 'property_parcels' AND o.record_key = l.registration_parcel_id
),
host_words AS (
    SELECT DISTINCT name_key, ${significantWordsSql(nameKeySql('name'))} AS host_words
    FROM r WHERE source = 'hosts'
),
owner_words AS (
    SELECT entity_id, string_agg(DISTINCT significant_words, ' ') AS owner_words
    FROM linked GROUP BY entity_id
),
owner_of_hosted AS (
    SELECT DISTINCT u.name_key, u.address_key, h.entity_id, 'owner_of_hosted' AS rule,
        ${sharesWordSql('coalesce(w.host_words, \'\')', 'coalesce(o.owner_words, \'\')')} AS shares_word
    FROM u
    JOIN host_listings h ON h.name_key = u.name_key
    LEFT JOIN host_words w ON w.name_key = u.name_key
    LEFT JOIN owner_words o ON o.entity_id = h.entity_id
),
candidates AS (
    SELECT * FROM same_name
    UNION ALL SELECT * FROM same_address
    UNION ALL SELECT * FROM owner_of_hosted
),
rejected AS (
    SELECT name_key, address_key, entity_id FROM entity_decisions WHERE verdict = 'is_not'
),
kept AS (
    SELECT c.* FROM candidates c
    WHERE NOT EXISTS (
        SELECT 1 FROM rejected r
        WHERE r.name_key = c.name_key AND r.entity_id = c.entity_id
            AND (r.address_key = c.address_key OR r.address_key = '')
    )
    QUALIFY row_number() OVER (
        PARTITION BY c.name_key, c.address_key, c.entity_id ORDER BY c.shares_word DESC, c.rule
    ) = 1
),
related_pairs AS (
    SELECT u.name_key, u.address_key, o.example_name, o.example_address
    FROM u JOIN u o ON o.name_key = u.name_key AND o.address_key <> u.address_key
    UNION
    SELECT u.name_key, u.address_key, o.example_name, o.example_address
    FROM u JOIN u o ON o.address_key = u.address_key AND o.name_key <> u.name_key
    WHERE u.address_key <> '' AND u.address_key NOT IN (SELECT address_key FROM drops)
),
related AS (
    SELECT name_key, address_key,
        list(example_name || ' | ' || coalesce(example_address, '')
             ORDER BY example_name || ' | ' || coalesce(example_address, ''))[1:10] AS related_keys
    FROM related_pairs
    GROUP BY name_key, address_key
)
SELECT
    u.name_key, u.address_key, u.example_name, u.example_address, u.sources, u.roles,
    u.mentions, u.str_mentions, u.str_community_councils, u.priority,
    coalesce(k.rule, 'new') AS rule,
    k.entity_id,
    c.name AS entity_name,
    c.kind AS entity_kind,
    k.shares_word,
    r.related_keys
FROM u
LEFT JOIN kept k USING (name_key, address_key)
LEFT JOIN curated_entities c ON c.entity_id = k.entity_id
LEFT JOIN related r USING (name_key, address_key);

-- Mentions by source and role: how many are linked, in conflict, not an
-- entity, or unlinked; overall and for those behind active short-term rentals.
CREATE OR REPLACE VIEW entity_linkage_stats AS
SELECT
    source,
    role,
    count(*)::INTEGER AS mentions,
    count(*) FILTER (WHERE status = 'linked')::INTEGER AS linked,
    count(*) FILTER (WHERE status = 'conflict')::INTEGER AS conflict,
    count(*) FILTER (WHERE status = 'not_an_entity')::INTEGER AS not_an_entity,
    count(*) FILTER (WHERE status = 'unlinked')::INTEGER AS unlinked,
    count(*) FILTER (WHERE str_active)::INTEGER AS str_mentions,
    count(*) FILTER (WHERE str_active AND status = 'linked')::INTEGER AS str_linked,
    count(*) FILTER (WHERE str_active AND status = 'unlinked')::INTEGER AS str_unlinked
FROM entity_mentions_resolved
GROUP BY source, role;

COMMENT ON VIEW entity_mentions IS 'One row per appearance of a person or organization in a source (owner of record, registrant, licensee, Airbnb host, state business licensee or trade name), with its evidence key (name_key, address_key).';
COMMENT ON VIEW entity_mentions_resolved IS 'entity_mentions with the entities the decisions in entities/decisions.csv link its evidence key to (entity_ids), and status: linked, conflict, not_an_entity or unlinked.';
COMMENT ON VIEW entity_mention_links IS 'One row per linked mention and entity: a name listing two people, linked to both, is two rows.';
COMMENT ON VIEW entities IS 'One row per entity in entities/entities.csv, with what its linked mentions hold: parcels, living units, homeowner-exempt addresses, listings hosted, owner entities hosted for, registrations, mailing places.';
COMMENT ON VIEW entity_link_proposals IS 'For each unlinked evidence key, candidate entities and the rule that proposed each, or rule new. Proposals only: nothing is linked until a decision is appended to entities/decisions.csv.';
COMMENT ON VIEW listings_active_with_entities IS 'Active listings with the entities of their host, of the registrant of the registration they show, and of the owners of record of that registration''s parcel, as lists, empty where a mention is not linked.';
`;

const VOTER_VIEWS_SQL = `
-- Each voter in state_voters linked to a person entity: a decision 'is' about
-- the voter's evidence key, their name and their residence (or their mailing
-- address where the residence is 'PRIVATE'), names that entity and no other.
-- Only a decision with that address links a voter: a name alone, across the
-- state's voters, is not evidence of one person. The residence is where the
-- person lives as of the list's list_date.
CREATE OR REPLACE VIEW entity_voters AS
WITH decided AS (
    SELECT name_key, address_key, entity_id FROM entity_decisions WHERE verdict = 'is' AND address_key <> ''
),
keyed AS (
    ${votersKeyedSql('SELECT DISTINCT unnest(string_split(name_key, \' \')) FROM decided')}
)
SELECT
    d.entity_id,
    k.voter_id,
    concat_ws(' ', k.first_name, k.middle_name, k.last_name, k.suffix_name) AS voter_name,
    k.name_key,
    k.address_key,
    upper(k.residence_address) = 'PRIVATE' AS residence_private,
    nullif(k.residence_address, 'PRIVATE') AS residence_address,
    k.residence_city,
    k.residence_zip,
    concat_ws(', ', k.mailing_address1, k.mailing_address2, k.mailing_address3, k.mailing_city,
        concat_ws(' ', k.mailing_state, k.mailing_zip), k.mailing_country) AS mailing_address,
    k.registration_date,
    k.list_date
FROM keyed k
JOIN decided d USING (name_key, address_key)
QUALIFY count(*) OVER (PARTITION BY k.voter_id) = 1;

-- For each person entity with no voter in entity_voters, the voters it might
-- be: those whose first name and surname are words of the entity's name,
-- the surname among the words the first name leaves.
-- evidence lists why the voter is more than a name:
--
-- residence_is_mailing  the voter's residence is a mailing address the
--                       entity's linked mentions give
-- mailing_is_mailing    the voter's mailing address is one they give
-- owns_residence        the entity owns a parcel at the voter's residence
--                       street address (a unit after it aside), in one of
--                       the Municipality's zip codes
--
-- middle_name_agrees is NULL where the entity's name or the voter has no
-- middle name, true where a middle word of the entity's name is the voter's
-- middle name, or one is the other's initial. name_matches is how many voters the entity's
-- name matches. Mail drops are not evidence. A voter whose key a decision
-- rejected for the entity ('is_not'), or links to another entity, is left out.
-- A decision about (name_key, address_key) is what links the voter.
CREATE OR REPLACE VIEW entity_voter_proposals AS
WITH linked_voters AS (
    SELECT * FROM entity_voters
),
persons AS (
    SELECT entity_id, name, ${nameWordsSql('name')} AS words
    FROM curated_entities
    WHERE kind = 'person' AND entity_id NOT IN (SELECT entity_id FROM linked_voters)
),
person_words AS (
    SELECT DISTINCT entity_id, unnest(words) AS word FROM persons
),
voters AS (
    SELECT *, ${nameWordsSql('last_name')} AS last_words, ${nameWordsSql('first_name')} AS first_words,
        ${nameWordsSql('middle_name')} AS middle_words
    FROM state_voters
),
matched AS (
    SELECT p.entity_id, p.name AS entity_name, p.words, v.*
    FROM person_words w
    JOIN voters v ON v.last_words[1] = w.word
    JOIN persons p ON p.entity_id = w.entity_id
    WHERE v.first_words[1] <> '' AND list_has_all(p.words, v.first_words)
        AND list_has_all(list_filter(p.words, lambda x: NOT list_contains(v.first_words, x)), v.last_words)
),
keyed AS (
    SELECT
        m.*,
        ${VOTER_NAME_KEY_SQL} AS name_key,
        ${VOTER_ADDRESS_KEY_SQL} AS address_key,
        CASE WHEN upper(residence_address) = 'PRIVATE' THEN NULL ELSE ${addressKeySql(VOTER_RESIDENCE_SQL, 'residence_zip')} END AS residence_key,
        ${addressKeySql('mailing_address1', 'mailing_zip')} AS mailing_key,
        CASE WHEN upper(residence_address) = 'PRIVATE' OR coalesce(left(residence_zip, 5), '') NOT IN ${sqlList(MUNICIPALITY_ZIPS)} THEN NULL
            ELSE ${addressKeySql(VOTER_RESIDENCE_SQL, 'NULL')} END AS residence_street_key,
        list_filter(m.words, lambda x: NOT list_contains(m.first_words, x) AND NOT list_contains(m.last_words, x)
            AND x NOT IN ('JR', 'SR', 'II', 'III', 'IV')) AS middle_words_of_entity
    FROM matched m
),
links AS (
    SELECT * FROM entity_mention_links
),
mail AS (
    SELECT DISTINCT entity_id, address_key FROM links
    WHERE address_key <> '' AND address_key NOT IN (SELECT address_key FROM curated_mail_drops)
),
owned AS (
    SELECT DISTINCT l.entity_id, ${addressKeySql('p.parcel_address', 'NULL')} AS street_key
    FROM links l JOIN property_parcels p ON p.parcel_id = l.record_key
    WHERE l.source = 'property_parcels' AND p.parcel_address IS NOT NULL
),
with_evidence AS (
    SELECT
        k.*,
        list_filter([
            CASE WHEN EXISTS (SELECT 1 FROM mail a WHERE a.entity_id = k.entity_id AND a.address_key = k.residence_key) THEN 'residence_is_mailing' END,
            CASE WHEN EXISTS (SELECT 1 FROM mail a WHERE a.entity_id = k.entity_id AND a.address_key = k.mailing_key) THEN 'mailing_is_mailing' END,
            CASE WHEN EXISTS (
                SELECT 1 FROM owned o WHERE o.entity_id = k.entity_id
                    AND (o.street_key = k.residence_street_key OR starts_with(k.residence_street_key, o.street_key || ' '))
            ) THEN 'owns_residence' END
        ], lambda x: x IS NOT NULL) AS evidence
    FROM keyed k
),
other_decisions AS (
    SELECT name_key, address_key, entity_id, verdict FROM entity_decisions WHERE address_key <> ''
)
SELECT
    e.entity_id,
    e.entity_name,
    e.voter_id,
    concat_ws(' ', e.first_name, e.middle_name, e.last_name, e.suffix_name) AS voter_name,
    e.name_key,
    e.address_key,
    e.evidence,
    CASE
        WHEN e.middle_name IS NULL OR len(e.middle_words_of_entity) = 0 THEN NULL
        ELSE len(list_filter(e.middle_words_of_entity, lambda x: list_contains(e.middle_words, x)
            OR (len(x) = 1 AND x = left(e.middle_words[1], 1))
            OR (len(e.middle_words[1]) = 1 AND left(x, 1) = e.middle_words[1]))) > 0
    END AS middle_name_agrees,
    count(*) OVER (PARTITION BY e.entity_id)::INTEGER AS name_matches,
    nullif(e.residence_address, 'PRIVATE') AS residence_address,
    e.residence_city,
    e.residence_zip,
    concat_ws(', ', e.mailing_address1, e.mailing_address2, e.mailing_address3, e.mailing_city,
        concat_ws(' ', e.mailing_state, e.mailing_zip), e.mailing_country) AS mailing_address,
    e.registration_date
FROM with_evidence e
WHERE NOT EXISTS (
    SELECT 1 FROM other_decisions d
    WHERE d.name_key = e.name_key AND d.address_key = e.address_key
        AND ((d.entity_id = e.entity_id AND d.verdict = 'is_not') OR (d.entity_id <> e.entity_id AND d.verdict = 'is'))
);

COMMENT ON VIEW entity_voters IS 'Voters in state_voters linked to a person entity by a decision about their name and residence (or mailing address where the residence is PRIVATE): where the person lives.';
COMMENT ON VIEW entity_voter_proposals IS 'For each person entity with no linked voter, voters whose first name and surname are words of its name, with the evidence beyond the name: its mailing addresses, its parcels.';
`;

/** Every entity view, after the views they read (`registrations`, `listings_active_with_registration`, `hosts`). */
export function entityViewsSql(): string {
  return MENTION_VIEWS_SQL + ENTITY_SUMMARY_SQL + PROPOSAL_VIEWS_SQL + VOTER_VIEWS_SQL;
}
