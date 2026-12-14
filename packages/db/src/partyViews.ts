/**
 * The party views: who the people and organizations behind owners, hosts,
 * registrants and licensees are.
 *
 * A **mention** is one appearance of a party in a source: a parcel's owner of
 * record, a registration's registrant, an Airbnb host account, a license's
 * licensee. Its **evidence key** is its normalized name and address
 * (`name_key`, `address_key`). Decisions in `curated_party_decisions` are
 * made about evidence keys, not about mentions, so a new mention with a key
 * already decided (the same company at the same address, on a parcel bought
 * yesterday) is linked without anyone deciding again.
 *
 * Linking is never automatic. `party_link_proposals` proposes; a person or
 * agent decides, by appending to `parties/decisions.csv`.
 *
 * Changing `nameKeySql` or `addressKeySql` changes keys that decisions were
 * made about. Re-key the decisions file in the same change: each decision
 * keeps an example name and address for that.
 */

/** The party a decision links a key to when the key names no party: 'Airbnb', 'None'. */
export const NOT_A_PARTY_ID = 'P000000';

export const PARTY_KINDS = ['person', 'people', 'company', 'trust', 'government', 'nonprofit', 'none'] as const;
export type PartyKind = (typeof PARTY_KINDS)[number];

export const PARTY_RELATIONS = ['member_of', 'trustee_of', 'manages_for', 'agent_for'] as const;
export type PartyRelation = (typeof PARTY_RELATIONS)[number];

export const VERDICTS = ['is', 'is_not'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** Nest `regexp_replace` calls over `expr`, one per [pattern, replacement], each global. */
function replaceAll(expr: string, pairs: readonly (readonly [string, string])[]): string {
  return pairs.reduce((inner, [pattern, replacement]) => `regexp_replace(${inner}, '${pattern}', '${replacement}', 'g')`, expr);
}

/**
 * A name's key: upper case, without shares ('50%'), care-of agents (after
 * '%'), private mailbox numbers, '(TOD)', punctuation, 'THE', 'AND' and '&',
 * with company suffixes spelled one way, and its words sorted and
 * deduplicated, so 'SMITH JOHN & JANE', 'Jane and John Smith' and 'SMITH
 * JANE & JOHN' share one key. NULL for a name with no words.
 */
export function nameKeySql(expr: string): string {
  const cleaned = replaceAll(`upper(${expr})`, [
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
 * One branch of `party_mentions`: a source's records under one role. `name`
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
    // The name the business trades under; party_mentions drops it where its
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
 * needs no regexes to read `party_mentions`.
 */
export function refreshPartyKeysSql(): string {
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

const MENTION_VIEWS_SQL = `
-- One row per mention: a party's appearance in a source, under a role. The
-- record_key identifies the record within its source.
CREATE OR REPLACE VIEW party_mentions AS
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
-- party_id).
CREATE OR REPLACE VIEW party_decisions AS
SELECT *
FROM curated_party_decisions
QUALIFY row_number() OVER (PARTITION BY name_key, address_key, party_id ORDER BY seq DESC) = 1;

-- The parties each evidence key is linked to. A decision about a name at
-- one address is more specific than one about the name at any address
-- (address_key ''), and the most specific level with a decision for a party
-- decides for that party; an 'is_not' there cancels an 'is' at the other.
-- Among the parties linked, only those at the most specific level count.
-- More than one there is a conflict.
CREATE OR REPLACE VIEW party_evidence_links AS
WITH keys AS (
    SELECT DISTINCT name_key, address_key FROM party_mentions
),
candidates AS (
    SELECT
        k.name_key, k.address_key, d.party_id, d.verdict, d.seq,
        CASE WHEN d.address_key = k.address_key THEN 2 ELSE 1 END AS specificity
    FROM keys k
    JOIN party_decisions d
        ON d.name_key = k.name_key AND (d.address_key = k.address_key OR d.address_key = '')
),
per_party AS (
    SELECT * FROM candidates
    QUALIFY row_number() OVER (
        PARTITION BY name_key, address_key, party_id ORDER BY specificity DESC, seq DESC
    ) = 1
),
linked AS (
    SELECT * FROM per_party WHERE verdict = 'is'
    QUALIFY specificity = max(specificity) OVER (PARTITION BY name_key, address_key)
)
SELECT
    name_key,
    address_key,
    CASE WHEN count(*) = 1 THEN min(party_id) END AS party_id,
    list(party_id ORDER BY party_id) AS party_ids,
    CASE max(specificity) WHEN 2 THEN 'name_and_address' ELSE 'name' END AS linked_by
FROM linked
GROUP BY name_key, address_key;

-- Every mention with its party. status: 'linked' to one party; 'conflict'
-- when decisions link its key to several; 'not_a_party' when linked to
-- ${NOT_A_PARTY_ID}; 'unlinked' when no decision covers its key.
CREATE OR REPLACE VIEW party_mentions_resolved AS
SELECT
    m.*,
    CASE WHEN l.party_id <> '${NOT_A_PARTY_ID}' THEN l.party_id END AS party_id,
    l.party_ids AS conflict_party_ids,
    l.linked_by,
    CASE
        WHEN l.name_key IS NULL THEN 'unlinked'
        WHEN l.party_id IS NULL THEN 'conflict'
        WHEN l.party_id = '${NOT_A_PARTY_ID}' THEN 'not_a_party'
        ELSE 'linked'
    END AS status
FROM party_mentions m
LEFT JOIN party_evidence_links l USING (name_key, address_key);

-- Decisions that match no mention: a typo, a key from before a change to the
-- normalization, or a record that left its source.
CREATE OR REPLACE VIEW party_decisions_unmatched AS
SELECT d.*
FROM party_decisions d
WHERE NOT EXISTS (
    SELECT 1 FROM party_mentions m
    WHERE m.name_key = d.name_key AND (d.address_key = '' OR m.address_key = d.address_key)
);

-- The relations that hold: the latest for each (party, relation, other party), if 'is'.
CREATE OR REPLACE VIEW party_relations AS
SELECT party_id, relation, other_party_id, decided_on, decided_by, note
FROM curated_party_relations
QUALIFY row_number() OVER (PARTITION BY party_id, relation, other_party_id ORDER BY seq DESC) = 1
    AND verdict = 'is';

-- Parties joined by member_of or trustee_of, transitively: a person, their
-- LLC and their trust form one group. group_id is the smallest party_id in
-- it. A party with no such relation is a group of one. manages_for and
-- agent_for do not join groups: a manager's clients are not one owner.
CREATE OR REPLACE VIEW party_groups AS
WITH RECURSIVE edges AS (
    SELECT party_id AS a, other_party_id AS b FROM party_relations WHERE relation IN ('member_of', 'trustee_of')
    UNION
    SELECT other_party_id, party_id FROM party_relations WHERE relation IN ('member_of', 'trustee_of')
),
reach(party_id, reached) AS (
    SELECT party_id, party_id FROM curated_parties
    UNION
    SELECT r.party_id, e.b FROM reach r JOIN edges e ON e.a = r.reached
)
SELECT party_id, min(reached) AS group_id
FROM reach
GROUP BY party_id;
`;

const PARTY_SUMMARY_SQL = `
-- Each active listing with the parties behind it: its host's, and through
-- the registration it shows, its registrant's and its parcel's owner's.
CREATE OR REPLACE VIEW listings_active_with_parties AS
WITH host_party AS (
    SELECT record_key::BIGINT AS host_id, party_id FROM party_mentions_resolved
    WHERE source = 'hosts'
),
registrant_party AS (
    SELECT record_key AS registration_id, party_id FROM party_mentions_resolved
    WHERE source = 'registrations'
),
owner_party AS (
    SELECT record_key AS parcel_id, party_id FROM party_mentions_resolved
    WHERE source = 'property_parcels'
)
SELECT
    l.listing_id,
    l.name,
    l.listing_type,
    l.host_id,
    l.registration_id,
    l.registration_parcel_id AS parcel_id,
    l.registration_community_council AS community_council,
    h.party_id AS host_party_id,
    r.party_id AS registrant_party_id,
    o.party_id AS owner_party_id
FROM listings_active_with_registration l
LEFT JOIN host_party h USING (host_id)
LEFT JOIN registrant_party r USING (registration_id)
LEFT JOIN owner_party o ON o.parcel_id = l.registration_parcel_id;

-- One row per party, with what the sources say it holds, and its group
-- (party_groups). Counts, not labels:
-- owner_parties_hosted_for is how many other owner parties' listings the
-- party hosts, and where a host becomes a manager is drawn downstream.
CREATE OR REPLACE VIEW parties AS
WITH m AS (
    SELECT * FROM party_mentions_resolved WHERE party_id IS NOT NULL
),
mentions AS (
    SELECT
        party_id,
        count(*)::INTEGER AS mentions,
        list(DISTINCT role ORDER BY role) AS roles,
        count(DISTINCT name_key)::INTEGER AS name_keys,
        count(DISTINCT address_key) FILTER (WHERE address_key <> '')::INTEGER AS address_keys,
        list(DISTINCT name ORDER BY name)[1:5] AS example_names,
        list(DISTINCT coalesce(city || ', ', '') || state ORDER BY coalesce(city || ', ', '') || state)
            FILTER (WHERE state IS NOT NULL) AS mailing_places,
        bool_or(state IS NOT NULL AND upper(state) <> 'AK') AS mail_outside_alaska,
        count(*) FILTER (WHERE source = 'state_business_licenses' AND role = 'licensee')::INTEGER AS state_business_licenses
    FROM m GROUP BY party_id
),
owned AS (
    SELECT
        m.party_id,
        count(*)::INTEGER AS parcels,
        sum(coalesce(p.total_living_units, 0))::INTEGER AS living_units,
        count(*) FILTER (WHERE m.str_active)::INTEGER AS str_parcels,
        list(p.parcel_address ORDER BY p.parcel_address)
            FILTER (WHERE p.exemption_types_all ILIKE '%PRIMARY RES%') AS homeowner_exemption_addresses
    FROM m JOIN property_parcels p ON p.parcel_id = m.record_key
    WHERE m.source = 'property_parcels'
    GROUP BY m.party_id
),
hosted AS (
    SELECT
        host_party_id AS party_id,
        count(*)::INTEGER AS listings_hosted,
        count(DISTINCT owner_party_id) FILTER (WHERE owner_party_id <> host_party_id)::INTEGER
            AS owner_parties_hosted_for
    FROM listings_active_with_parties WHERE host_party_id IS NOT NULL
    GROUP BY host_party_id
),
listed AS (
    SELECT owner_party_id AS party_id, count(*)::INTEGER AS listings_of_owned_parcels
    FROM listings_active_with_parties WHERE owner_party_id IS NOT NULL
    GROUP BY owner_party_id
),
registered AS (
    SELECT party_id, count(*)::INTEGER AS registrations_active
    FROM m WHERE source = 'registrations' AND str_active GROUP BY party_id
)
SELECT
    c.party_id,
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
    coalesce(hosted.owner_parties_hosted_for, 0) AS owner_parties_hosted_for,
    coalesce(registered.registrations_active, 0) AS registrations_active,
    coalesce(mentions.state_business_licenses, 0) AS state_business_licenses
FROM curated_parties c
LEFT JOIN party_groups g USING (party_id)
LEFT JOIN mentions USING (party_id)
LEFT JOIN owned USING (party_id)
LEFT JOIN hosted USING (party_id)
LEFT JOIN listed USING (party_id)
LEFT JOIN registered USING (party_id)
WHERE c.party_id <> '${NOT_A_PARTY_ID}';

-- One row per party group (party_groups): what its parties hold together.
-- The answer to "how much does this owner hold" when the owner holds through
-- companies and trusts.
CREATE OR REPLACE VIEW party_group_holdings AS
SELECT
    group_id,
    count(*)::INTEGER AS parties,
    list(name ORDER BY party_id) AS party_names,
    list(DISTINCT kind ORDER BY kind) AS kinds,
    sum(parcels)::INTEGER AS parcels,
    sum(living_units)::INTEGER AS living_units,
    sum(str_parcels)::INTEGER AS str_parcels,
    sum(listings_of_owned_parcels)::INTEGER AS listings_of_owned_parcels,
    sum(listings_hosted)::INTEGER AS listings_hosted,
    flatten(list(homeowner_exemption_addresses) FILTER (WHERE homeowner_exemption_addresses IS NOT NULL))
        AS homeowner_exemption_addresses,
    list_distinct(flatten(list(mailing_places) FILTER (WHERE mailing_places IS NOT NULL))) AS mailing_places,
    bool_or(mail_outside_alaska) AS mail_outside_alaska
FROM parties
GROUP BY group_id;
`;

const PROPOSAL_VIEWS_SQL = `
-- Address keys that look shared by unrelated parties, not yet decided: at
-- least ${MAIL_DROP_MIN_SURNAMES} distinct first words among the owner names
-- there that name no company, trust or government. A proposal: a mailbox
-- store, an apartment building's office or a property manager.
CREATE OR REPLACE VIEW party_mail_drop_proposals AS
SELECT
    address_key,
    count(DISTINCT split_part(name_key, ' ', 1))::INTEGER AS surnames,
    count(*)::INTEGER AS mentions,
    list(DISTINCT name ORDER BY name)[1:8] AS example_names
FROM party_mentions
WHERE role = 'owner' AND address_key <> ''
    AND NOT regexp_matches(name_key, '\\b(LLC|INC|CORP|CO|LP|LTD|TRUST|ASSOCIATION|ASSN|MUNICIPALITY|STATE|UNITED STATES)\\b')
    AND address_key NOT IN (SELECT address_key FROM curated_mail_drops)
GROUP BY address_key
HAVING count(DISTINCT split_part(name_key, ' ', 1)) >= ${MAIL_DROP_MIN_SURNAMES};

-- Unlinked evidence keys, one row each, with what they are tied to. priority
-- orders the review: keys behind active short-term rentals first.
CREATE OR REPLACE VIEW party_unlinked_keys AS
SELECT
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
FROM party_mentions_resolved
WHERE status = 'unlinked'
GROUP BY name_key, address_key;

-- For each unlinked evidence key, the parties it might belong to, and why:
--
-- same_name        a linked key with the same name at another address
-- same_address     a linked key at the same address (not a mail drop) with
--                  another name; shares_word says whether the names share a
--                  distinctive word
-- owner_of_hosted  for a host account: a party that owns the parcel of one
--                  of the host's active listings; shares_word says whether
--                  the host's name is a word of the owner's
-- new              no linked candidate: make a new party. related_keys lists
--                  other unlinked keys with the same name or address, which
--                  the new party may cover too.
--
-- A candidate a decision has rejected ('is_not') for the key is left out.
CREATE OR REPLACE VIEW party_link_proposals AS
WITH u AS (SELECT * FROM party_unlinked_keys),
linked AS (
    SELECT DISTINCT name_key, address_key, party_id, ${significantWordsSql('name_key')} AS significant_words
    FROM party_mentions_resolved WHERE status = 'linked'
),
drops AS (SELECT address_key FROM curated_mail_drops),
same_name AS (
    SELECT u.name_key, u.address_key, l.party_id, 'same_name' AS rule, true AS shares_word
    FROM u JOIN linked l ON l.name_key = u.name_key AND l.address_key <> u.address_key
),
same_address AS (
    SELECT u.name_key, u.address_key, l.party_id, 'same_address' AS rule,
        ${sharesWordSql('u.significant_words', 'l.significant_words')} AS shares_word
    FROM u JOIN linked l ON l.address_key = u.address_key AND l.name_key <> u.name_key
    WHERE u.address_key <> '' AND u.address_key NOT IN (SELECT address_key FROM drops)
),
host_listings AS (
    SELECT ('AIRBNB HOST ' || host_id::VARCHAR) AS name_key, owner_party_id AS party_id
    FROM listings_active_with_parties WHERE owner_party_id IS NOT NULL
),
host_words AS (
    SELECT DISTINCT name_key, ${significantWordsSql(nameKeySql('name'))} AS host_words
    FROM party_mentions WHERE source = 'hosts'
),
owner_words AS (
    SELECT party_id, string_agg(DISTINCT significant_words, ' ') AS owner_words
    FROM linked GROUP BY party_id
),
owner_of_hosted AS (
    SELECT DISTINCT u.name_key, u.address_key, h.party_id, 'owner_of_hosted' AS rule,
        ${sharesWordSql('coalesce(w.host_words, \'\')', 'coalesce(o.owner_words, \'\')')} AS shares_word
    FROM u
    JOIN host_listings h ON h.name_key = u.name_key
    LEFT JOIN host_words w ON w.name_key = u.name_key
    LEFT JOIN owner_words o ON o.party_id = h.party_id
),
candidates AS (
    SELECT * FROM same_name
    UNION ALL SELECT * FROM same_address
    UNION ALL SELECT * FROM owner_of_hosted
),
rejected AS (
    SELECT name_key, address_key, party_id FROM party_decisions WHERE verdict = 'is_not'
),
kept AS (
    SELECT c.* FROM candidates c
    WHERE NOT EXISTS (
        SELECT 1 FROM rejected r
        WHERE r.name_key = c.name_key AND r.party_id = c.party_id
            AND (r.address_key = c.address_key OR r.address_key = '')
    )
    QUALIFY row_number() OVER (
        PARTITION BY c.name_key, c.address_key, c.party_id ORDER BY c.shares_word DESC, c.rule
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
    k.party_id,
    c.name AS party_name,
    c.kind AS party_kind,
    k.shares_word,
    r.related_keys
FROM u
LEFT JOIN kept k USING (name_key, address_key)
LEFT JOIN curated_parties c ON c.party_id = k.party_id
LEFT JOIN related r USING (name_key, address_key);

-- Mentions by source and role: how many are linked, in conflict, not a
-- party, or unlinked; overall and for those behind active short-term rentals.
CREATE OR REPLACE VIEW party_linkage_stats AS
SELECT
    source,
    role,
    count(*)::INTEGER AS mentions,
    count(*) FILTER (WHERE status = 'linked')::INTEGER AS linked,
    count(*) FILTER (WHERE status = 'conflict')::INTEGER AS conflict,
    count(*) FILTER (WHERE status = 'not_a_party')::INTEGER AS not_a_party,
    count(*) FILTER (WHERE status = 'unlinked')::INTEGER AS unlinked,
    count(*) FILTER (WHERE str_active)::INTEGER AS str_mentions,
    count(*) FILTER (WHERE str_active AND status = 'linked')::INTEGER AS str_linked,
    count(*) FILTER (WHERE str_active AND status = 'unlinked')::INTEGER AS str_unlinked
FROM party_mentions_resolved
GROUP BY source, role;

COMMENT ON VIEW party_mentions IS 'One row per appearance of a person or organization in a source (owner of record, registrant, licensee, Airbnb host, state business licensee or trade name), with its evidence key (name_key, address_key).';
COMMENT ON VIEW party_mentions_resolved IS 'party_mentions with the party the decisions in parties/decisions.csv link its evidence key to, and status: linked, conflict, not_a_party or unlinked.';
COMMENT ON VIEW parties IS 'One row per party in parties/parties.csv, with what its linked mentions hold: parcels, living units, homeowner-exempt addresses, listings hosted, owner parties hosted for, registrations, mailing places.';
COMMENT ON VIEW party_link_proposals IS 'For each unlinked evidence key, candidate parties and the rule that proposed each, or rule new. Proposals only: nothing is linked until a decision is appended to parties/decisions.csv.';
COMMENT ON VIEW listings_active_with_parties IS 'Active listings with the party of their host, of the registrant of the registration they show, and of the owner of record of that registration''s parcel. NULL where a mention is not linked.';
`;

/** Every party view, after the views they read (`registrations`, `listings_active_with_registration`, `hosts`). */
export function partyViewsSql(): string {
  return MENTION_VIEWS_SQL + PARTY_SUMMARY_SQL + PROPOSAL_VIEWS_SQL;
}
