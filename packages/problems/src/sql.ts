/**
 * The queries behind the registration problems page: one row per active
 * listing with a registration problem, with the other listings that show its
 * id and the registrations near it, and the distance counts the method
 * section quotes. `problems.ts` sorts the rows into problems.
 */

/** Distance in meters between two lat/lng pairs, as SQL. */
const metersSql = (lat1: string, lng1: string, lat2: string, lng2: string) =>
  `2 * 6371000 * asin(sqrt(
     pow(sin(radians(${lat2} - ${lat1}) / 2), 2)
     + cos(radians(${lat1})) * cos(radians(${lat2})) * pow(sin(radians(${lng2} - ${lng1}) / 2), 2)
   ))`;

/** A license address that is only a parcel id: '00314240000' or '050-801-16-000'. */
const PARCEL_ID_RE = String.raw`\d{3}-?\d{3}-?\d{2}-?\d{3}`;

/**
 * `registrations` with the place each registration is mapped at and where
 * that place came from (`place_source`):
 *
 * - `parcel`: the license's address is a bare parcel id, so the place is the
 *   parcel's address and center in `property_parcels`. The Muni geocoder
 *   cannot read a parcel id.
 * - `geocoder`: the Muni geocoder's match for the license's address.
 * - `layer`: the geocoder found no match, so the place is the one the Muni's
 *   archived registration map layer last gave, for the address in
 *   `layer_address` as of `layer_date`.
 */
const REGISTRATION_PLACE = `
registration_place AS (
  SELECT
    r.*,
    CASE
      WHEN pp.parcel_id IS NOT NULL THEN 'parcel'
      WHEN g.address IS NOT NULL THEN 'geocoder'
      WHEN r.geocoded_lat IS NOT NULL THEN 'layer'
    END AS place_source,
    CASE WHEN pp.parcel_id IS NOT NULL THEN pp.parcel_address ELSE r.geocoded_address END AS place_address,
    coalesce(pp.centroid_lat, r.geocoded_lat) AS place_lat,
    coalesce(pp.centroid_lon, r.geocoded_lng) AS place_lng,
    pp.parcel_id AS place_parcel_id,
    pp.land_use AS place_parcel_land_use,
    lay.registered_address AS layer_address,
    lay.scrape_date AS layer_date
  FROM registrations r
  LEFT JOIN property_parcels pp
    ON regexp_full_match(trim(r.registered_address), '${PARCEL_ID_RE}')
   AND pp.parcel_id = regexp_replace(r.registered_address, '[^0-9]', '', 'g')
  LEFT JOIN muni_address_geocodes g ON g.address = r.registered_address AND g.matched_address IS NOT NULL
  LEFT JOIN (
    SELECT registration_id, registered_address, scrape_date
    FROM muni_str_registration_observations
    QUALIFY row_number() OVER (PARTITION BY registration_id ORDER BY scrape_date DESC) = 1
  ) lay USING (registration_id)
)`;

/**
 * A listing farther than this from its registration's geocoded coordinate is
 * somewhere else, and a listing within it is at the registered address.
 * Jittered coordinates sit within about 200 m of their registration, and no
 * linked listing sits between 500 m and 1 km; see
 * docs/research/registration-location-mismatch.
 */
export const FAR_METERS = 500;

/** Registrations within this distance of a listing are the ones that may cover it. */
export const NEAR_METERS = 200;

/**
 * Airbnb building types that fit lodging Title 21 keeps out of short-term
 * rental, so a listing of one need not show an id. Serviced apartments fit
 * its extended-stay lodging. See Exempt lodging in docs/TERMINOLOGY.md.
 */
const LODGING_BUILDING_TYPES = ['HOTEL', 'BOUTIQUE_HOTEL', 'HOSTEL', 'SERVICED_APARTMENT'];

/**
 * Whether Airbnb describes the listing as lodging: by its building type, or
 * by a `hotel_room` listing type. NULL when the building type is not known
 * and the listing type does not settle it.
 */
const IS_LODGING = `(listing_type IS NOT DISTINCT FROM 'hotel_room' OR building_type IN (${LODGING_BUILDING_TYPES.map((t) => `'${t}'`).join(', ')}))`;

/**
 * Every active listing whose id is missing, not on file or lapsed, whose
 * exemption claim is doubtful, or whose registration is more than `FAR_METERS`
 * away. `base_problem` is `not-shown`, `no-id`, `doubtful-exemption`, `not-on-file`,
 * `lapsed` or `far`. `not-shown` is a listing matched to an active
 * registration it does not show. A listing with no id, whether or not it claims an
 * exemption, is a case only when Airbnb's type for it is known and is not
 * lodging. Airbnb listing and host ids exceed 2^53, so they are text.
 */
export const CASES_SQL = `
WITH ${REGISTRATION_PLACE},
listing AS (
  SELECT
    l.listing_id, l.name, l.url, l.listing_type, l.bedrooms, l.guest_capacity,
    l.location_lat AS lat, l.location_lng AS lng, l.location_is_exact AS pin_is_exact,
    l.host_id, l.host_name, l.page_seen_date, l.registration_id, l.claims_exempt, l.building_type,
    m.registration_id AS matched_registration_id, m.note AS match_note,
    r.registration_id IS NOT NULL AS on_file,
    r.is_active AS registration_is_active,
    ${metersSql('l.location_lat', 'l.location_lng', 'r.place_lat', 'r.place_lng')} AS meters
  FROM listings_active_with_host l
  LEFT JOIN registration_place r USING (registration_id)
  LEFT JOIN (
    SELECT listing_id, registration_id, note
    FROM listing_registration_matches SEMI JOIN registrations_active USING (registration_id)
  ) m USING (listing_id)
),
newest AS (
  SELECT max(registration_id) AS newest_registration_id FROM registrations
),
problem AS (
  SELECT
    *,
    CASE
      WHEN matched_registration_id IS NOT NULL AND NOT ${IS_LODGING} THEN 'not-shown'
      WHEN registration_id IS NULL AND NOT ${IS_LODGING} AND claims_exempt THEN 'doubtful-exemption'
      WHEN registration_id IS NULL AND NOT ${IS_LODGING} THEN 'no-id'
      WHEN registration_id IS NULL THEN NULL
      WHEN NOT on_file THEN 'not-on-file'
      WHEN NOT registration_is_active THEN 'lapsed'
      WHEN meters > ${FAR_METERS} THEN 'far'
    END AS base_problem
  FROM listing
),
geocoded AS (
  SELECT
    registration_id, business_name, coalesce(place_address, registered_address) AS registered_address,
    place_lat AS geocoded_lat, place_lng AS geocoded_lng, status_url
  FROM registration_place
  WHERE is_active AND place_lat IS NOT NULL
)
SELECT
  p.base_problem,
  p.listing_id::VARCHAR AS listing_id,
  p.name AS listing_name,
  p.url AS listing_url,
  p.listing_type,
  p.bedrooms,
  p.guest_capacity,
  p.lat AS listing_lat,
  p.lng AS listing_lng,
  coalesce(p.pin_is_exact, false) AS listing_pin_is_exact,
  p.host_id::VARCHAR AS host_id,
  p.host_name,
  p.claims_exempt,
  p.building_type,
  -- For a doubtful exemption claim: every active listing the host has in the
  -- Municipality, this one first, so the claim can be read against the rest.
  (
    SELECT list({
      'listing_id': o.listing_id::VARCHAR,
      'name': o.name,
      'url': o.url,
      'registration_id': o.registration_id,
      'claims_exempt': o.claims_exempt,
      'building_type': o.building_type
    } ORDER BY o.listing_id <> p.listing_id, o.claims_exempt DESC NULLS LAST, o.name)
    FROM listing o
    WHERE p.base_problem = 'doubtful-exemption' AND o.host_id = p.host_id
  ) AS host_listings,
  p.page_seen_date AS listing_seen_date,
  ph.photo_urls[1] AS photo_url,
  round(p.meters)::INT AS distance_m,
  p.registration_id,
  p.matched_registration_id,
  p.match_note,
  p.registration_id > n.newest_registration_id AS newer_than_newest,
  r.status AS registration_status,
  r.business_name,
  r.registered_address,
  r.place_source,
  r.place_address,
  r.place_parcel_id,
  r.place_parcel_land_use,
  r.layer_address,
  r.layer_date,
  r.place_lat AS registered_lat,
  r.place_lng AS registered_lng,
  -- The council comes from the geocode, so it does not describe a parcel's place.
  CASE WHEN r.place_source = 'parcel' THEN NULL ELSE r.community_council END AS community_council,
  r.issued_date,
  r.status_url AS license_url,
  (
    SELECT list({
      'listing_id': o.listing_id::VARCHAR,
      'name': o.name,
      'url': o.url,
      'lat': o.lat,
      'lng': o.lng,
      'pin_is_exact': coalesce(o.pin_is_exact, false),
      'host_id': o.host_id::VARCHAR,
      'host_name': o.host_name,
      'distance_m': round(o.meters)::INT
    } ORDER BY o.meters)
    FROM listing o
    WHERE o.registration_id = p.registration_id
  ) AS listings_on_registration,
  (
    SELECT list({
      'registration_id': g.registration_id,
      'business_name': g.business_name,
      'address': g.registered_address,
      'lat': g.geocoded_lat,
      'lng': g.geocoded_lng,
      'license_url': g.status_url,
      'distance_m': round(${metersSql('p.lat', 'p.lng', 'g.geocoded_lat', 'g.geocoded_lng')})::INT
    } ORDER BY ${metersSql('p.lat', 'p.lng', 'g.geocoded_lat', 'g.geocoded_lng')})
    FROM geocoded g
    WHERE g.registration_id IS DISTINCT FROM p.registration_id
      AND abs(g.geocoded_lat - p.lat) < 0.01
      AND ${metersSql('p.lat', 'p.lng', 'g.geocoded_lat', 'g.geocoded_lng')} < ${NEAR_METERS}
  ) AS registrations_near_listing
FROM problem p
LEFT JOIN registration_place r USING (registration_id)
LEFT JOIN listing_photos_current ph USING (listing_id)
CROSS JOIN newest n
WHERE p.base_problem IS NOT NULL
ORDER BY p.registration_id NULLS LAST, p.meters DESC, p.name
`;

/** How far each linked listing is from its registration, and the dates of both sources. */
export const SUMMARY_SQL = `
WITH ${REGISTRATION_PLACE},
linked AS (
  SELECT ${metersSql('l.location_lat', 'l.location_lng', 'r.place_lat', 'r.place_lng')} AS meters
  FROM listings_active l
  JOIN registration_place r USING (registration_id)
  WHERE r.is_active AND r.place_lat IS NOT NULL AND l.location_lat IS NOT NULL
)
SELECT
  (SELECT count(*) FROM listings_active)::INT AS active,
  count(*)::INT AS compared,
  count(*) FILTER (WHERE meters <= ${NEAR_METERS})::INT AS within_200_m,
  count(*) FILTER (WHERE meters > ${NEAR_METERS} AND meters <= ${FAR_METERS})::INT AS from_200_to_500_m,
  count(*) FILTER (WHERE meters > ${FAR_METERS} AND meters <= 1000)::INT AS from_500_m_to_1_km,
  count(*) FILTER (WHERE meters > 1000)::INT AS over_1_km,
  (SELECT last_success_date FROM source_freshness WHERE source = 'airbnb') AS listing_date,
  (SELECT last_success_date FROM source_freshness WHERE source = 'muni_licenses') AS license_date
FROM linked
`;

export type BaseProblem = 'not-shown' | 'no-id' | 'doubtful-exemption' | 'not-on-file' | 'lapsed' | 'far';

export type ListingOnRegistration = {
  listing_id: string;
  name: string | null;
  url: string | null;
  lat: number;
  lng: number;
  pin_is_exact: boolean;
  host_id: string | null;
  host_name: string | null;
  distance_m: number | null;
};

export type HostListing = {
  listing_id: string;
  name: string | null;
  url: string | null;
  registration_id: string | null;
  claims_exempt: boolean | null;
  building_type: string | null;
};

export type NearbyRegistration = {
  registration_id: string;
  business_name: string | null;
  address: string | null;
  lat: number;
  lng: number;
  license_url: string | null;
  distance_m: number;
};

export type CaseRow = {
  base_problem: BaseProblem;
  listing_id: string;
  listing_name: string | null;
  listing_url: string | null;
  listing_type: string | null;
  bedrooms: string | null;
  guest_capacity: number | null;
  listing_lat: number;
  listing_lng: number;
  listing_pin_is_exact: boolean;
  host_id: string | null;
  host_name: string | null;
  /** The listing's Registration Details reads `Exempt`; NULL before the database stored that text. */
  claims_exempt: boolean | null;
  /** Airbnb's building type, chosen by the host: 'HOTEL', 'HOUSE', ... */
  building_type: string | null;
  /** For a doubtful exemption claim only; see the query. */
  host_listings: HostListing[] | null;
  listing_seen_date: number | null;
  photo_url: string | null;
  distance_m: number | null;
  registration_id: string | null;
  /** The active registration a person or agent matched the listing to, which it does not show, and why. */
  matched_registration_id: string | null;
  match_note: string | null;
  newer_than_newest: boolean | null;
  registration_status: string | null;
  business_name: string | null;
  registered_address: string | null;
  /** Where the registration's map place came from; see REGISTRATION_PLACE. */
  place_source: 'parcel' | 'geocoder' | 'layer' | null;
  /** The parcel's address, or the geocoder's or the layer's match. */
  place_address: string | null;
  place_parcel_id: string | null;
  place_parcel_land_use: string | null;
  layer_address: string | null;
  layer_date: number | null;
  registered_lat: number | null;
  registered_lng: number | null;
  community_council: string | null;
  issued_date: number | null;
  license_url: string | null;
  listings_on_registration: ListingOnRegistration[] | null;
  registrations_near_listing: NearbyRegistration[] | null;
};

export type SummaryRow = {
  active: number;
  compared: number;
  within_200_m: number;
  from_200_to_500_m: number;
  from_500_m_to_1_km: number;
  over_1_km: number;
  listing_date: number | null;
  license_date: number | null;
};
