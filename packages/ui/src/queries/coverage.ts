/** How much of the short-term rental market Airbnb shows, against the Muni's registrations. */
import { claimsHomeSql } from '@anchorage-housing/booking-model/listings';

import type { Query } from './database';

/** True for a registration that no active Airbnb listing shows or was matched to. */
export const NOT_ON_AIRBNB = `(airbnb_listings_active = 0 AND registration_id NOT IN (SELECT m.registration_id FROM listing_registration_matches m JOIN listings_active USING (listing_id)))`;

export interface Mix {
  on_airbnb: boolean;
  n: number;
  girdwood: number;
  center: number;
  house: number;
  condo: number;
  apartments: number;
  owner_home: number;
  owner_away: number;
}

/**
 * Active registrations with a parcel, those on Airbnb and the others, and the share of each
 * that is of a kind.
 */
export const REGISTRATION_MIX_SQL: Query<Mix> = `
  SELECT NOT ${NOT_ON_AIRBNB} AS on_airbnb, count(*)::INTEGER AS n,
    avg((coalesce(r.community_council, '') = 'Girdwood')::INT) AS girdwood,
    avg((coalesce(r.community_council, '') IN ('Downtown', 'South Addition', 'Fairview'))::INT) AS center,
    avg((p.parcel_type = 'RESIDENTIAL' AND coalesce(p.total_living_units, 0) = 1)::INT) AS house,
    avg((p.parcel_type = 'CONDO')::INT) AS condo,
    avg((coalesce(p.total_living_units, 0) >= 5)::INT) AS apartments,
    avg(coalesce(${claimsHomeSql('p.exemption_types_all')}, false)::INT) AS owner_home,
    avg((coalesce(p.owner_state, 'AK') <> 'AK')::INT) AS owner_away
  FROM registrations_active r JOIN property_parcels p USING (parcel_id)
  GROUP BY 1 ORDER BY 1 DESC`;

/** Airbnb listings found on each day we looked, by whether they show a registration id. */
export const LISTINGS_BY_ID_SQL: Query<{ day: number; with_id: number; without_id: number }> = `
  SELECT scrape_date AS day, count(registration_id)::INTEGER AS with_id, count(*) FILTER (WHERE registration_id IS NULL)::INTEGER AS without_id
  FROM airbnb_listing_observations GROUP BY 1 ORDER BY 1`;
