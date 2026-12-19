/**
 * The dwelling views: a dwelling's identity, its members, and what the
 * sources say about it.
 *
 * Identity comes from two places. `dwelling_ids` holds the ids the rules
 * minted (`anchorage-housing dwellings assign`), and `curated_dwellings` the
 * ones a person or agent created in `dwellings/dwellings.csv`. A record
 * (a parcel, a registration or a listing) is placed in a dwelling by a rule
 * (`dwelling_assignments`) or by a decision (`curated_dwelling_decisions`);
 * a decision outranks a rule. Corrections and merges come from the files
 * too. Everything else a dwelling shows is read from its members, so it
 * follows the sources.
 *
 * SQL is written with String.raw, so a backslash in a regex is written once.
 */

/** The rules that place records in dwellings, in the order the assign step runs them. */
export const DWELLING_RULES = ['parcel@1', 'address@1', 'printed_id@1', 'unlinked@1', 'combo@1'] as const;
export type DwellingRule = (typeof DWELLING_RULES)[number];

/** The kinds of record a dwelling has as members. */
export const DWELLING_SOURCES = ['parcel', 'registration', 'listing'] as const;
export type DwellingSource = (typeof DWELLING_SOURCES)[number];

/** 'is': the record is this dwelling or one of its rooms. 'covers': a combo listing over it. */
export const DWELLING_RELATIONS = ['is', 'covers'] as const;
export type DwellingRelation = (typeof DWELLING_RELATIONS)[number];

/** What a decision in `dwellings/decisions.csv` says. */
export const DWELLING_VERDICTS = ['is', 'covers', 'is_not'] as const;
export type DwellingVerdict = (typeof DWELLING_VERDICTS)[number];

/** The fields `dwellings/corrections.csv` may set. */
export const DWELLING_CORRECTABLE_FIELDS = ['street', 'unit', 'parcel_id', 'bedrooms'] as const;
export type DwellingCorrectableField = (typeof DWELLING_CORRECTABLE_FIELDS)[number];

/** 'dwl' and 22 base64url characters: a random UUID's 16 bytes. */
export const DWELLING_ID_PATTERN = /^dwl[A-Za-z0-9_-]{22}$/;

/** A new dwelling id, as SQL: what `newDwellingId` makes, for minting in bulk. */
export const NEW_DWELLING_ID_SQL = String.raw`('dwl' || rtrim(replace(replace(to_base64(unhex(replace(gen_random_uuid()::VARCHAR, '-', ''))), '+', '-'), '/', '_'), '='))`;

/** The homeowner exemption: the owner says the parcel is their primary residence. */
export const HOMEOWNER_EXEMPTION = 'OWNERS PRIMARY RESIDENCE';

/**
 * Rewrites applied in order to an upper-cased address, so the ways it is
 * typed agree: street words abbreviated as the parcel record has them, and
 * "WEST" after the house number as "W". Patterns are RE2.
 */
const ADDRESS_REWRITES: [pattern: string, replacement: string][] = [
  [String.raw`\bAVENUE\b`, 'AVE'],
  [String.raw`\b(STREET|STR)\b`, 'ST'],
  [String.raw`\bDRIVE\b`, 'DR'],
  [String.raw`\bROAD\b`, 'RD'],
  [String.raw`\bHIGHWAY\b`, 'HWY'],
  [String.raw`\bPARKWAY\b`, 'PKWY'],
  [String.raw`\b(CIRCLE|CR)\b`, 'CIR'],
  [String.raw`\bCOURT\b`, 'CT'],
  [String.raw`\bLANE\b`, 'LN'],
  [String.raw`\bPLACE\b`, 'PL'],
  [String.raw`\bBOULEVARD\b`, 'BLVD'],
  [String.raw`\bAPARTMENT\b`, 'APT'],
  [String.raw`\bFIRST\b`, '1ST'],
  [String.raw`\bSECOND\b`, '2ND'],
  [String.raw`\bTHIRD\b`, '3RD'],
  // "118 WEST 10TH AVE", at the start or after a comma.
  [String.raw`(^|, )(\d+[A-Z]?(?: 1/2)?) (W|E|N|S)(?:EST|AST|ORTH|OUTH)\b`, String.raw`\1\2 \3`],
  [' ,', ','],
];

/** `expr` with each of `rewrites` applied in turn by `regexp_replace`. */
function rewriteSql(expr: string, rewrites: [string, string][]): string {
  return rewrites.reduce(
    (acc, [pattern, replacement]) => `regexp_replace(${acc}, '${pattern}', '${replacement}', 'g')`,
    expr,
  );
}

/**
 * A query splitting addresses into street, unit designator and room.
 * `typed` is a query with columns `id` and `address`; the result has `id`,
 * `street`, `unit` and `room`. Addresses are typed two ways: the parcel
 * record's "7730 MAYFAIR DR, Unit:APT 1, ANCHORAGE, AK 99502" and free text
 * such as "525 w 3rd Ave #501" or "400 Turpin St, Unit 8, Bedroom B". Street
 * words are abbreviated, the city, state and zip dropped, and leading zeros
 * taken off the unit, so both styles of one address agree.
 */
export function addressPartsSql(typed: string): string {
  const abbreviated = rewriteSql(
    String.raw`trim(regexp_replace(regexp_replace(upper(address), '[.]', '', 'g'), '\s+', ' ', 'g'))`,
    ADDRESS_REWRITES,
  );
  return String.raw`
    WITH typed AS (
        ${typed}
    ),
    abbreviated AS (
        SELECT id, ${abbreviated} AS a FROM typed
    ),
    parts AS (
        SELECT
            id,
            nullif(regexp_extract(a, '\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*([A-Z0-9-]+)', 1), '') AS room,
            -- Without the room, state, zip and city.
            trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
                a,
                ',?\s*\b(?:ROOM|BEDROOM|RM)\s*:?\s*#?\s*[A-Z0-9-]+', '', 'g'),
                ',?\s*\b(?:AK|ALASKA)\b,?\s*(?:\d{5}(?:-\d{4})?)?\s*(,|$)', '\1', 'g'),
                ',?\s*\b(?:ANCHORAGE|GIRDWOOD|EAGLE RIVER|CHUGIAK|INDIAN|BIRD CREEK|PETERS CREEK)\s*(,|$)', '\1', 'g'),
                '[,\s]+$', '')) AS s
        FROM abbreviated
    ),
    deduplicated AS (
        -- "118 W 10TH AVE, 118 W 10TH AVE": the street typed twice.
        SELECT
            id,
            room,
            CASE WHEN len(string_split(s, ', ')) > 1
                      AND starts_with(array_to_string(string_split(s, ', ')[2:], ', '), string_split(s, ', ')[1])
                 THEN array_to_string(string_split(s, ', ')[2:], ', ')
                 ELSE s END AS s
        FROM parts
    ),
    units AS (
        SELECT
            id,
            room,
            s,
            coalesce(
                -- "Unit:APT 1", "Unit: 202"
                nullif(regexp_extract(s, '\bUNIT:\s*(?:[A-Z]+\s+)?([A-Z0-9-]+)$', 1), ''),
                -- "#501", "APT 3", "Unit 8"
                nullif(regexp_extract(s, '(?:#|\b(?:APT|UNIT|STE|SUITE)\b)\s*#?\s*([A-Z0-9-]+)$', 1), ''),
                -- "8027 LAKE OTIS, B"
                nullif(regexp_extract(s, ',\s*([A-Z0-9-]{1,5})$', 1), ''),
                -- "3130 LARK ST 6", "1336 W 11TH AVE A"
                nullif(regexp_extract(s, '\s(?:ST|AVE|RD|DR|LN|CIR|CT|LOOP|PL|WAY|BLVD|HWY|TER|TRL|PKWY|BAY)\s+([0-9]{1,4}[A-Z]?|[A-Z][0-9]?)$', 1), '')
            ) AS unit
        FROM deduplicated
    )
    SELECT
        id,
        nullif(trim(regexp_replace(s,
            '(,?\s*UNIT:.*|,?\s*(#|\b(APT|UNIT|STE|SUITE)\b).*|,\s*[A-Z0-9-]{1,5}|\s+' || coalesce(unit, '@') || ')$', '')), '') AS street,
        nullif(ltrim(unit, '0'), '') AS unit,
        room
    FROM units`;
}

/** A listing's bedrooms as a number: 'Studio' is 0, '2 bedrooms' is 2, otherwise NULL. */
export const BEDROOMS_SQL = String.raw`CASE WHEN bedrooms = 'Studio' THEN 0 ELSE try_cast(split_part(bedrooms, ' ', 1) AS INTEGER) END`;

/**
 * The views. In dependency order; they read `registrations`, `listings`,
 * `listings_active`, `calendar_current` and `entity_mention_links`.
 */
export function dwellingViewsSql(): string {
  return String.raw`
-- Each registration's registered_address as a street, a unit designator and
-- a room. An address typed as a parcel id takes the parcel's address. An
-- address with no unit takes the unit the registration's earlier addresses
-- on the archived registration layer gave at the same street, when they agree.
CREATE OR REPLACE VIEW registration_addresses AS
WITH current_parts AS (
    SELECT id AS registration_id, street, unit, room
    FROM (${addressPartsSql(String.raw`
        SELECT
            r.registration_id AS id,
            CASE WHEN regexp_full_match(trim(r.registered_address), '[0-9-]{11,14}')
                 THEN coalesce(p.parcel_address, r.registered_address)
                 ELSE r.registered_address END AS address
        FROM registrations r
        LEFT JOIN property_parcels p
            ON p.parcel_id = replace(trim(r.registered_address), '-', '')`)})
),
earlier_parts AS (
    SELECT split_part(id, '|', 1) AS registration_id, street, unit
    FROM (${addressPartsSql(String.raw`
        SELECT DISTINCT registration_id || '|' || registered_address AS id, registered_address AS address
        FROM muni_str_registration_observations
        WHERE registered_address IS NOT NULL`)})
    WHERE unit IS NOT NULL
)
SELECT
    c.registration_id,
    c.street,
    coalesce(c.unit, (
        SELECT CASE WHEN count(DISTINCT e.unit) = 1 THEN min(e.unit) END
        FROM earlier_parts e
        WHERE e.registration_id = c.registration_id AND e.street = c.street
    )) AS unit,
    c.room
FROM current_parts c;

-- Each parcel's parcel_address as a street and unit designator, normalized
-- as registration_addresses is.
CREATE OR REPLACE VIEW parcel_addresses AS
SELECT id AS parcel_id, street, unit
FROM (${addressPartsSql('SELECT parcel_id AS id, parcel_address AS address FROM property_parcels')});

-- Combo listings and the listings they cover, from the calendars: the rule
-- in docs/research/combo-listings. Same host, the combo bigger, the same
-- registration id or within 500 m; at most 2 nights the component is taken
-- while the combo is open; and 2 or more of the component's interior
-- not-available stretches repeated exactly by the combo, or the same
-- registration id, or a name that says it combines dwellings. A pair whose
-- component has a bigger such combo is dropped, unless its name says combo.
CREATE OR REPLACE VIEW listing_components AS
WITH window_nights AS (
    SELECT listing_id, night_date, NOT available AS not_available, (listing_id, night_date) AS listing_night
    FROM calendar_current
    WHERE night_date >= (SELECT scrape_date FROM latest_scrape_date)
      AND listing_id IN (SELECT listing_id FROM listings_active)
),
bounds AS (
    SELECT min(night_date) AS first_night, max(night_date) AS last_night FROM window_nights
),
stretches AS (
    SELECT listing_id, min(night_date) AS stretch_start, max(night_date) AS stretch_end
    FROM (
        SELECT *, sum(changed) OVER (PARTITION BY listing_id ORDER BY night_date) AS stretch_no
        FROM (
            SELECT *, (not_available IS DISTINCT FROM lag(not_available)
                OVER (PARTITION BY listing_id ORDER BY night_date))::INTEGER AS changed
            FROM window_nights
        )
    )
    WHERE not_available
    GROUP BY listing_id, stretch_no
    HAVING min(night_date) > (SELECT first_night FROM bounds)
       AND max(night_date) < (SELECT last_night FROM bounds)
),
sized AS (
    SELECT
        listing_id, host_id, name, registration_id, location_lat, location_lng,
        coalesce(${BEDROOMS_SQL}, 1) AS bedrooms_n
    FROM listings_active
),
pairs AS (
    SELECT *
    FROM (
        SELECT
            c.listing_id AS combo_listing_id,
            k.listing_id AS component_listing_id,
            coalesce(c.registration_id = k.registration_id, false) AS same_registration,
            2 * 6371000 * asin(sqrt(
                pow(sin(radians(k.location_lat - c.location_lat) / 2), 2)
                + cos(radians(c.location_lat)) * cos(radians(k.location_lat))
                  * pow(sin(radians(k.location_lng - c.location_lng) / 2), 2)
            )) AS meters,
            c.bedrooms_n AS combo_bedrooms,
            k.bedrooms_n AS component_bedrooms,
            regexp_matches(c.name, '(?i)\bcombo\b|compound|full (duplex|house|building|home)|entire (duplex|building)|entire apts|whole house|both units|\d+[ -]units?\b|two units|adjoining|houses in 1|double house') AS combo_name_says_combo
        FROM sized c
        JOIN sized k ON k.host_id = c.host_id
                    AND k.listing_id <> c.listing_id
                    AND c.bedrooms_n > k.bedrooms_n
    )
    WHERE same_registration OR meters <= 500
),
violations AS (
    SELECT p.combo_listing_id, p.component_listing_id,
           count(*) FILTER (WHERE k.not_available AND NOT c.not_available) AS violations
    FROM pairs p
    JOIN window_nights k ON k.listing_id = p.component_listing_id
    JOIN window_nights c ON c.listing_night = (p.combo_listing_id, k.night_date)
    GROUP BY ALL
),
matched AS (
    SELECT combo_listing_id, component_listing_id, count(*) AS matched_stretches
    FROM (
        SELECT p.combo_listing_id, p.component_listing_id, r.stretch_start
        FROM pairs p
        JOIN (
            SELECT *, unnest(generate_series(stretch_start - 1, stretch_end + 1, INTERVAL 1 DAY))::DATE AS night_date
            FROM stretches
        ) r ON r.listing_id = p.component_listing_id
        JOIN window_nights n ON n.listing_night = (p.combo_listing_id, r.night_date)
        GROUP BY ALL
        HAVING count(*) = r.stretch_end - r.stretch_start + 3
           AND bool_and(n.not_available = (n.night_date BETWEEN r.stretch_start AND r.stretch_end))
    )
    GROUP BY ALL
),
strong AS (
    SELECT p.*, v.violations, m.matched_stretches
    FROM pairs p
    JOIN violations v USING (combo_listing_id, component_listing_id)
    JOIN matched m USING (combo_listing_id, component_listing_id)
    WHERE v.violations <= 2
      AND (m.matched_stretches >= 2 OR p.same_registration OR p.combo_name_says_combo)
)
SELECT * EXCLUDE (biggest_combo_bedrooms)
FROM (
    SELECT *, max(combo_bedrooms) OVER (PARTITION BY component_listing_id) AS biggest_combo_bedrooms
    FROM strong
)
WHERE combo_name_says_combo OR combo_bedrooms = biggest_combo_bedrooms;

-- Every dwelling id, minted by a rule or created in dwellings/dwellings.csv,
-- with its identity when it was made.
CREATE OR REPLACE VIEW dwelling_identities AS
SELECT dwelling_id, minted_on AS created_on, minted_by AS created_by, street, unit, parcel_id, NULL::VARCHAR AS note, false AS curated
FROM dwelling_ids
UNION ALL
SELECT dwelling_id, created_on, created_by, street, unit, parcel_id, note, true
FROM curated_dwellings;

-- The dwelling each merged dwelling now resolves to, following chains of
-- merges. The latest merge of a dwelling holds; a merge into itself undoes
-- the earlier one.
CREATE OR REPLACE VIEW dwelling_merge_targets AS
WITH RECURSIVE latest AS (
    SELECT dwelling_id, merged_into
    FROM curated_dwelling_merges
    QUALIFY row_number() OVER (PARTITION BY dwelling_id ORDER BY seq DESC) = 1
),
active AS (
    SELECT * FROM latest WHERE merged_into <> dwelling_id
),
chain(dwelling_id, target, depth) AS (
    SELECT dwelling_id, merged_into, 1 FROM active
    UNION ALL
    SELECT c.dwelling_id, a.merged_into, c.depth + 1
    FROM chain c JOIN active a ON a.dwelling_id = c.target
    WHERE c.depth < 20
)
SELECT dwelling_id, arg_max(target, depth) AS merged_into
FROM chain
GROUP BY dwelling_id;

-- The decisions that hold: the latest for each record and dwelling.
CREATE OR REPLACE VIEW dwelling_decisions AS
SELECT *
FROM curated_dwelling_decisions
QUALIFY row_number() OVER (PARTITION BY source, source_id, dwelling_id ORDER BY seq DESC) = 1;

-- Each record's place in dwellings, after decisions and merges. A decision
-- about a record and a dwelling replaces the rules' placement there; an 'is'
-- decision replaces every 'is' placement a rule made for that record. A
-- record placed by unlinked@1 and by another rule keeps the other. A listing
-- that covers dwellings is not itself one of them, unless a decision says so.
-- dwelling_id is after merges; assigned_dwelling_id before.
CREATE OR REPLACE VIEW dwelling_members AS
WITH decided AS (
    SELECT * FROM dwelling_decisions
),
rule_rows AS (
    SELECT a.*
    FROM dwelling_assignments a
    WHERE a.ended_on IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM decided d
        WHERE d.source = a.source AND d.source_id = a.source_id AND d.dwelling_id = a.dwelling_id
    )
),
rule_is AS (
    SELECT *
    FROM rule_rows r
    WHERE relation = 'is'
      AND NOT EXISTS (
          SELECT 1 FROM decided d
          WHERE d.source = r.source AND d.source_id = r.source_id AND d.verdict = 'is'
      )
    QUALIFY rule <> 'unlinked@1'
         OR count(*) FILTER (WHERE rule <> 'unlinked@1') OVER (PARTITION BY source, source_id) = 0
),
placed AS (
    SELECT source, source_id, dwelling_id, relation, room, rule, assigned_on AS since, NULL::VARCHAR AS decided_by, evidence
    FROM rule_is
    UNION ALL
    SELECT source, source_id, dwelling_id, relation, room, rule, assigned_on, NULL, evidence
    FROM rule_rows WHERE relation = 'covers'
    UNION ALL
    SELECT source, source_id, dwelling_id, verdict, room, 'decision', decided_on, decided_by, note
    FROM decided WHERE verdict IN ('is', 'covers')
),
kept AS (
    SELECT *
    FROM placed p
    WHERE NOT (
        p.relation = 'is' AND p.rule <> 'decision'
        AND EXISTS (
            SELECT 1 FROM placed c
            WHERE c.source = p.source AND c.source_id = p.source_id AND c.relation = 'covers'
        )
    )
)
SELECT
    coalesce(m.merged_into, k.dwelling_id) AS dwelling_id,
    k.dwelling_id AS assigned_dwelling_id,
    k.source,
    k.source_id,
    k.relation,
    k.room,
    k.rule,
    k.since,
    k.decided_by,
    k.evidence
FROM kept k
LEFT JOIN dwelling_merge_targets m USING (dwelling_id)
QUALIFY row_number() OVER (
    PARTITION BY coalesce(m.merged_into, k.dwelling_id), k.source, k.source_id, k.relation
    ORDER BY k.since DESC
) = 1;

-- One row per dwelling that is not merged into another and has members or
-- was created by hand: its identity, with corrections applied, and what its
-- members say. Owners belong to the parcel, which may hold other dwellings.
CREATE OR REPLACE VIEW dwellings AS
WITH members AS (
    SELECT * FROM dwelling_members
),
corrections AS (
    SELECT dwelling_id, field, nullif(value, '') AS value
    FROM curated_dwelling_corrections
    QUALIFY row_number() OVER (PARTITION BY dwelling_id, field ORDER BY seq DESC) = 1
),
corrected AS (
    SELECT
        dwelling_id,
        max(value) FILTER (WHERE field = 'street') AS street,
        max(value) FILTER (WHERE field = 'unit') AS unit,
        max(value) FILTER (WHERE field = 'parcel_id') AS parcel_id,
        max(value) FILTER (WHERE field = 'bedrooms') AS bedrooms,
        list(field ORDER BY field) AS fields
    FROM corrections
    GROUP BY dwelling_id
),
regs AS (
    SELECT
        m.dwelling_id,
        list(r.registration_id ORDER BY r.registration_id) AS registration_ids,
        coalesce(list(r.registration_id ORDER BY r.registration_id) FILTER (WHERE r.is_active), []) AS active_registration_ids,
        count(*) FILTER (WHERE m.room IS NOT NULL AND r.is_active)::INTEGER AS room_registrations,
        mode(r.parcel_id) AS parcel_id,
        list(DISTINCT a.unit) FILTER (WHERE a.unit IS NOT NULL) AS units,
        arg_max(r.community_council, r.geocoded_lat IS NOT NULL) AS community_council,
        arg_max(r.geocoded_lat, r.geocoded_lat IS NOT NULL) AS lat,
        arg_max(r.geocoded_lng, r.geocoded_lat IS NOT NULL) AS lng
    FROM members m
    JOIN registrations r ON r.registration_id = m.source_id
    LEFT JOIN registration_addresses a ON a.registration_id = m.source_id
    WHERE m.source = 'registration' AND m.relation = 'is'
    GROUP BY m.dwelling_id
),
lists AS (
    SELECT
        m.dwelling_id,
        list(l.listing_id ORDER BY l.listing_id) FILTER (WHERE m.relation = 'is') AS listing_ids,
        list(l.listing_id ORDER BY l.listing_id) FILTER (WHERE m.relation = 'covers') AS covering_listing_ids,
        count(*) FILTER (WHERE m.relation = 'is' AND l.listing_type = 'entire_home')::INTEGER AS entire_home_listings,
        count(*) FILTER (WHERE m.relation = 'is' AND l.listing_type <> 'entire_home')::INTEGER AS room_listings,
        mode(${BEDROOMS_SQL.replaceAll('bedrooms', 'l.bedrooms')}) FILTER (WHERE m.relation = 'is' AND l.listing_type = 'entire_home') AS bedrooms,
        list(DISTINCT l.host_id) AS host_ids,
        arg_max(l.location_lat, l.location_is_exact) FILTER (WHERE l.location_is_exact) AS exact_lat,
        arg_max(l.location_lng, l.location_is_exact) FILTER (WHERE l.location_is_exact) AS exact_lng,
        any_value(l.location_lat) AS lat,
        any_value(l.location_lng) AS lng
    FROM members m
    JOIN listings_active l ON l.listing_id::VARCHAR = m.source_id
    WHERE m.source = 'listing'
    GROUP BY m.dwelling_id
),
parcel_members AS (
    SELECT dwelling_id, min(source_id) AS parcel_id
    FROM members WHERE source = 'parcel'
    GROUP BY dwelling_id
),
core AS (
    SELECT
        i.dwelling_id,
        i.created_on,
        i.created_by,
        coalesce(c.street, i.street) AS street,
        coalesce(c.unit, i.unit, CASE WHEN len(r.units) = 1 THEN r.units[1] END) AS unit,
        coalesce(c.parcel_id, i.parcel_id, pm.parcel_id, r.parcel_id) AS parcel_id,
        r.community_council AS registration_community_council,
        coalesce(r.lat, l.exact_lat) AS lat,
        coalesce(r.lng, l.exact_lng) AS lng,
        l.lat AS listing_lat,
        l.lng AS listing_lng,
        coalesce(r.registration_ids, []) AS registration_ids,
        coalesce(r.active_registration_ids, []) AS active_registration_ids,
        coalesce(r.room_registrations, 0) AS room_registrations,
        coalesce(l.listing_ids, []) AS listing_ids,
        coalesce(l.covering_listing_ids, []) AS covering_listing_ids,
        coalesce(l.entire_home_listings, 0) AS entire_home_listings,
        coalesce(l.room_listings, 0) AS room_listings,
        coalesce(try_cast(c.bedrooms AS INTEGER), l.bedrooms) AS bedrooms,
        coalesce(l.host_ids, []) AS host_ids,
        coalesce(c.fields, []) AS corrected_fields,
        i.note
    FROM dwelling_identities i
    LEFT JOIN corrected c USING (dwelling_id)
    LEFT JOIN regs r USING (dwelling_id)
    LEFT JOIN lists l USING (dwelling_id)
    LEFT JOIN parcel_members pm USING (dwelling_id)
    WHERE i.dwelling_id NOT IN (SELECT dwelling_id FROM dwelling_merge_targets)
      AND (i.curated OR i.dwelling_id IN (SELECT dwelling_id FROM members))
),
links AS (
    SELECT * FROM entity_mention_links
),
entity_ids AS (
    SELECT
        dwelling_id,
        list(DISTINCT entity_id ORDER BY entity_id) FILTER (WHERE role = 'owner') AS owner_entity_ids,
        list(DISTINCT entity_id ORDER BY entity_id) FILTER (WHERE role = 'registrant') AS registrant_entity_ids,
        list(DISTINCT entity_id ORDER BY entity_id) FILTER (WHERE role = 'host') AS host_entity_ids
    FROM (
        SELECT c.dwelling_id, x.role, x.entity_id
        FROM core c JOIN links x ON x.source = 'property_parcels' AND x.record_key = c.parcel_id
        UNION ALL
        SELECT r.dwelling_id, x.role, x.entity_id
        FROM (SELECT dwelling_id, unnest(registration_ids) AS record_key FROM core) r
        JOIN links x ON x.source = 'registrations' AND x.record_key = r.record_key
        UNION ALL
        SELECT h.dwelling_id, x.role, x.entity_id
        FROM (SELECT dwelling_id, unnest(host_ids)::VARCHAR AS record_key FROM core) h
        JOIN links x ON x.source = 'hosts' AND x.record_key = h.record_key
    )
    GROUP BY dwelling_id
)
SELECT
    c.dwelling_id,
    c.street || coalesce(' #' || c.unit, '') AS address,
    c.street,
    c.unit,
    c.parcel_id,
    coalesce(p.community_council, c.registration_community_council) AS community_council,
    coalesce(c.lat, p.centroid_lat, c.listing_lat) AS lat,
    coalesce(c.lng, p.centroid_lon, c.listing_lng) AS lng,
    CASE
        WHEN c.entire_home_listings > 0 OR len(c.covering_listing_ids) > 0 THEN 'listed_whole'
        WHEN c.room_listings > 0 THEN 'listed_rooms'
        WHEN len(c.active_registration_ids) > 0 THEN 'registered'
        ELSE 'none'
    END AS str_status,
    c.bedrooms,
    c.registration_ids,
    c.active_registration_ids,
    c.room_registrations,
    c.listing_ids,
    c.covering_listing_ids,
    c.entire_home_listings,
    c.room_listings,
    c.host_ids,
    p.parcel_type,
    p.total_living_units AS parcel_living_units,
    p.land_use,
    p.zoning_district,
    p.appraised_total_value,
    p.owner_name,
    concat_ws(', ', p.owner_address, p.owner_city, concat_ws(' ', p.owner_state, nullif(rtrim(trim(p.owner_zip), '-'), ''))) AS owner_mailing_address,
    p.parcel_id IS NOT NULL AND upper(trim(p.owner_state)) IS DISTINCT FROM 'AK' AS owner_mail_outside_alaska,
    coalesce(p.exemption_types_all ILIKE '%${HOMEOWNER_EXEMPTION}%', false) AS has_homeowner_exemption,
    coalesce(e.owner_entity_ids, []) AS owner_entity_ids,
    coalesce(e.registrant_entity_ids, []) AS registrant_entity_ids,
    coalesce(e.host_entity_ids, []) AS host_entity_ids,
    c.created_on,
    c.created_by,
    c.corrected_fields,
    c.note
FROM core c
LEFT JOIN property_parcels p ON p.parcel_id = c.parcel_id
LEFT JOIN entity_ids e USING (dwelling_id);

-- Each dwelling id that dwellings does not show, and the dwelling to show in
-- its place: the one it was merged into, or, for a dwelling left with no
-- members, the one most of its last members now belong to. redirect_to is
-- NULL when they belong to none.
CREATE OR REPLACE VIEW dwelling_redirects AS
WITH gone AS (
    SELECT dwelling_id FROM dwelling_identities
    WHERE dwelling_id NOT IN (SELECT dwelling_id FROM dwellings)
),
last_members AS (
    SELECT a.dwelling_id, a.source, a.source_id
    FROM dwelling_assignments a
    WHERE a.dwelling_id IN (SELECT dwelling_id FROM gone) AND a.relation = 'is'
    QUALIFY a.ended_on = max(a.ended_on) OVER (PARTITION BY a.dwelling_id)
),
now_in AS (
    SELECT l.dwelling_id, mode(m.dwelling_id) AS redirect_to
    FROM last_members l
    JOIN dwelling_members m ON m.source = l.source AND m.source_id = l.source_id AND m.relation = 'is'
    GROUP BY l.dwelling_id
)
SELECT
    g.dwelling_id,
    coalesce(t.merged_into, n.redirect_to) AS redirect_to,
    CASE WHEN t.merged_into IS NOT NULL THEN 'merged' ELSE 'emptied' END AS reason
FROM gone g
LEFT JOIN dwelling_merge_targets t USING (dwelling_id)
LEFT JOIN now_in n USING (dwelling_id);

-- Every parcel with its living units and the dwellings identified on it.
-- dwellings_unidentified is how many of the parcel's living units no
-- dwelling names; dwellings_over is how many more dwellings it holds than
-- living units.
CREATE OR REPLACE VIEW parcel_dwellings AS
WITH d AS (
    SELECT
        parcel_id,
        count(*)::INTEGER AS dwellings,
        count(*) FILTER (WHERE str_status = 'listed_whole')::INTEGER AS listed_whole,
        count(*) FILTER (WHERE str_status = 'listed_rooms')::INTEGER AS listed_rooms,
        count(*) FILTER (WHERE str_status = 'registered')::INTEGER AS registered_only,
        list(dwelling_id ORDER BY dwelling_id) AS dwelling_ids
    FROM dwellings
    WHERE parcel_id IS NOT NULL
    GROUP BY parcel_id
)
SELECT
    p.parcel_id,
    p.parcel_address,
    p.parcel_type,
    p.community_council,
    p.total_living_units AS living_units,
    coalesce(p.exemption_types_all ILIKE '%${HOMEOWNER_EXEMPTION}%', false) AS has_homeowner_exemption,
    coalesce(d.dwellings, 0) AS dwellings,
    coalesce(d.listed_whole, 0) AS listed_whole,
    coalesce(d.listed_rooms, 0) AS listed_rooms,
    coalesce(d.registered_only, 0) AS registered_only,
    greatest(coalesce(p.total_living_units, 0) - coalesce(d.dwellings, 0), 0) AS dwellings_unidentified,
    greatest(coalesce(d.dwellings, 0) - coalesce(p.total_living_units, 0), 0) AS dwellings_over,
    coalesce(d.dwelling_ids, []) AS dwelling_ids
FROM property_parcels p
LEFT JOIN d USING (parcel_id);

-- Homes by community council. living_units is the parcels' count. The STR
-- columns count dwellings by their own council, so a dwelling known only
-- from a listing is counted where its coordinate's registration or parcel
-- puts it. owner_occupied counts single-unit parcels with the homeowner
-- exemption.
CREATE OR REPLACE VIEW council_housing AS
WITH homes AS (
    SELECT
        community_council,
        sum(living_units)::INTEGER AS living_units,
        count(*) FILTER (WHERE living_units = 1 AND has_homeowner_exemption)::INTEGER AS owner_occupied
    FROM parcel_dwellings
    GROUP BY community_council
),
strs AS (
    SELECT
        community_council,
        count(*) FILTER (WHERE str_status = 'listed_whole')::INTEGER AS listed_whole,
        count(*) FILTER (WHERE str_status = 'listed_rooms')::INTEGER AS listed_rooms,
        count(*) FILTER (WHERE str_status = 'registered')::INTEGER AS registered_only
    FROM dwellings
    GROUP BY community_council
)
SELECT
    community_council,
    coalesce(h.living_units, 0) AS living_units,
    coalesce(h.owner_occupied, 0) AS owner_occupied,
    coalesce(s.listed_whole, 0) AS listed_whole,
    coalesce(s.listed_rooms, 0) AS listed_rooms,
    coalesce(s.registered_only, 0) AS registered_only,
    round(coalesce(s.listed_whole, 0) / nullif(h.living_units, 0), 4) AS share_listed_whole
FROM homes h
FULL JOIN strs s USING (community_council);

-- Dwellings the rules may have got wrong, for review. kind:
--   parcel_over: a parcel holds more dwellings than its living units.
--   several_whole_listings: a dwelling with several active entire-home listings.
--   registration_elsewhere: a member registration whose parcel, or whose
--     street and unit when the dwelling has no parcel, is no longer the dwelling's.
--   listing_only: a dwelling known only from a listing with no registration.
CREATE OR REPLACE VIEW dwelling_conflicts AS
WITH d AS (
    SELECT * FROM dwellings
)
SELECT 'parcel_over' AS kind, unnest(p.dwelling_ids) AS dwelling_id,
    p.dwellings || ' dwellings on parcel ' || p.parcel_id || ' with ' || coalesce(p.living_units, 0) || ' living units' AS detail
FROM parcel_dwellings p
WHERE p.dwellings_over > 0
UNION ALL
SELECT 'several_whole_listings', dwelling_id, entire_home_listings || ' active entire-home listings'
FROM d WHERE entire_home_listings > 1
UNION ALL
SELECT 'registration_elsewhere', d.dwelling_id,
    r.registration_id || ' is now at ' || coalesce(r.registered_address, 'no address')
FROM d
JOIN dwelling_members m ON m.dwelling_id = d.dwelling_id AND m.source = 'registration' AND m.relation = 'is'
JOIN registrations r ON r.registration_id = m.source_id
JOIN registration_addresses a ON a.registration_id = m.source_id
WHERE CASE WHEN d.parcel_id IS NOT NULL AND r.parcel_id IS NOT NULL THEN d.parcel_id <> r.parcel_id
           WHEN d.parcel_id IS NULL THEN d.street IS DISTINCT FROM a.street OR (a.unit IS NOT NULL AND d.unit IS DISTINCT FROM a.unit)
           ELSE false END
UNION ALL
SELECT 'listing_only', dwelling_id, 'known only from listing ' || listing_ids[1]
FROM d
WHERE len(registration_ids) = 0 AND parcel_id IS NULL AND len(listing_ids) > 0;

-- A dwelling's history, one row per event, with the events of the dwellings
-- merged into it (recorded_dwelling_id names the one an event was recorded on): when it was made, when a record
-- joined or left it by a rule, decisions, corrections and merges, and each change of address
-- the Muni published for a member registration.
CREATE OR REPLACE VIEW dwelling_history AS
WITH events AS (
    SELECT dwelling_id, created_on AS on_date, 'created' AS event, created_by AS actor,
        concat_ws(' #', street, unit) AS detail
    FROM dwelling_identities
    UNION ALL
    SELECT dwelling_id, assigned_on, 'joined', rule, source || ' ' || source_id || CASE relation WHEN 'covers' THEN ' covers it' ELSE '' END
    FROM dwelling_assignments
    UNION ALL
    SELECT dwelling_id, ended_on, 'left', rule, source || ' ' || source_id || CASE relation WHEN 'covers' THEN ' no longer covers it' ELSE '' END
    FROM dwelling_assignments
    WHERE ended_on IS NOT NULL
    UNION ALL
    SELECT dwelling_id, decided_on, 'decision', decided_by, source || ' ' || source_id || ' ' || verdict || coalesce(': ' || note, '')
    FROM curated_dwelling_decisions
    UNION ALL
    SELECT dwelling_id, decided_on, 'correction', decided_by, field || ' = ' || coalesce(value, '(cleared)') || coalesce(': ' || note, '')
    FROM curated_dwelling_corrections
    UNION ALL
    SELECT dwelling_id, decided_on, 'merged', decided_by, 'into ' || merged_into || coalesce(': ' || note, '')
    FROM curated_dwelling_merges
    UNION ALL
    SELECT m.dwelling_id, a.first_seen, 'registration_address', 'muni', a.registration_id || ' at ' || a.address
    FROM (
        SELECT registration_id, address, min(scrape_date) AS first_seen
        FROM (
            SELECT i.number AS registration_id, x.value AS address, p.scrape_date
            FROM muni_license_page_reads p, unnest(p.issuances) AS u(i), unnest(p.locations) AS v(x)
            WHERE i.type = 'STR Certificate' AND x.label = 'Address'
            UNION ALL
            SELECT registration_id, registered_address, scrape_date
            FROM muni_str_registration_observations
        )
        WHERE address IS NOT NULL
        GROUP BY ALL
    ) a
    JOIN dwelling_members m ON m.source = 'registration' AND m.source_id = a.registration_id
    WHERE a.registration_id IN (
        SELECT registration_id FROM (
            SELECT i.number AS registration_id, x.value AS address
            FROM muni_license_page_reads p, unnest(p.issuances) AS u(i), unnest(p.locations) AS v(x)
            WHERE i.type = 'STR Certificate' AND x.label = 'Address'
            UNION
            SELECT registration_id, registered_address FROM muni_str_registration_observations
        )
        GROUP BY registration_id HAVING count(DISTINCT address) > 1
    )
)
SELECT
    coalesce(t.merged_into, e.dwelling_id) AS dwelling_id,
    e.dwelling_id AS recorded_dwelling_id,
    e.on_date,
    e.event,
    e.actor,
    e.detail
FROM events e
LEFT JOIN dwelling_merge_targets t USING (dwelling_id);

COMMENT ON VIEW registration_addresses IS 'One row per registration: registered_address as street, unit (the unit designator: APT 1, #501, Unit:COND 5B) and room (ROOM 4, Bedroom B), normalized so the parcel-record and typed styles of one address agree. An address typed as a parcel id takes property_parcels.parcel_address. With no unit, the unit of the registration''s earlier addresses at the same street, when they agree.';
COMMENT ON VIEW parcel_addresses IS 'One row per parcel: parcel_address as street and unit, normalized as registration_addresses is.';
COMMENT ON VIEW listing_components IS 'Pairs of active listings where combo_listing_id covers component_listing_id, from the calendars: docs/research/combo-listings.';
COMMENT ON VIEW dwelling_identities IS 'Every dwelling id: minted by a rule (dwelling_ids) or created in dwellings/dwellings.csv (curated_dwellings), with its street, unit and parcel when made.';
COMMENT ON VIEW dwelling_merge_targets IS 'Each merged dwelling and the dwelling it resolves to, through chains of merges.';
COMMENT ON VIEW dwelling_decisions IS 'The latest decision in dwellings/decisions.csv for each record and dwelling.';
COMMENT ON VIEW dwelling_members IS 'One row per record (parcel, registration, listing) and dwelling it belongs to, after decisions and merges. relation: is (the record is the dwelling, or room is one of its rooms) or covers (a combo listing over it). rule: the rule that placed it, or decision.';
COMMENT ON VIEW dwellings IS 'One row per dwelling not merged into another, with members or created by hand: its address and parcel with corrections applied, its members, its STR status (listed_whole, listed_rooms, registered, none), bedrooms from its own entire-home listings, its parcel''s facts and owner of record, and the entities linked to its owner, registrants and hosts.';
COMMENT ON VIEW dwelling_redirects IS 'One row per dwelling id dwellings does not show: redirect_to is the dwelling it was merged into (reason merged) or where most of its last members now are (reason emptied).';
COMMENT ON VIEW parcel_dwellings IS 'One row per parcel: living units, homeowner exemption, the dwellings identified on it by STR status, and how many living units no dwelling names.';
COMMENT ON VIEW council_housing IS 'Homes by community council: living units on parcels, owner-occupied single-unit parcels, and STR dwellings listed whole, by room, or registered only.';
COMMENT ON VIEW dwelling_conflicts IS 'Dwellings to review: kind parcel_over, several_whole_listings, registration_elsewhere or listing_only, with a detail.';
COMMENT ON VIEW dwelling_history IS 'One row per event in a dwelling''s life: created, joined, left, decision, correction, merged, registration_address. actor is the rule, the person or agent, or muni. Events of dwellings merged into it are included; recorded_dwelling_id is the dwelling an event was recorded on.';
`;
}
