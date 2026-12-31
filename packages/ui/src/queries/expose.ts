/** The attached database in the main schema, and the `est_*` tables built from it. */
import type { Assumptions } from '@anchorage-housing/booking-model/assumptions';
import { assumedStatements, ESTIMATE_STATEMENTS, type Statement } from '@anchorage-housing/booking-model/estimates';

import { ATTACHED_SCHEMA, type SiteDatabase } from './database.ts';
import { LISTING_MANAGERS } from './managers.ts';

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
  'listing_lodgings',
  'facebook_offers_located',
  'hud_fair_market_rents',
] as const;

const view = (name: string) => `CREATE OR REPLACE VIEW ${name} AS SELECT * FROM ${ATTACHED_SCHEMA}.${name}`;

/** Creates a view in the main schema for each table the site reads. The parcels' outlines are apart, in `parcel_shapes`, since few pages draw them. */
export async function exposeDatabase(db: SiteDatabase): Promise<void> {
  for (const table of LAKE_TABLES) await db.run(view(table));
  await db.run(`CREATE OR REPLACE VIEW property_parcels AS SELECT * EXCLUDE (geom_wkb) FROM ${ATTACHED_SCHEMA}.property_parcels`);
  await db.run(`CREATE OR REPLACE VIEW parcel_shapes AS SELECT parcel_id, geom_wkb AS geom FROM ${ATTACHED_SCHEMA}.property_parcels WHERE geom_wkb IS NOT NULL`);
}

/** Builds the `est_*` tables, in order. */
export async function buildEstimates(db: SiteDatabase, assumptions: Assumptions): Promise<void> {
  const statements: Statement[] = [...ESTIMATE_STATEMENTS.map(([name, sql]) => ({ name, sql })), LISTING_MANAGERS, ...assumedStatements(assumptions)];
  for (const { name, sql } of statements) {
    try {
      await db.run(sql);
    } catch (err) {
      throw new Error(`Could not build ${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
