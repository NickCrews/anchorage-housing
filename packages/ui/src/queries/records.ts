import { bookedNightCol, MODEL_COLUMNS, type Assumptions } from '@anchorage-housing/booking-model/assumptions';
import { LAST_MONTH_SQL } from '@anchorage-housing/booking-model/estimates';
import { claimsHomeSql, LIVES_THERE_SQL, REGISTRATION_SQL } from '@anchorage-housing/booking-model/listings';
import { COMPANY_WORDS } from '@anchorage-housing/booking-model/nameKind';
import { dwellingUseStatement } from '@anchorage-housing/booking-model/use';
import type { LinkTarget } from '../records/types';
import { rebind, type SiteDatabase } from './database';

/**
 * The dwelling views of the attached database, in dependency order. Each is
 * recreated in the main schema from its own SQL, so it reads the name
 * tables `prepareNames` computed; those in MATERIALIZED are then kept as
 * tables.
 */
const DWELLING_VIEWS = [
  'registration_addresses',
  'parcel_addresses',
  'listing_components',
  'dwelling_listings',
  'dwelling_registrations',
  'dwellings',
  'parcel_dwellings',
  'council_housing',
  'dwelling_conflicts',
];

const MATERIALIZED = new Set(['registration_addresses', 'listing_components', 'dwellings', 'parcel_dwellings', 'dwelling_conflicts']);

/** What one person or company is to another, in the words of the site's fields. */
const ROLE = `CASE relation WHEN 'member_of' THEN 'owner' WHEN 'trustee_of' THEN 'trustee' WHEN 'manages_for' THEN 'manager' ELSE 'connected' END`;
const ROLE_RANK = `CASE relation WHEN 'member_of' THEN 1 WHEN 'trustee_of' THEN 2 WHEN 'manages_for' THEN 3 ELSE 4 END`;

/** The fields of a person or company that say where it is, and the basis in `linked_places` of each. */
const PLACES = {
  votes_in: 'voter_residence',
  voter_mail_in: 'voter_mail',
  owner_mail_in: 'owner_mail',
  office_in: 'license_office',
  license_mail_in: 'license_mail',
};

const CLAIMED_AS_HOME = claimsHomeSql('p.exemption_types_all');

/**
 * Per parcel, whether an owner is registered to vote at it, whether every owner is
 * known and registered somewhere else, and whom the owner's name lists that nobody is known for.
 */
const OWNERS_VOTE = `(
  SELECT parcel_id, coalesce(bool_or(votes_here), false) AS here, bool_and(votes_here IS NOT DISTINCT FROM false AND unlinked_people IS NULL) AS elsewhere,
         any_value(unlinked_people) AS unlinked_people
  FROM (SELECT DISTINCT record_key AS parcel_id, unlinked_people, unnest(linked_ids) AS linked_id FROM name_mentions_resolved WHERE source = 'property_parcels' AND status = 'linked')
  LEFT JOIN parcel_owner_voters USING (parcel_id, linked_id) GROUP BY 1)`;

/** How far apart the map draws records at one spot, and how far from it at most: a big building's are closer together. */
const SPREAD_METERS = 5;
const SPREAD_WITHIN_METERS = 40;

/** The type of the dwellings on a parcel `p`, from what the Muni says the land is used for; nothing where that is not a type of dwelling. */
export const DWELLING_TYPE = `CASE p.land_use
  WHEN 'Residential 1 Family' THEN 'Single-family house'
  WHEN 'Single Family Resid. with ADU' THEN 'House with ADU'
  WHEN 'Residential 2 Family' THEN 'Duplex'
  WHEN 'Residential 3 Family' THEN 'Triplex'
  WHEN 'Fourplex' THEN 'Fourplex'
  WHEN 'Condo (Fee simple)' THEN 'Condo'
  WHEN 'Mobile Home on Private lot' THEN 'Mobile home'
  WHEN 'Mobile Home Parks' THEN 'Mobile home'
  ELSE CASE WHEN p.land_use LIKE 'Apartments%' THEN 'Apartment' END END`;

/** `b.owner_ids` as a column that is never null. */
const listOrEmpty = (column: string) => `coalesce(${column}, []) AS ${column.split('.')[1]}`;

/** One of a State filing's addresses as filed, on one line; the country only when it is another one. */
const filedAddress = (kind: 'physical' | 'mailing') =>
  `nullif(concat_ws(', ', s.${kind}_line1, s.${kind}_line2, s.${kind}_city, nullif(concat_ws(' ', s.${kind}_state, s.${kind}_zip), ''),
     CASE WHEN s.${kind}_country <> 'UNITED STATES' THEN s.${kind}_country END), '')`;

/**
 * One table per record type, with `id`, `label` and the columns of `types.ts`
 * (`dwelling_records` and `listing_records` lack the estimates, which
 * `estimateStatements` adds), then `records_places`, which says where each is, `records_evidence`,
 * which says why each name is linked to a person or company, and
 * `records_links`, which says why each record is linked to another.
 * Every id is VARCHAR. `listings` and `hosts` hold a row per version; the
 * current one has no `valid_to`.
 */
const RECORD_TABLES: [name: string, sql: string][] = [
  // Each host and co-host of each listing, by their record's id. Airbnb gives an account's `host_id` only for a
  // listing's primary host, so someone who only co-hosts is known by their profile's id, marked to keep the two apart.
  [
    'records_listing_hosts',
    `SELECT host_id::VARCHAR AS id, listing_id::VARCHAR AS listing_id, is_active, false AS is_cohost, false AS only_cohosts,
            NULL::INTEGER AS cohost_no, NULL::VARCHAR AS host_profile_id, NULL::VARCHAR AS name, NULL::DATE AS read_date
     FROM listings WHERE valid_to IS NULL AND host_id IS NOT NULL
     UNION ALL
     SELECT coalesce(h.host_id::VARCHAR, 'profile' || c.host_profile_id), c.listing_id::VARCHAR, c.is_active, true, h.host_id IS NULL,
            c.cohost_no, c.host_profile_id::VARCHAR, c.name, c.read_date
     FROM listing_cohosts c LEFT JOIN hosts h ON h.host_id = c.host_id AND h.valid_to IS NULL`,
  ],
  // Who the State's filings name behind the company that owns a parcel: nearest to the owner first, then those with a share.
  [
    'records_owner_officials',
    `SELECT parcel_id,
            list(official_name ORDER BY depth, NOT has_share, official_name) AS officials,
            list(role ORDER BY depth, NOT has_share, official_name) AS roles,
            list(CASE WHEN filed_as_person THEN 'person' ELSE '' END ORDER BY depth, NOT has_share, official_name) AS kinds,
            list(DISTINCT entity_number) AS filing_ids
     FROM (SELECT *, len(through) AS depth,
                  list_has_any(titles, ['Member', 'Shareholder', 'General Partner', 'Limited Partner', 'Owner']) AS has_share,
                  array_to_string(titles, ', ') || CASE WHEN len(through) > 0 THEN ' of ' || through[-1] ELSE '' END AS role
           FROM parcel_owner_officials)
     GROUP BY 1`,
  ],
  [
    'dwelling_records',
    `SELECT
        d.dwelling_id AS id,
        coalesce(d.address, l.name, 'Part of listing ' || d.listing_ids[1]::VARCHAR, 'Dwelling of ' || d.registration_ids[1], 'Dwelling with no known address') AS label,
        d.* EXCLUDE (dwelling_id, listing_ids, host_ids, lng, lat)
            -- The view says false when no owner is known; here that is empty, so shares leave it out.
            REPLACE (CASE WHEN d.owner_name IS NOT NULL THEN d.owner_mail_outside_alaska END AS owner_mail_outside_alaska,
                     CASE WHEN d.owner_name IS NOT NULL THEN d.has_homeowner_exemption END AS has_homeowner_exemption),
        -- Those of this dwelling alone first, then those that rent it with others.
        coalesce(s.ids, []) AS listing_ids,
        coalesce(s.alone, 0) AS listings_of_it_alone,
        [x::VARCHAR FOR x IN d.host_ids] AS host_ids,
        coalesce(o.officials, []) AS owner_officials, coalesce(o.roles, []) AS owner_official_roles, coalesce(o.kinds, []) AS owner_official_kinds,
        coalesce(w.unlinked_people, []) AS owners_not_matched,
        coalesce(c.conflicts, []) AS conflicts,
        ${DWELLING_TYPE} AS dwelling_type,
        -- One of several on its parcel, and nothing says which.
        d.parcel_living_units > 1 AND d.unit IS NULL AND d.dwelling_id <> 'dwlparcel' || d.parcel_id AS unit_unknown,
        -- Those on one parcel are drawn at one spot.
        coalesce(min_by(d.lng, d.dwelling_id) OVER on_parcel, d.lng) AS near_lng,
        coalesce(min_by(d.lat, d.dwelling_id) OVER on_parcel, d.lat) AS near_lat,
        -- As for a parcel. The evidence is the parcel's, so with several dwellings there it does not say which the owner lives in.
        CASE WHEN list_has_any(coalesce(d.owned_by, []), coalesce((SELECT list(linked_id) FROM linked_places WHERE confidential), [])) THEN NULL
             WHEN d.owner_name IS NULL THEN 'Owner not known'
             WHEN ${CLAIMED_AS_HOME} OR w.here THEN CASE WHEN d.parcel_living_units > 1 THEN 'Owner lives on the parcel' ELSE 'Owner lives here' END
             WHEN w.elsewhere THEN 'Owner votes elsewhere'
             WHEN NOT regexp_matches(d.owner_name, '${COMPANY_WORDS}') THEN 'Owner may live elsewhere' END AS owner_lives_there
     FROM dwellings d
     LEFT JOIN property_parcels p USING (parcel_id)
     LEFT JOIN ${OWNERS_VOTE} w USING (parcel_id)
     LEFT JOIN records_owner_officials o USING (parcel_id)
     LEFT JOIN (
        SELECT dwelling_id, list(listing_id::VARCHAR ORDER BY dwellings_in_listing > 1, listing_id) AS ids, (count(*) FILTER (WHERE dwellings_in_listing = 1))::INTEGER AS alone
        FROM dwelling_listings SEMI JOIN listings_active USING (listing_id)
        GROUP BY 1
     ) s USING (dwelling_id)
     LEFT JOIN listings l ON s.alone > 0 AND l.listing_id::VARCHAR = s.ids[1] AND l.valid_to IS NULL
     LEFT JOIN (SELECT dwelling_id, list(DISTINCT kind ORDER BY kind) AS conflicts FROM dwelling_conflicts GROUP BY 1) c USING (dwelling_id)
     WINDOW on_parcel AS (PARTITION BY coalesce(d.parcel_id, d.dwelling_id))`,
  ],
  [
    'listing_records',
    `SELECT
        l.listing_id::VARCHAR AS id,
        coalesce(l.name, 'Listing ' || l.listing_id) AS label,
        l.is_active, x.listing_kind, l.bedrooms, x.community_council, x.registration,
        coalesce(m.dwelling_ids, []) AS dwelling_ids,
        coalesce(m.owned_by, []) AS owned_by, coalesce(m.owner_name, x.owner_name) AS owner_name,
        coalesce(m.owner_officials, []) AS owner_officials, coalesce(m.owner_official_roles, []) AS owner_official_roles,
        coalesce(m.owner_official_kinds, []) AS owner_official_kinds,
        l.registration_id, x.matched_registration_id, l.claims_exempt, l.host_id::VARCHAR AS host_id, x.owner_kind, x.owner_mailing,
        -- As for its dwellings, where they agree.
        CASE WHEN list_has_any(coalesce(m.owned_by, []), coalesce((SELECT list(linked_id) FROM linked_places WHERE confidential), [])) THEN NULL
             ELSE coalesce(m.owner_lives_there, x.owner_lives_there) END AS owner_lives_there,
        g.host_listings,
        l.first_seen_date, l.last_seen_date, l.url,
        x.lng, x.lat,
        -- Airbnb moves the pin of a listing whose host hides the spot. A registered address is exact.
        x.geocoded_lat IS NULL AND l.location_is_exact IS NOT TRUE AS location_is_approximate,
        l.guest_capacity, l.beds, l.bathrooms, l.building_type,
        coalesce(c.cohost_ids, []) AS cohost_ids, coalesce(cb.linked_ids, []) AS cohosted_by, r.listing_id IS NOT NULL AS cohosts_read,
        m.room, coalesce(m.address, x.registered_address) AS address
     FROM listings l
     LEFT JOIN (SELECT l.*, ${REGISTRATION_SQL} AS registration, ${LIVES_THERE_SQL} AS owner_lives_there FROM est_listings l) x USING (listing_id)
     LEFT JOIN (
        SELECT listing_id,
               list(dwelling_id ORDER BY dwelling_id) AS dwelling_ids,
               list_sort(list_distinct(flatten(list(d.owned_by)))) AS owned_by,
               string_agg(DISTINCT d.owner_name, '; ' ORDER BY d.owner_name) AS owner_name,
               CASE WHEN bool_and(d.owner_lives_there IN ('Owner lives here', 'Owner lives on the parcel')) THEN 'Owner lives there'
                    WHEN bool_and(d.owner_lives_there = 'Owner votes elsewhere') THEN 'Owner votes elsewhere' END AS owner_lives_there,
               -- A listing of several dwellings can have several owners, and then the officials would be shown as one owner's.
               CASE WHEN count(DISTINCT d.owner_name) = 1 THEN any_value(d.owner_officials) END AS owner_officials,
               CASE WHEN count(DISTINCT d.owner_name) = 1 THEN any_value(d.owner_official_roles) END AS owner_official_roles,
               CASE WHEN count(DISTINCT d.owner_name) = 1 THEN any_value(d.owner_official_kinds) END AS owner_official_kinds,
               any_value(room) AS room,
               string_agg(DISTINCT d.address, '; ' ORDER BY d.address) AS address
        FROM dwelling_listings JOIN dwelling_records d ON d.id = dwelling_id
        GROUP BY 1
     ) m USING (listing_id)
     LEFT JOIN (SELECT listing_id, max(active)::INTEGER AS host_listings
                FROM (SELECT listing_id, count(*) FILTER (WHERE is_active) OVER (PARTITION BY manager) AS active
                      FROM est_listing_managers JOIN est_listings USING (listing_id)) GROUP BY 1) g USING (listing_id)
     LEFT JOIN (SELECT listing_id, list(id ORDER BY cohost_no) AS cohost_ids FROM records_listing_hosts WHERE is_cohost GROUP BY 1) c ON c.listing_id = l.listing_id::VARCHAR
     LEFT JOIN (SELECT listing_id, list(DISTINCT linked_id ORDER BY linked_id) AS linked_ids
                FROM listing_cohosts JOIN name_links ON source = 'cohosts' AND record_key = host_profile_id::VARCHAR
                WHERE linked_id IS NOT NULL GROUP BY 1) cb USING (listing_id)
     LEFT JOIN (SELECT DISTINCT listing_id FROM airbnb_listing_observations WHERE cohosts IS NOT NULL) r USING (listing_id)
     WHERE l.valid_to IS NULL`,
  ],
  [
    'registration_records',
    `SELECT
        r.registration_id AS id,
        coalesce(r.registered_address, r.registration_id) AS label,
        r.is_active, r.status, r.community_council,
        coalesce(m.dwelling_ids, []) AS dwelling_ids,
        coalesce(l.listing_ids, []) AS listing_ids,
        r.parcel_id, r.business_name,
        coalesce(e.linked_ids, []) AS registered_by,
        r.issued_date, r.expires_date, r.submitted_date, r.license_id, r.status_url,
        r.geocoded_lng AS lng, r.geocoded_lat AS lat, m.room
     FROM registrations r
     LEFT JOIN (SELECT registration_id, list(dwelling_id ORDER BY dwelling_id) AS dwelling_ids, any_value(room) AS room FROM dwelling_registrations
                GROUP BY 1) m USING (registration_id)
     LEFT JOIN (SELECT registration_id, list(listing_id::VARCHAR ORDER BY listing_id) AS listing_ids
                FROM (SELECT registration_id, listing_id FROM listings WHERE registration_id IS NOT NULL AND valid_to IS NULL
                      UNION ALL SELECT registration_id, listing_id FROM listing_registration_matches) GROUP BY 1) l USING (registration_id)
     LEFT JOIN (SELECT record_key, list(DISTINCT linked_id ORDER BY linked_id) AS linked_ids FROM name_links
                WHERE source = 'registrations' AND linked_id IS NOT NULL GROUP BY 1) e ON e.record_key = r.registration_id`,
  ],
  [
    'records_parcels',
    `SELECT
        p.parcel_id AS id,
        -- Condos of one building can share an address, and then only the dwelling's has the unit.
        coalesce(CASE WHEN len(pd.dwelling_ids) = 1 AND pd.living_units = 1 THEN d.address END, p.parcel_address, p.parcel_id) AS label,
        p.community_council, p.parcel_type, pd.living_units,
        pd.dwelling_ids, pd.listed_whole, pd.dwellings_unidentified,
        -- Nobody lives on land without a dwelling, and a company lives nowhere.
        -- Nor is it said of someone whose address the voter list withholds.
        CASE WHEN e.confidential THEN NULL
             WHEN p.owner_name IS NULL THEN 'Owner not known'
             WHEN ${CLAIMED_AS_HOME} OR w.here THEN 'Owner lives there'
             WHEN pd.living_units > 0 AND w.elsewhere THEN 'Owner votes elsewhere'
             WHEN pd.living_units > 0 AND NOT regexp_matches(p.owner_name, '${COMPANY_WORDS}') THEN 'Owner may live elsewhere' END AS owner_lives_there,
        coalesce(r.registration_ids, []) AS registration_ids,
        p.owner_name, upper(trim(p.owner_state)) AS owner_state,
        coalesce(e.linked_ids, []) AS owned_by, coalesce(w.unlinked_people, []) AS owners_not_matched,
        coalesce(o.officials, []) AS owner_officials, coalesce(o.roles, []) AS owner_official_roles, coalesce(o.kinds, []) AS owner_official_kinds,
        coalesce(o.filing_ids, []) AS filing_ids,
        ${CLAIMED_AS_HOME} AS has_homeowner_exemption, p.land_use, p.zoning_district, p.appraised_total_value,
        p.owner_city, p.exemption_types_all, p.centroid_lon AS lng, p.centroid_lat AS lat
     FROM property_parcels p
     JOIN parcel_dwellings pd USING (parcel_id)
     LEFT JOIN ${OWNERS_VOTE} w USING (parcel_id)
     LEFT JOIN dwelling_records d ON d.id = pd.dwelling_ids[1]
     LEFT JOIN (SELECT parcel_id, list(registration_id ORDER BY registration_id) AS registration_ids FROM registrations
                WHERE parcel_id IS NOT NULL GROUP BY 1) r USING (parcel_id)
     LEFT JOIN (SELECT record_key, list(DISTINCT linked_id ORDER BY linked_id) AS linked_ids,
                       bool_or(linked_id IN (SELECT linked_id FROM linked_places WHERE confidential)) AS confidential FROM name_links
                WHERE source = 'property_parcels' AND linked_id IS NOT NULL GROUP BY 1) e ON e.record_key = p.parcel_id
     LEFT JOIN records_owner_officials o USING (parcel_id)`,
  ],
  [
    'records_hosts',
    `WITH accounts AS (
        SELECT host_id::VARCHAR AS id, coalesce(name, 'Host ' || host_id) AS label, is_active, false AS only_cohosts,
               hosting_started_year, about, first_seen_date, last_seen_date
        FROM hosts WHERE valid_to IS NULL
        UNION ALL
        SELECT id, coalesce(arg_max(name, read_date), 'Name not given'), bool_or(is_active), true, NULL, NULL, NULL, NULL
        FROM records_listing_hosts WHERE only_cohosts GROUP BY 1
     ),
     linked AS (
        SELECT record_key AS id, linked_id FROM name_links WHERE source = 'hosts' AND linked_id IS NOT NULL
        UNION
        SELECT c.id, n.linked_id FROM name_links n JOIN records_listing_hosts c ON c.host_profile_id = n.record_key
        WHERE n.source = 'cohosts' AND n.linked_id IS NOT NULL
     )
     SELECT
        h.id, h.label, h.is_active, h.only_cohosts,
        coalesce(l.active_listings, 0) + coalesce(c.active_listings, 0) AS active_listings,
        coalesce(l.listing_ids, []) AS listing_ids,
        coalesce(c.listing_ids, []) AS cohosted_listing_ids,
        coalesce(d.dwelling_ids, []) AS dwelling_ids,
        coalesce(e.linked_ids, []) AS hosted_by,
        h.hosting_started_year, h.about, h.first_seen_date, h.last_seen_date
     FROM accounts h
     ${(['l', 'c'] as const).map((alias) => `LEFT JOIN (SELECT id, count(*) FILTER (WHERE is_active)::INTEGER AS active_listings,
                       list(listing_id ORDER BY is_active DESC, listing_id::BIGINT) AS listing_ids
                FROM records_listing_hosts WHERE ${alias === 'c' ? '' : 'NOT '}is_cohost GROUP BY 1) ${alias} USING (id)`).join('\n     ')}
     LEFT JOIN (SELECT r.id, list(DISTINCT d.id ORDER BY d.id) AS dwelling_ids
                FROM (SELECT id, unnest(listing_ids) AS listing_id FROM dwelling_records) d JOIN records_listing_hosts r USING (listing_id) GROUP BY 1) d USING (id)
     LEFT JOIN (SELECT id, list(linked_id ORDER BY linked_id) AS linked_ids FROM linked GROUP BY 1) e USING (id)`,
  ],
  [
    'records_people_and_orgs',
    `WITH mentions AS (
        SELECT linked_id, source, record_key FROM name_links WHERE linked_id IS NOT NULL
     ),
     -- What each person or company is to each dwelling and active listing.
     links AS (
        SELECT id, str_status <> 'none' AS is_str, 'dwelling' AS type, 'owner' AS role, unnest(owned_by) AS linked_id FROM dwelling_records
        UNION ALL
        SELECT id, str_status <> 'none', 'dwelling', 'registrant', unnest(registered_by) FROM dwelling_records
        UNION ALL
        SELECT id, str_status <> 'none', 'dwelling', 'host', unnest(hosted_by) FROM dwelling_records
        UNION ALL
        SELECT id, true, 'listing', 'owner', unnest(owned_by) FROM listing_records WHERE is_active
        UNION ALL
        SELECT l.id, true, 'listing', 'host', m.linked_id FROM listing_records l
        JOIN mentions m ON m.source = 'hosts' AND m.record_key = l.host_id WHERE l.is_active
        UNION ALL
        SELECT id, true, 'listing', 'host', unnest(cohosted_by) FROM listing_records WHERE is_active
     ),
     linked AS (
        SELECT linked_id,
               count(DISTINCT id) FILTER (WHERE type = 'dwelling' AND is_str)::INTEGER AS dwellings,
               list(DISTINCT id ORDER BY id) FILTER (WHERE type = 'dwelling' AND role = 'owner') AS owned_dwelling_ids,
               list(DISTINCT id ORDER BY id) FILTER (WHERE type = 'dwelling' AND role = 'host') AS hosted_dwelling_ids,
               list(DISTINCT id ORDER BY id) FILTER (WHERE type = 'listing' AND role = 'owner') AS owned_listing_ids,
               list(DISTINCT id ORDER BY id) FILTER (WHERE type = 'listing' AND role = 'host') AS hosted_listing_ids
        FROM links GROUP BY 1
     ),
     -- What each person or company is to another: one role each, the closest to owning it.
     roles AS (
        SELECT r.linked_id AS person_id, r.org_id AS company_id, m.name AS person, m.kind = 'person' AS is_person, c.name AS company,
               arg_min(${ROLE}, ${ROLE_RANK}) AS role, arg_min(coalesce(r.note, ''), ${ROLE_RANK}) AS note
        FROM org_relations r JOIN people_and_orgs m ON m.linked_id = r.linked_id JOIN people_and_orgs c ON c.linked_id = r.org_id
        GROUP BY ALL
     ),
     behind AS (
        SELECT company_id AS linked_id, ${(['owner', 'trustee', 'manager'] as const).map((role) => `
               list(person_id ORDER BY is_person DESC, person, person_id) FILTER (WHERE role = '${role}') AS ${role}_ids,
               list(note ORDER BY is_person DESC, person, person_id) FILTER (WHERE role = '${role}') AS ${role}_notes`).join(',')}
        FROM roles GROUP BY 1
     ),
     held AS (
        SELECT person_id AS linked_id, ${(['owner', 'trustee', 'manager'] as const).map((role) => `
               list(company_id ORDER BY company, company_id) FILTER (WHERE role = '${role}') AS ${role}_of_ids,
               list(note ORDER BY company, company_id) FILTER (WHERE role = '${role}') AS ${role}_of_notes`).join(',')}
        FROM roles GROUP BY 1
     ),
     connected AS (
        SELECT linked_id, list(other_id ORDER BY other, other_id) AS connected_ids, list(note ORDER BY other, other_id) AS connected_notes
        FROM (SELECT company_id AS linked_id, person_id AS other_id, person AS other, note FROM roles WHERE role = 'connected'
              UNION ALL
              SELECT person_id, company_id, company, note FROM roles WHERE role = 'connected')
        GROUP BY 1
     ),
     parcels AS (
        SELECT linked_id, list(DISTINCT coalesce(p.community_council, 'Outside every council')) FILTER (WHERE ${CLAIMED_AS_HOME}) AS primary_residence_in
        FROM (SELECT DISTINCT linked_id, record_key FROM mentions WHERE source = 'property_parcels') m JOIN property_parcels p ON p.parcel_id = m.record_key
        GROUP BY 1
     ),
     places AS (
        SELECT linked_id, ${Object.entries(PLACES).map(([key, basis]) => `
               list(DISTINCT coalesce(community_council, place)) FILTER (WHERE basis = '${basis}' AND place IS NOT NULL) AS ${key}`).join(',')},
               bool_or(confidential) AS residence_confidential
        FROM linked_places GROUP BY 1
     ),
     voters AS (SELECT person_id AS linked_id, [voter_id] AS voter_ids FROM person_voters),
     filings AS (SELECT org_id AS linked_id, [entity_number] AS filing_ids FROM org_filings),
     accounts AS (SELECT linked_id, list(id ORDER BY id) AS host_ids FROM (SELECT id, unnest(hosted_by) AS linked_id FROM records_hosts) GROUP BY 1)
     SELECT
        e.linked_id AS id,
        e.name AS label,
        e.kind,
        ${['owner', 'trustee', 'manager'].flatMap((role) => [`b.${role}_ids`, `b.${role}_notes`, `h.${role}_of_ids`, `h.${role}_of_notes`]).map(listOrEmpty).join(', ')},
        ${['c.connected_ids', 'c.connected_notes', 'f.filing_ids', 'v.voter_ids', 'a.host_ids'].map(listOrEmpty).join(', ')},
        ${['votes_in', 'voter_mail_in'].map((key) => `p.${key}[1] AS ${key}`).join(', ')},
        ${['p.owner_mail_in', 'p.office_in', 'p.license_mail_in'].map(listOrEmpty).join(', ')},
        -- Someone whose address the voter list withholds has asked that it not be given out.
        CASE WHEN p.residence_confidential THEN ['Withheld'] ELSE coalesce(o.primary_residence_in, []) END AS primary_residence_in,
        coalesce(p.residence_confidential, false) AS residence_confidential,
        coalesce(k.dwellings, 0) AS dwellings,
        coalesce(k.owned_dwelling_ids, []) AS owned_dwelling_ids,
        coalesce(k.hosted_dwelling_ids, []) AS hosted_dwelling_ids,
        coalesce(k.owned_listing_ids, []) AS owned_listing_ids,
        coalesce(k.hosted_listing_ids, []) AS hosted_listing_ids,
        coalesce(list(DISTINCT m.record_key ORDER BY m.record_key) FILTER (WHERE m.source = 'property_parcels'), []) AS parcel_ids,
        coalesce(list(DISTINCT m.record_key ORDER BY m.record_key) FILTER (WHERE m.source = 'registrations'), []) AS registration_ids,
        e.mail_outside_alaska,
        -- A voter's note is how a reviewer knows them for that voter, which the evidence says.
        CASE WHEN v.linked_id IS NULL THEN e.note END AS note
     FROM people_and_orgs e
     LEFT JOIN mentions m USING (linked_id)
     LEFT JOIN linked k USING (linked_id)
     LEFT JOIN behind b USING (linked_id)
     LEFT JOIN held h USING (linked_id)
     LEFT JOIN connected c USING (linked_id)
     LEFT JOIN places p USING (linked_id)
     LEFT JOIN parcels o USING (linked_id)
     LEFT JOIN filings f USING (linked_id)
     LEFT JOIN voters v USING (linked_id)
     LEFT JOIN accounts a USING (linked_id)
     -- One a reviewer recorded and then linked nothing to is left out.
     WHERE m.linked_id IS NOT NULL OR v.linked_id IS NOT NULL
        OR e.linked_id IN (SELECT linked_id FROM org_relations UNION ALL SELECT org_id FROM org_relations)
     GROUP BY ALL`,
  ],
  ['records_people', `SELECT * FROM records_people_and_orgs WHERE kind = 'person'`],
  ['records_companies', `SELECT * FROM records_people_and_orgs WHERE kind <> 'person'`],
  // Only voters matched to a person here, and where they are only as `linked_places` says it.
  [
    'records_voters',
    `SELECT v.voter_id AS id, v.voter_name AS label, [v.person_id] AS linked_ids, e.votes_in, e.voter_mail_in, e.residence_confidential, v.registration_date, v.list_date
     FROM person_voters v JOIN records_people_and_orgs e ON e.id = v.person_id`,
  ],
  // The State's filings behind a parcel's owner, a person or company, or what a reviewer cites.
  [
    'records_filings',
    `WITH cited AS (
        SELECT linked_id, org_id, regexp_extract(note, 'state (?:entity|filing) ([0-9]+[A-Z]?)', 1) AS entity_number FROM org_relations
     ),
     owned AS (SELECT entity_number, list(DISTINCT parcel_id ORDER BY parcel_id) AS parcel_ids FROM parcel_owner_officials GROUP BY 1),
     companies AS (SELECT entity_number, [org_id] AS linked_ids FROM org_filings),
     people AS (SELECT entity_number, list(DISTINCT linked_id ORDER BY linked_id) AS official_ids FROM cited WHERE entity_number <> '' GROUP BY 1),
     named AS (
        SELECT parent_entity_number AS entity_number, trim(concat_ws(' ', official_first_name, official_last_or_entity_name)) AS name,
               string_agg(DISTINCT official_title, ', ' ORDER BY official_title) AS titles
        FROM state_entity_officials GROUP BY 1, 2
     ),
     officials AS (SELECT entity_number, list(name ORDER BY titles = 'Registered Agent', name) AS officials, list(titles ORDER BY titles = 'Registered Agent', name) AS official_titles FROM named GROUP BY 1)
     SELECT s.entity_number AS id, s.legal_name AS label, s.entity_type, s.status, s.ak_formed_date AS formed_date, s.home_state, s.home_country,
            ${filedAddress('physical')} AS physical_address, ${filedAddress('mailing')} AS mailing_address,
            coalesce(o.officials, []) AS officials, coalesce(o.official_titles, []) AS official_titles,
            coalesce(c.linked_ids, []) AS linked_ids, coalesce(p.official_ids, []) AS official_ids, coalesce(w.parcel_ids, []) AS parcel_ids,
            s.scrape_date AS read_date
     FROM state_entities s
     LEFT JOIN owned w USING (entity_number)
     LEFT JOIN companies c USING (entity_number)
     LEFT JOIN people p USING (entity_number)
     LEFT JOIN officials o USING (entity_number)
     WHERE w.entity_number IS NOT NULL OR c.entity_number IS NOT NULL OR p.entity_number IS NOT NULL`,
  ],
  // Why each name in a source, and each voter, is taken for the person or company it is linked to: the reviewed fact that links it, or the rule.
  // A co-host's key is the id of their host record.
  [
    'records_evidence',
    `WITH named AS (
        SELECT source, record_key, name, name_key, address_key, unnest(linked_ids) AS linked_id FROM name_mentions_resolved WHERE len(linked_ids) > 0
     ),
     evidence AS (
     SELECT n.source, n.record_key, n.linked_id, n.name, d.note, d.decided_by, d.decided_on
     FROM named n
     JOIN name_facts d ON d.name_key = n.name_key AND d.linked_id = n.linked_id AND d.address_key IN (n.address_key, '') AND d.verdict <> 'is_not'
     -- A fact about the name at its address counts before one about the name anywhere.
     QUALIFY row_number() OVER (PARTITION BY n.source, n.record_key, n.name, n.linked_id ORDER BY d.address_key = '') = 1
     UNION ALL
     SELECT source, record_key, linked_id, name,
            CASE rule WHEN 'one_filing' THEN 'It is the only company at the State with this name.'
                      WHEN 'one_voter' THEN 'They are the only voter with this name and an address that agrees.'
                      WHEN 'each_voter' THEN 'Each person this name lists is the only voter with their name and an address that agrees.'
                      WHEN 'only_voter' THEN 'They are the only voter in Alaska with this name, and a host of the listing has their first name.'
                      WHEN 'owner_registered' THEN 'They own the parcel registered, and the registrant is their name or the name they trade under at the State.'
                      WHEN 'host_first_name' THEN 'They are the only person with this first name, or a nickname of it, behind the listings.' END,
            NULL, NULL
     FROM name_links WHERE NOT starts_with(rule, 'reviewed')
     UNION ALL
     SELECT 'state_voters', v.voter_id, v.person_id, v.voter_name, p.note, p.decided_by, p.decided_on
     FROM person_voters v LEFT JOIN curated_people p USING (person_id)
     )
     SELECT e.* REPLACE (coalesce(c.id, e.record_key) AS record_key)
     FROM evidence e
     LEFT JOIN (SELECT DISTINCT host_profile_id, id FROM records_listing_hosts WHERE is_cohost) c ON e.source = 'cohosts' AND c.host_profile_id = e.record_key`,
  ],
  // Each pair of records a source or a reviewer links directly, once, and what the link rests on (`Proof.tsx`).
  [
    'records_links',
    `SELECT 'listing' AS a_type, l.id AS a_id, 'registration' AS b_type, l.registration_id AS b_id,
            'shows_number' AS basis, NULL::VARCHAR AS detail, NULL::VARCHAR AS note, NULL::VARCHAR AS decided_by, NULL::DATE AS decided_on
     FROM listing_records l SEMI JOIN registration_records r ON r.id = l.registration_id
     UNION ALL
     SELECT 'listing', listing_id::VARCHAR, 'registration', registration_id, 'matched_registration', NULL, note, decided_by, decided_on
     FROM listing_registration_matches
     UNION ALL
     SELECT 'listing', id, 'host', host_id, 'names_host', NULL, NULL, NULL, NULL FROM listing_records WHERE host_id IS NOT NULL
     UNION ALL
     SELECT 'listing', listing_id, 'host', id, 'names_cohost', NULL, NULL, NULL, NULL FROM records_listing_hosts WHERE is_cohost
     UNION ALL
     SELECT source, source_id, 'dwelling', dwelling_id,
            CASE WHEN rule = 'combo' AND count(*) OVER (PARTITION BY source, source_id) = 1 THEN 'same_dwelling' ELSE rule END, evidence, note, decided_by, decided_on
     FROM dwelling_links WHERE source <> 'parcel'
     UNION ALL
     SELECT 'dwelling', d.id, 'parcel', d.parcel_id,
            CASE WHEN d.id = 'dwlparcel' || d.parcel_id AND d.parcel_living_units = 1 AND NOT coalesce(m.on_parcel, false) THEN 'one_unit'
                 WHEN r.ids IS NOT NULL THEN 'licensed_parcel'
                 WHEN m.id IS NOT NULL THEN 'reviewed_parcel'
                 ELSE 'addressed_parcel' END AS basis,
            to_json({registration_ids: coalesce(r.ids, d.registration_ids)})::VARCHAR,
            CASE WHEN basis = 'reviewed_parcel' THEN m.note END,
            CASE WHEN basis = 'reviewed_parcel' THEN m.decided_by END,
            CASE WHEN basis = 'reviewed_parcel' THEN m.decided_on END
     FROM dwelling_records d
     LEFT JOIN (SELECT dwelling_id AS id, bool_or(source = 'parcel') AS on_parcel,
                       min_by(note, (source, source_id)) AS note, min_by(decided_by, (source, source_id)) AS decided_by, min_by(decided_on, (source, source_id)) AS decided_on
                FROM dwelling_links WHERE rule = 'reviewed' GROUP BY 1) m ON m.id = d.id
     LEFT JOIN (SELECT d.id, list(r.id ORDER BY r.is_active DESC, r.id) AS ids
                FROM dwelling_records d JOIN registration_records r ON r.parcel_id = d.parcel_id AND list_contains(d.registration_ids, r.id) GROUP BY 1) r ON r.id = d.id
     WHERE d.parcel_id IS NOT NULL
     UNION ALL
     SELECT 'registration', id, 'parcel', parcel_id, 'license', NULL, NULL, NULL, NULL FROM registration_records WHERE parcel_id IS NOT NULL
     UNION ALL
     SELECT 'person_or_org', linked_id, CASE source WHEN 'property_parcels' THEN 'parcel' WHEN 'registrations' THEN 'registration' WHEN 'state_voters' THEN 'voter' ELSE 'host' END, record_key,
            'name', name, coalesce(note, ''), decided_by, decided_on
     FROM records_evidence
     -- A co-host who is also a host has the same reason under both.
     WHERE source IN ('property_parcels', 'registrations', 'hosts', 'state_voters') OR (source = 'cohosts' AND starts_with(record_key, 'profile'))
     UNION ALL
     SELECT 'person_or_org', linked_id, 'person_or_org', org_id, relation, NULL, coalesce(note, ''), decided_by, decided_on FROM org_relations
     UNION ALL
     SELECT 'person_or_org', org_id, 'filing', entity_number, 'filing_name', NULL, NULL, NULL, NULL FROM org_filings
     UNION ALL
     SELECT 'person_or_org', r.linked_id, 'filing', f.id, 'named_on', NULL, r.note, r.decided_by, r.decided_on
     FROM org_relations r JOIN records_filings f ON f.id = regexp_extract(r.note, 'state (?:entity|filing) ([0-9]+[A-Z]?)', 1)
     UNION ALL
     SELECT DISTINCT 'filing', entity_number, 'parcel', parcel_id, 'owner_name', NULL, NULL, NULL, NULL::DATE FROM parcel_owner_officials`,
  ],
  // Where the map draws each dwelling, registration and listing. Those at one
  // spot, such as a fourplex's, are set out around it in rings, so that up
  // close each can be seen and clicked. Those rented to visitors now come first,
  // nearest the middle. A listing whose place is only roughly known is left where Airbnb puts it.
  [
    'records_spots',
    `WITH located AS (
        SELECT 'dwelling' AS type, id, near_lng AS lng, near_lat AS lat, CASE WHEN str_status <> 'none' THEN 1 ELSE 4 END AS rank FROM dwelling_records
        UNION ALL
        SELECT 'registration', id, lng, lat, CASE WHEN is_active THEN 2 ELSE 5 END FROM registration_records
        UNION ALL
        SELECT 'listing', id, lng, lat, CASE WHEN is_active THEN 3 ELSE 6 END FROM listing_records WHERE NOT location_is_approximate
     ),
     numbered AS (
        SELECT *, row_number() OVER spot - 1 AS n, count(*) OVER (PARTITION BY round(lng, 6), round(lat, 6)) AS size
        FROM located WHERE lng IS NOT NULL AND lat IS NOT NULL
        WINDOW spot AS (PARTITION BY round(lng, 6), round(lat, 6) ORDER BY rank, id)
     ),
     -- One in the middle, then rings of 6, 12, 18 and so on.
     ringed AS (
        SELECT *, ceil((sqrt(12 * n + 9) - 3) / 6) AS ring, ceil((sqrt(12 * (size - 1) + 9) - 3) / 6) AS rings FROM numbered
     ),
     placed AS (
        SELECT *, least(${SPREAD_METERS}, ${SPREAD_WITHIN_METERS} / greatest(rings, 1)) * ring / 111320 AS distance,
               -- The last ring's are spread evenly around it.
               2 * pi() * (n - 1 - 3 * ring * (ring - 1)) / least(6 * ring, size - 1 - 3 * ring * (ring - 1)) AS angle
        FROM ringed
     )
     SELECT type, id, CASE WHEN n = 0 THEN lng ELSE lng + distance * sin(angle) / cos(radians(lat)) END AS lng,
            CASE WHEN n = 0 THEN lat ELSE lat + distance * cos(angle) END AS lat
     FROM placed`,
  ],
  // The dwelling and parcel each dwelling, listing and registration is in, for the profiles' "Also at" sections (`Linked.tsx`).
  // A listing that rents several dwellings together is in no one of them, only on their parcel.
  [
    'records_places',
    `SELECT 'dwelling' AS type, id, id AS dwelling_id, parcel_id FROM dwelling_records
     UNION ALL
     SELECT 'listing', l.id, CASE WHEN len(l.dwelling_ids) = 1 THEN l.dwelling_ids[1] END, d.parcel_id
     FROM listing_records l
     LEFT JOIN dwelling_records d ON d.id = l.dwelling_ids[1]
     UNION ALL
     SELECT 'registration', r.id, r.dwelling_ids[1], coalesce(d.parcel_id, r.parcel_id)
     FROM registration_records r
     LEFT JOIN dwelling_records d ON d.id = r.dwelling_ids[1]`,
  ],
];

/**
 * Each type's rows of `records_labels`: what a badge linking to the record says (`labels.ts`), people and companies as one type.
 * A host, a filing and a voter record each stand for a person or company, who is their one kind of member and has no role.
 */
const LABELS: Record<Exclude<LinkTarget, 'person' | 'company'>, string> = {
  dwelling: `label AS badge, CASE WHEN bedrooms = 0 THEN 'studio' WHEN bedrooms > 0 THEN bedrooms || ' bd' WHEN unit_unknown THEN 'unit not known' END AS detail, true AS active, NULL AS kind, [] AS members, [] AS member_roles, [] AS member_notes FROM dwelling_records`,
  listing: `label AS badge, CASE WHEN bedrooms = 'Studio' THEN 'studio' ELSE regexp_extract(bedrooms, '^\\d+') || ' bd' END AS detail,
            is_active AS active, NULL AS kind, [] AS members, [] AS member_roles, [] AS member_notes FROM listing_records`,
  registration: `id AS badge, NULL AS detail, is_active AS active, NULL AS kind, [] AS members, [] AS member_roles, [] AS member_notes FROM registration_records`,
  parcel: `label AS badge, CASE WHEN living_units > 1 THEN living_units || ' units' END AS detail, true AS active, NULL AS kind, [] AS members, [] AS member_roles, [] AS member_notes FROM records_parcels`,
  host: `label AS badge, active_listings || CASE active_listings WHEN 1 THEN ' listing' ELSE ' listings' END AS detail, is_active AS active, NULL AS kind, hosted_by AS members, [] AS member_roles, [] AS member_notes FROM records_hosts`,
  person_or_org: `label AS badge, NULL AS detail, true AS active, kind, owner_ids || trustee_ids || manager_ids AS members,
           [('owner') FOR x IN owner_ids] || [('trustee') FOR x IN trustee_ids] || [('manager') FOR x IN manager_ids] AS member_roles,
           owner_notes || trustee_notes || manager_notes AS member_notes FROM records_people_and_orgs`,
  filing: `label AS badge, id AS detail, true AS active, NULL AS kind, linked_ids AS members, [] AS member_roles, [] AS member_notes FROM records_filings`,
  voter: `label AS badge, NULL AS detail, true AS active, NULL AS kind, linked_ids AS members, [] AS member_roles, [] AS member_notes FROM records_voters`,
};

/**
 * Readies the main schema for the explorer, reports and record dialogs, after
 * `prepareNames`: the dwelling views, one table per record type, and
 * `records_labels`, what a badge says of every record.
 */
export async function prepareRecords(db: SiteDatabase, assumptions: Assumptions): Promise<void> {
  await rebind(db, DWELLING_VIEWS, MATERIALIZED);
  for (const [name, sql] of RECORD_TABLES) await db.createTable(name, `CREATE OR REPLACE TABLE ${name} AS ${sql}`);
  await db.createTable(
    'records_registrations',
    `CREATE OR REPLACE TABLE records_registrations AS SELECT r.* REPLACE (s.lng AS lng, s.lat AS lat) FROM registration_records r LEFT JOIN records_spots s ON s.type = 'registration' AND s.id = r.id`,
  );
  // Condo units share their lot's outline, so the map draws it once. A lot is
  // named by the first of its parcels.
  await db.createTable('parcel_lots', `CREATE OR REPLACE TABLE parcel_lots AS SELECT parcel_id, min(parcel_id) OVER (PARTITION BY geom) AS lot FROM parcel_shapes`);
  await db.createTable(
    'records_labels',
    `CREATE OR REPLACE TABLE records_labels AS ` +
      Object.entries(LABELS)
        .map(([type, rest]) => `SELECT '${type}' AS type, id, label, ${rest}`)
        .join(' UNION ALL '),
  );
  await buildRecordEstimates(db, assumptions);
}

/**
 * What each listing and dwelling is estimated to have earned in the last
 * month that is over for every listing, and `records_listings` and
 * `records_dwellings`, which put it beside their other columns.
 *
 * Listings of a whole dwelling share its nights, so a dwelling takes the one
 * that earned most. Listings of its rooms add up. A listing that rents it
 * together with other dwellings counts for none of them. A month the host
 * closed whole has no estimate: earning nothing would say nobody came.
 */
function estimateStatements({ model }: Assumptions): string[] {
  const { revenue, booked, occupancy, offered } = MODEL_COLUMNS[model];
  return [
    `CREATE OR REPLACE TABLE listing_estimates AS
     SELECT listing_id::VARCHAR AS id, CASE WHEN ${offered} > 0 THEN round(${revenue}) END AS revenue, round(100 * ${occupancy}) AS occupancy, round(nightly_rate) AS nightly_price,
            nights::INTEGER AS calendar_nights, ${booked} AS nights_booked,
            ${offered}::INTEGER AS nights_offered
     FROM est_listing_months WHERE month = ${LAST_MONTH_SQL}`,
    dwellingUseStatement(bookedNightCol(model)),
    `CREATE OR REPLACE TABLE dwelling_estimates AS
     WITH parts AS (
        SELECT d.id AS dwelling_id, l.listing_kind = 'Room' AS is_room, e.*
        FROM (SELECT id, unnest(listing_ids[:listings_of_it_alone]) AS listing_id FROM dwelling_records) d
        JOIN listing_records l ON l.id = d.listing_id
        JOIN listing_estimates e ON e.id = d.listing_id
     ),
     ways AS (
        SELECT dwelling_id, id AS estimate_listing_id, revenue, nightly_price, calendar_nights, nights_booked, nights_offered FROM parts WHERE NOT is_room
        UNION ALL
        SELECT dwelling_id, arg_max(id, coalesce(revenue, 0)), sum(revenue), round(avg(nightly_price)), sum(calendar_nights)::INTEGER, sum(nights_booked), sum(nights_offered)::INTEGER
        FROM parts WHERE is_room GROUP BY 1
     )
     SELECT *, round(100 * nights_booked / nullif(nights_offered, 0)) AS occupancy
     FROM ways
     QUALIFY row_number() OVER (PARTITION BY dwelling_id ORDER BY revenue DESC NULLS LAST, nights_booked DESC, estimate_listing_id) = 1`,
    `CREATE OR REPLACE VIEW records_listings AS SELECT r.* REPLACE (coalesce(s.lng, r.lng) AS lng, coalesce(s.lat, r.lat) AS lat), e.* EXCLUDE (id), CASE WHEN r.is_active THEN coalesce(u.status, 'Too new to say') END AS status FROM listing_records r LEFT JOIN records_spots s ON s.type = 'listing' AND s.id = r.id LEFT JOIN listing_estimates e ON e.id = r.id LEFT JOIN est_listing_use u ON u.listing_id::VARCHAR = r.id`,
    `CREATE OR REPLACE VIEW records_dwellings AS SELECT r.* EXCLUDE (near_lng, near_lat), s.lng, s.lat, e.* EXCLUDE (dwelling_id), u.* EXCLUDE (dwelling_id) FROM dwelling_records r LEFT JOIN records_spots s ON s.type = 'dwelling' AND s.id = r.id LEFT JOIN dwelling_estimates e ON e.dwelling_id = r.id LEFT JOIN dwelling_use u ON u.dwelling_id = r.id`,
  ];
}

/** Brings the records' estimates up to date with `est_listing_months`. */
export async function buildRecordEstimates(db: SiteDatabase, assumptions: Assumptions): Promise<void> {
  for (const sql of estimateStatements(assumptions)) await db.run(sql);
}
