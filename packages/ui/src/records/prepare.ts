import type { DuckDbConnector } from '@sqlrooms/duckdb';

import { LIVES_THERE_SQL, REGISTRATION_SQL } from '../model/listings';
import { createTable, materialize } from '../lib/keptTables';
import { ensureEntities } from '../linkage/prepare';
import type { RecordType } from './types';

const ATTACHED_SCHEMA = 'str';

/**
 * The dwelling views of the attached database, in dependency order. Each is
 * recreated in the main schema from its own SQL, so it reads the entity
 * tables `ensureEntities` computed; those in MATERIALIZED are then kept as
 * tables.
 */
const DWELLING_VIEWS = [
  'registration_addresses',
  'parcel_addresses',
  'listing_components',
  'dwelling_identities',
  'dwelling_merge_targets',
  'dwelling_decisions',
  'dwelling_members',
  'dwellings',
  'dwelling_redirects',
  'parcel_dwellings',
  'council_housing',
  'dwelling_conflicts',
  'dwelling_history',
];

const MATERIALIZED = new Set(['registration_addresses', 'listing_components', 'dwelling_members', 'dwellings', 'parcel_dwellings', 'dwelling_conflicts']);

/**
 * One table per record type, with `id`, `label` and the columns of `types.ts`,
 * then `records_places`, which nests them.
 * Every id is VARCHAR. `listings` and `hosts` hold a row per version; the
 * current one has no `valid_to`.
 */
export const RECORD_TABLES: [name: string, sql: string][] = [
  [
    'records_dwellings',
    `SELECT
        d.dwelling_id AS id,
        coalesce(d.address, 'Listing: ' || l.name, 'Covered by listing ' || d.covering_listing_ids[1]::VARCHAR, d.dwelling_id) AS label,
        d.* EXCLUDE (dwelling_id, address, listing_ids, covering_listing_ids, host_ids)
            -- The view says false when no owner is known; here that is empty, so shares leave it out.
            REPLACE (CASE WHEN d.owner_name IS NOT NULL THEN d.owner_mail_outside_alaska END AS owner_mail_outside_alaska,
                     CASE WHEN d.owner_name IS NOT NULL THEN d.has_homeowner_exemption END AS has_homeowner_exemption),
        [x::VARCHAR FOR x IN d.listing_ids] AS listing_ids,
        [x::VARCHAR FOR x IN d.covering_listing_ids] AS covering_listing_ids,
        [x::VARCHAR FOR x IN d.host_ids] AS host_ids,
        coalesce(c.conflicts, []) AS conflicts
     FROM dwellings d
     LEFT JOIN listings l ON l.listing_id = d.listing_ids[1] AND l.valid_to IS NULL
     LEFT JOIN (SELECT dwelling_id, list(DISTINCT kind ORDER BY kind) AS conflicts FROM dwelling_conflicts GROUP BY 1) c USING (dwelling_id)`,
  ],
  [
    'records_listings',
    `SELECT
        l.listing_id::VARCHAR AS id,
        coalesce(l.name, 'Listing ' || l.listing_id) AS label,
        l.is_active, x.listing_kind, l.bedrooms, x.community_council, x.registration,
        round(mo.revenue) AS revenue, round(100 * mo.occupancy) AS occupancy, round(mo.nightly_rate) AS nightly_price,
        coalesce(m.dwelling_ids, []) AS dwelling_ids,
        coalesce(m.covers_dwelling_ids, []) AS covers_dwelling_ids,
        coalesce(m.owner_entity_ids, []) AS owner_entity_ids, x.owner_name,
        mo.nights::INTEGER AS calendar_nights, (mo.nights_available + mo.nights_booked)::INTEGER AS nights_offered,
        l.registration_id, l.host_id::VARCHAR AS host_id, x.owner_kind, x.owner_mailing, x.owner_lives_there,
        (count(*) FILTER (WHERE l.is_active) OVER (PARTITION BY l.host_id))::INTEGER AS host_listings,
        l.first_seen_date, l.last_seen_date, l.url,
        x.lng, x.lat, l.location_is_exact, l.guest_capacity, l.beds, l.bathrooms, l.building_type
     FROM listings l
     LEFT JOIN (SELECT l.*, ${REGISTRATION_SQL} AS registration, ${LIVES_THERE_SQL} AS owner_lives_there FROM est_listings l) x USING (listing_id)
     -- The last month that is over for every listing.
     LEFT JOIN est_listing_months mo ON mo.listing_id = l.listing_id
          AND mo.month = (SELECT max(month) FROM (SELECT month FROM est_listing_months GROUP BY month HAVING bool_and(is_past)))
     LEFT JOIN (
        SELECT source_id,
               list(dwelling_id ORDER BY dwelling_id) FILTER (WHERE relation = 'is') AS dwelling_ids,
               list(dwelling_id ORDER BY dwelling_id) FILTER (WHERE relation = 'covers') AS covers_dwelling_ids,
               list_sort(list_distinct(flatten(list(d.owner_entity_ids)))) AS owner_entity_ids
        FROM dwelling_members JOIN records_dwellings d ON d.id = dwelling_id
        WHERE source = 'listing' GROUP BY 1
     ) m ON m.source_id = l.listing_id::VARCHAR
     WHERE l.valid_to IS NULL`,
  ],
  [
    'records_registrations',
    `SELECT
        r.registration_id AS id,
        coalesce(r.registered_address, r.registration_id) AS label,
        r.is_active, r.status, r.community_council,
        coalesce(m.dwelling_ids, []) AS dwelling_ids,
        coalesce(l.listing_ids, []) AS listing_ids,
        r.parcel_id, r.business_name,
        coalesce(e.entity_ids, []) AS registrant_entity_ids,
        r.issued_date, r.expires_date, r.submitted_date, r.license_id, r.status_url,
        r.geocoded_lng AS lng, r.geocoded_lat AS lat
     FROM registrations r
     LEFT JOIN (SELECT source_id, list(dwelling_id ORDER BY dwelling_id) AS dwelling_ids FROM dwelling_members
                WHERE source = 'registration' AND relation = 'is' GROUP BY 1) m ON m.source_id = r.registration_id
     LEFT JOIN (SELECT registration_id, list(listing_id::VARCHAR ORDER BY listing_id) AS listing_ids FROM listings
                WHERE registration_id IS NOT NULL AND valid_to IS NULL GROUP BY 1) l USING (registration_id)
     LEFT JOIN (SELECT record_key, list(DISTINCT entity_id ORDER BY entity_id) AS entity_ids FROM entity_mention_links
                WHERE source = 'registrations' AND entity_id IS NOT NULL GROUP BY 1) e ON e.record_key = r.registration_id`,
  ],
  [
    'records_parcels',
    `SELECT
        p.parcel_id AS id,
        coalesce(p.parcel_address, p.parcel_id) AS label,
        p.community_council, p.parcel_type, p.total_living_units AS living_units,
        pd.dwelling_ids, pd.listed_whole, pd.dwellings_unidentified,
        coalesce(r.registration_ids, []) AS registration_ids,
        p.owner_name, upper(trim(p.owner_state)) AS owner_state,
        coalesce(e.entity_ids, []) AS owner_entity_ids,
        pd.has_homeowner_exemption, p.land_use, p.zoning_district, p.appraised_total_value,
        p.owner_address, p.owner_city, p.owner_zip, p.exemption_types_all, p.centroid_lon AS lng, p.centroid_lat AS lat
     FROM property_parcels p
     JOIN parcel_dwellings pd USING (parcel_id)
     LEFT JOIN (SELECT parcel_id, list(registration_id ORDER BY registration_id) AS registration_ids FROM registrations
                WHERE parcel_id IS NOT NULL GROUP BY 1) r USING (parcel_id)
     LEFT JOIN (SELECT record_key, list(DISTINCT entity_id ORDER BY entity_id) AS entity_ids FROM entity_mention_links
                WHERE source = 'property_parcels' AND entity_id IS NOT NULL GROUP BY 1) e ON e.record_key = p.parcel_id`,
  ],
  [
    'records_hosts',
    `SELECT
        h.host_id::VARCHAR AS id,
        coalesce(h.name, 'Host ' || h.host_id) AS label,
        h.is_active,
        coalesce(l.active_listings, 0) AS active_listings,
        coalesce(l.listing_ids, []) AS listing_ids,
        coalesce(d.dwelling_ids, []) AS dwelling_ids,
        coalesce(e.entity_ids, []) AS host_entity_ids,
        h.hosting_started_year, h.about, h.first_seen_date, h.last_seen_date
     FROM hosts h
     LEFT JOIN (SELECT host_id, count(*) FILTER (WHERE is_active)::INTEGER AS active_listings,
                       list(listing_id::VARCHAR ORDER BY is_active DESC, listing_id) AS listing_ids
                FROM listings WHERE valid_to IS NULL GROUP BY 1) l USING (host_id)
     LEFT JOIN (SELECT h.host_id, list(DISTINCT d.id ORDER BY d.id) AS dwelling_ids
                FROM records_dwellings d, unnest(d.host_ids) AS h(host_id) GROUP BY 1) d ON d.host_id = h.host_id::VARCHAR
     LEFT JOIN (SELECT record_key, list(DISTINCT entity_id ORDER BY entity_id) AS entity_ids FROM entity_mention_links
                WHERE source = 'hosts' AND entity_id IS NOT NULL GROUP BY 1) e ON e.record_key = h.host_id::VARCHAR
     WHERE h.valid_to IS NULL`,
  ],
  [
    'records_entities',
    `WITH mentions AS (
        SELECT entity_id, source, record_key FROM entity_mention_links WHERE entity_id IS NOT NULL
     ),
     -- What each entity is to each dwelling and active listing.
     links AS (
        SELECT id, str_status <> 'none' AS is_str, 'dwelling' AS type, 'owner' AS role, unnest(owner_entity_ids) AS entity_id FROM records_dwellings
        UNION ALL
        SELECT id, str_status <> 'none', 'dwelling', 'registrant', unnest(registrant_entity_ids) FROM records_dwellings
        UNION ALL
        SELECT id, str_status <> 'none', 'dwelling', 'host', unnest(host_entity_ids) FROM records_dwellings
        UNION ALL
        SELECT id, true, 'listing', 'owner', unnest(owner_entity_ids) FROM records_listings WHERE is_active
        UNION ALL
        SELECT l.id, true, 'listing', 'host', m.entity_id FROM records_listings l
        JOIN mentions m ON m.source = 'hosts' AND m.record_key = l.host_id WHERE l.is_active
     ),
     linked AS (
        SELECT entity_id,
               count(DISTINCT id) FILTER (WHERE type = 'dwelling' AND is_str)::INTEGER AS dwellings,
               list(DISTINCT id ORDER BY id) FILTER (WHERE type = 'dwelling' AND role = 'owner') AS owned_dwelling_ids,
               list(DISTINCT id ORDER BY id) FILTER (WHERE type = 'dwelling' AND role = 'host') AS hosted_dwelling_ids,
               list(DISTINCT id ORDER BY id) FILTER (WHERE type = 'listing' AND role = 'owner') AS owned_listing_ids,
               list(DISTINCT id ORDER BY id) FILTER (WHERE type = 'listing' AND role = 'host') AS hosted_listing_ids
        FROM links GROUP BY 1
     )
     SELECT
        e.entity_id AS id,
        e.name AS label,
        e.kind,
        coalesce(k.dwellings, 0) AS dwellings,
        coalesce(k.owned_dwelling_ids, []) AS owned_dwelling_ids,
        coalesce(k.hosted_dwelling_ids, []) AS hosted_dwelling_ids,
        coalesce(k.owned_listing_ids, []) AS owned_listing_ids,
        coalesce(k.hosted_listing_ids, []) AS hosted_listing_ids,
        coalesce(list(DISTINCT m.record_key ORDER BY m.record_key) FILTER (WHERE m.source = 'property_parcels'), []) AS parcel_ids,
        coalesce(list(DISTINCT m.record_key ORDER BY m.record_key) FILTER (WHERE m.source = 'registrations'), []) AS registration_ids,
        coalesce(list(DISTINCT m.record_key ORDER BY m.record_key) FILTER (WHERE m.source = 'hosts'), []) AS host_ids,
        e.mail_outside_alaska, e.living_units, e.mailing_places, e.note
     FROM entities e
     LEFT JOIN mentions m USING (entity_id)
     LEFT JOIN linked k USING (entity_id)
     GROUP BY ALL`,
  ],
  // Every parcel, dwelling, listing and registration with the dwelling and parcel it is in, for `Places.tsx`.
  // A listing that rents several dwellings together is in no one of them, only on their parcel.
  [
    'records_places',
    `WITH rooms AS (SELECT source, source_id, any_value(room) AS room FROM dwelling_members WHERE relation = 'is' GROUP BY ALL)
     SELECT 'parcel' AS type, id, label, NULL::VARCHAR AS dwelling_id, id AS parcel_id, true AS active,
            NULL::VARCHAR AS room, NULL::VARCHAR AS host_id, []::VARCHAR[] AS entity_ids, []::VARCHAR[] AS covers
     FROM records_parcels
     UNION ALL
     SELECT 'dwelling', id, label, id, parcel_id, true, NULL, NULL, [], [] FROM records_dwellings
     UNION ALL
     SELECT 'listing', l.id, l.label, l.dwelling_ids[1], d.parcel_id, l.is_active, m.room, l.host_id,
            coalesce(h.host_entity_ids, []), l.covers_dwelling_ids
     FROM records_listings l
     LEFT JOIN records_dwellings d ON d.id = coalesce(l.dwelling_ids[1], l.covers_dwelling_ids[1])
     LEFT JOIN records_hosts h ON h.id = l.host_id
     LEFT JOIN rooms m ON m.source = 'listing' AND m.source_id = l.id
     UNION ALL
     SELECT 'registration', r.id, r.id, r.dwelling_ids[1], coalesce(d.parcel_id, r.parcel_id), r.is_active, m.room, NULL,
            r.registrant_entity_ids, []
     FROM records_registrations r
     LEFT JOIN records_dwellings d ON d.id = r.dwelling_ids[1]
     LEFT JOIN rooms m ON m.source = 'registration' AND m.source_id = r.id`,
  ],
];

/** Each type's rows of `records_labels`: what a badge linking to the record says (`labels.ts`). */
const LABELS: Record<RecordType, string> = {
  dwelling: `label AS badge, CASE bedrooms WHEN 0 THEN 'studio' ELSE bedrooms || ' bd' END AS detail, true AS active, NULL AS kind FROM records_dwellings`,
  listing: `label AS badge, CASE WHEN bedrooms = 'Studio' THEN 'studio' ELSE regexp_extract(bedrooms, '^\\d+') || ' bd' END AS detail,
            is_active AS active, NULL AS kind FROM records_listings`,
  registration: `id AS badge, NULL AS detail, is_active AS active, NULL AS kind FROM records_registrations`,
  parcel: `label AS badge, CASE WHEN living_units > 1 THEN living_units || ' units' END AS detail, true AS active, NULL AS kind FROM records_parcels`,
  host: `label AS badge, active_listings || CASE active_listings WHEN 1 THEN ' listing' ELSE ' listings' END AS detail, is_active AS active, NULL AS kind FROM records_hosts`,
  entity: `label AS badge, NULL AS detail, true AS active, kind FROM records_entities`,
};

async function viewSql(connector: DuckDbConnector, view: string): Promise<string> {
  const result = await connector.query(
    `SELECT sql FROM duckdb_views() WHERE database_name = '${ATTACHED_SCHEMA}' AND view_name = '${view}'`,
  );
  const sql = result.getChild('sql')?.get(0) as string | undefined;
  if (!sql) throw new Error(`The database has no ${view} view; it predates the dwelling views.`);
  return sql.replace(/^CREATE VIEW/, 'CREATE OR REPLACE VIEW');
}

/**
 * Readies the main schema for the explorer, dashboards and record dialogs: the entity
 * tables (`ensureEntities`), the dwelling views rebound to them, one table per
 * record type, and `records_labels`, what a badge says of every record.
 */
async function prepareRecords(connector: DuckDbConnector): Promise<void> {
  await ensureEntities(connector);
  for (const view of DWELLING_VIEWS) {
    await connector.execute(await viewSql(connector, view)).result;
    if (MATERIALIZED.has(view)) await materialize(connector, view);
  }
  for (const [name, sql] of RECORD_TABLES) {
    await createTable(connector, name, `CREATE OR REPLACE TABLE ${name} AS ${sql}`);
  }
  // Condo units share their lot's outline, so the map draws it once. A lot is
  // named by the first of its parcels.
  await createTable(
    connector,
    'parcel_lots',
    `CREATE OR REPLACE TABLE parcel_lots AS SELECT parcel_id, min(parcel_id) OVER (PARTITION BY geom) AS lot FROM parcel_shapes`,
  );
  await createTable(
    connector,
    'records_labels',
    `CREATE OR REPLACE TABLE records_labels AS ` +
      Object.entries(LABELS)
        .map(([type, rest]) => `SELECT '${type}' AS type, id, label, ${rest}`)
        .join(' UNION ALL '),
  );
}

let prepared: Promise<void> | null = null;

export function ensureRecords(connector: DuckDbConnector): Promise<void> {
  prepared ??= prepareRecords(connector);
  return prepared;
}
