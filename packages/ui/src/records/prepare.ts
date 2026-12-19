import type { DuckDbConnector } from '@sqlrooms/duckdb';

import { ensureLinkage } from '../linkage/prepare';

const ATTACHED_SCHEMA = 'str';

/**
 * The dwelling views of the attached database, in dependency order. Each is
 * recreated in the main schema from its own SQL, so it reads the entity
 * tables `ensureLinkage` computed; those in MATERIALIZED are then kept as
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
 * One table per record type, with `id`, `label` and the columns of `types.ts`.
 * Every id is VARCHAR. `listings` and `hosts` hold a row per version; the
 * current one has no `valid_to`.
 */
export const RECORD_TABLES: [name: string, sql: string][] = [
  [
    'records_dwellings',
    `SELECT
        d.dwelling_id AS id,
        coalesce(d.address, 'Listing: ' || l.name, 'Covered by listing ' || d.covering_listing_ids[1]::VARCHAR, d.dwelling_id) AS label,
        d.* EXCLUDE (dwelling_id, address, listing_ids, covering_listing_ids, host_ids),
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
        l.is_active, l.listing_type, l.bedrooms,
        coalesce(m.dwelling_ids, []) AS dwelling_ids,
        coalesce(m.covers_dwelling_ids, []) AS covers_dwelling_ids,
        l.registration_id, l.host_id::VARCHAR AS host_id, l.claims_exempt,
        l.first_seen_date, l.last_seen_date, l.url,
        l.location_lat, l.location_lng, l.location_is_exact, l.guest_capacity, l.beds, l.bathrooms, l.building_type
     FROM listings l
     LEFT JOIN (
        SELECT source_id,
               list(dwelling_id ORDER BY dwelling_id) FILTER (WHERE relation = 'is') AS dwelling_ids,
               list(dwelling_id ORDER BY dwelling_id) FILTER (WHERE relation = 'covers') AS covers_dwelling_ids
        FROM dwelling_members WHERE source = 'listing' GROUP BY 1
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
        a.street AS normalized_street, a.unit AS normalized_unit, a.room AS normalized_room
     FROM registrations r
     LEFT JOIN registration_addresses a USING (registration_id)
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
        p.owner_name, p.owner_state,
        coalesce(e.entity_ids, []) AS owner_entity_ids,
        pd.has_homeowner_exemption, p.land_use, p.zoning_district, p.appraised_total_value,
        p.owner_address, p.owner_city, p.owner_zip, p.exemption_types_all, p.centroid_lat, p.centroid_lon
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
     dwelling_links AS (
        SELECT entity_id, list(DISTINCT id ORDER BY id) AS dwelling_ids, count(DISTINCT id)::INTEGER AS dwellings
        FROM (
            SELECT d.id, unnest(d.owner_entity_ids || d.registrant_entity_ids || d.host_entity_ids) AS entity_id
            FROM records_dwellings d WHERE d.str_status <> 'none'
        )
        GROUP BY 1
     )
     SELECT
        e.entity_id AS id,
        e.name AS label,
        e.kind,
        coalesce(dl.dwellings, 0) AS dwellings,
        coalesce(dl.dwelling_ids, []) AS dwelling_ids,
        coalesce(list(DISTINCT m.record_key ORDER BY m.record_key) FILTER (WHERE m.source = 'property_parcels'), []) AS parcel_ids,
        coalesce(list(DISTINCT m.record_key ORDER BY m.record_key) FILTER (WHERE m.source = 'registrations'), []) AS registration_ids,
        coalesce(list(DISTINCT m.record_key ORDER BY m.record_key) FILTER (WHERE m.source = 'hosts'), []) AS host_ids,
        e.mail_outside_alaska, e.living_units, e.mailing_places, e.note, e.example_names, e.roles
     FROM entities e
     LEFT JOIN mentions m USING (entity_id)
     LEFT JOIN dwelling_links dl USING (entity_id)
     GROUP BY ALL`,
  ],
];

const TYPE_OF_TABLE: Record<string, string> = {
  records_dwellings: 'dwelling',
  records_listings: 'listing',
  records_registrations: 'registration',
  records_parcels: 'parcel',
  records_hosts: 'host',
  records_entities: 'entity',
};

async function viewSql(connector: DuckDbConnector, view: string): Promise<string> {
  const result = await connector.query(
    `SELECT sql FROM duckdb_views() WHERE database_name = '${ATTACHED_SCHEMA}' AND view_name = '${view}'`,
  );
  const sql = result.getChild('sql')?.get(0) as string | undefined;
  if (!sql) throw new Error(`The database has no ${view} view; it predates the dwelling views.`);
  return sql.replace(/^CREATE VIEW/, 'CREATE OR REPLACE VIEW');
}

async function materialize(connector: DuckDbConnector, view: string): Promise<void> {
  await connector.execute(`CREATE OR REPLACE TABLE ${view}_table AS SELECT * FROM ${view}`).result;
  await connector.execute(`DROP VIEW ${view}`).result;
  await connector.execute(`ALTER TABLE ${view}_table RENAME TO ${view}`).result;
}

/**
 * Readies the main schema for the records pages and dialogs: the entity
 * tables (`ensureLinkage`), the dwelling views rebound to them, one table per
 * record type, and `records_labels` (type, id, label) for every record, which
 * the badges read.
 */
async function prepareRecords(connector: DuckDbConnector): Promise<void> {
  await ensureLinkage(connector);
  for (const view of DWELLING_VIEWS) {
    await connector.execute(await viewSql(connector, view)).result;
    if (MATERIALIZED.has(view)) await materialize(connector, view);
  }
  for (const [name, sql] of RECORD_TABLES) {
    await connector.execute(`CREATE OR REPLACE TABLE ${name} AS ${sql}`).result;
  }
  await connector.execute(
    `CREATE OR REPLACE TABLE records_labels AS ` +
      Object.entries(TYPE_OF_TABLE)
        .map(([table, type]) => `SELECT '${type}' AS type, id, label FROM ${table}`)
        .join(' UNION ALL '),
  ).result;
}

let prepared: Promise<void> | null = null;

export function ensureRecords(connector: DuckDbConnector): Promise<void> {
  prepared ??= prepareRecords(connector);
  return prepared;
}
