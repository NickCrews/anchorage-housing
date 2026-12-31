/** The attached database in the main schema, and the `est_*` tables built from it. */
import type { Assumptions } from '@anchorage-housing/booking-model/assumptions';
import { assumedStatements, ESTIMATE_STATEMENTS, type Statement } from '@anchorage-housing/booking-model/estimates';

import { ATTACHED_SCHEMA, type SiteDatabase } from './database';
import { LISTING_MANAGERS } from './managers';

/**
 * Tables and views from the attached database that are exposed in the main
 * schema. Read `calendar_current` rather than `airbnb_calendar_status` for
 * current availability.
 */
const LAKE_TABLES = [
  'listings',
  'listings_active',
  'listings_active_with_host',
  'hosts',
  'host_listing_portfolios',
  'listing_cohosts',
  'airbnb_listing_observations',
  'airbnb_listing_photos',
  'listing_photos_current',
  'airbnb_listing_first_reviews',
  'airbnb_reviews',
  'airbnb_review_reads',
  'airbnb_calendar_status',
  'calendar_current',
  'airbnb_scrape_runs',
  'muni_str_registration_observations',
  'muni_license_page_reads',
  'muni_str_registry_runs',
  'muni_address_geocodes',
  'latest_registry_date',
  'source_freshness',
  'registrations',
  'registrations_active',
  'listings_active_with_registration',
  'listing_registration_matches',
  'dwelling_links',
  'property_parcels',
  'listing_lodgings',
] as const;

/**
 * Tables and views only a database built after the Facebook and HUD
 * sources were added has. Each is exposed when present; the prices page
 * (`prices/PricesMethod.tsx`) says so when they are missing.
 */
const OPTIONAL_LAKE_TABLES = ['facebook_offers_located', 'facebook_offer_prices', 'facebook_groups', 'facebook_fetch_windows', 'facebook_post_occurrences', 'hud_fair_market_rents'] as const;

const view = (name: string) => `CREATE OR REPLACE VIEW ${name} AS SELECT * FROM ${ATTACHED_SCHEMA}.${name}`;

/** Creates a view in the main schema for each table the site reads, and `parcel_shapes`. */
export async function exposeDatabase(db: SiteDatabase): Promise<void> {
  for (const table of LAKE_TABLES) await db.run(view(table));

  const present = await db.rows<{ name: string }>(
    `SELECT table_name AS name FROM duckdb_tables() WHERE database_name = '${ATTACHED_SCHEMA}'
     UNION SELECT view_name FROM duckdb_views() WHERE database_name = '${ATTACHED_SCHEMA}'`,
  );
  const names = new Set(present.map((t) => t.name));
  for (const table of OPTIONAL_LAKE_TABLES) if (names.has(table)) await db.run(view(table));

  // One from before the parcel outlines has none, and the map draws its parcels as points.
  const outlines = await db.rows(`SELECT 1 FROM duckdb_columns() WHERE database_name = '${ATTACHED_SCHEMA}' AND table_name = 'property_parcels' AND column_name = 'geom_wkb'`);
  const outline = outlines.length > 0 ? 'geom_wkb' : 'NULL::BLOB';
  await db.run(
    `CREATE OR REPLACE VIEW parcel_shapes AS
       SELECT parcel_id, ${outline} AS geom FROM ${ATTACHED_SCHEMA}.property_parcels WHERE ${outline} IS NOT NULL`,
  );
}

/** Builds the `est_*` tables, in order. */
export async function buildEstimates(db: SiteDatabase, assumptions: Assumptions): Promise<void> {
  const statements: Statement[] = [...ESTIMATE_STATEMENTS.map(([name, sql]) => ({ name, sql })), LISTING_MANAGERS, ...assumedStatements(assumptions)];
  for (const { name, sql } of statements) {
    try {
      await db.createTable(name, sql);
    } catch (err) {
      throw new Error(`Could not build ${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
