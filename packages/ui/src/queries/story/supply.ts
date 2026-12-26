import { REGISTRATION_COUNTS, REGISTRATION_SQL } from '@anchorage-housing/booking-model/listings';

import type { Query } from '../database';
import { selectedListingsSql, type Selection } from './listings';

export interface SupplySummary {
  active: number;
  entire: number;
  registered: number;
  noId: number;
  exempt: number;
  lodging: number;
  /** Listings matched to a registration they do not show. */
  matched: number;
  registrations: number;
  regsNotOnAirbnb: number;
}

/** Active listings by what they show, and active registrations. */
export const SUPPLY_SUMMARY_SQL: Query<SupplySummary> = `
  SELECT
    count(*)::INT AS active,
    count(*) FILTER (WHERE listing_kind = 'Entire home')::INT AS entire,
    count(*) FILTER (WHERE ${REGISTRATION_COUNTS.registered})::INT AS registered,
    count(*) FILTER (WHERE ${REGISTRATION_COUNTS.showsNone})::INT AS "noId",
    count(*) FILTER (WHERE ${REGISTRATION_COUNTS.exempt})::INT AS exempt,
    count(*) FILTER (WHERE ${REGISTRATION_COUNTS.lodging})::INT AS lodging,
    count(*) FILTER (WHERE ${REGISTRATION_COUNTS.notShown})::INT AS matched,
    (SELECT count(*) FROM registrations_active)::INT AS registrations,
    (SELECT count(*) FROM registrations_active WHERE airbnb_listings_active = 0)::INT AS "regsNotOnAirbnb"
  FROM (SELECT l.*, ${REGISTRATION_SQL} AS registration FROM est_listings l WHERE l.is_active)`;

/** The selected listings seen on each run. */
export const listingsByDaySql = (selection: Selection): Query<{ day: number; listings: number; entire: number }> => `
  SELECT o.scrape_date AS day, count(*)::INT AS listings,
    count(*) FILTER (WHERE l.listing_kind = 'Entire home')::INT AS entire
  FROM airbnb_listing_observations o JOIN est_listings l USING (listing_id)
  WHERE ${selectedListingsSql(selection, 'l')}
  GROUP BY ALL ORDER BY day`;

/** Listings by registration status. */
export const registrationCountsSql = ({ table, predicate }: Selection): Query<{ status: string; n: number }> => `
  SELECT registration AS status, count(*)::INT AS n FROM ${table} WHERE ${predicate} GROUP BY ALL`;

export const listingsByAreaSql = ({ table, predicate }: Selection): Query<{ area: string; entire: number; room: number; other: number }> => `
  SELECT area,
    count(*) FILTER (WHERE "type" = 'Entire home')::INT AS entire,
    count(*) FILTER (WHERE "type" = 'Room')::INT AS room,
    count(*) FILTER (WHERE "type" NOT IN ('Entire home', 'Room'))::INT AS other
  FROM ${table} WHERE ${predicate}
  GROUP BY area ORDER BY entire DESC`;
