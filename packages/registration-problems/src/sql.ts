/**
 * The queries behind the registration problems: one row per active
 * listing with a registration problem, with the other listings that show its
 * id and the registrations near it; the listings left out and why; and the
 * counts the text quotes. `problems.ts` sorts the rows into problems.
 *
 * A listing is a case only when nothing in the data explains it innocently.
 */

/** The Muni's registration ids: STR, the year and a number that restarts each year. */
const ID_RE = String.raw`STR\d{8}`;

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
  SELECT
    -- The Muni's site hides an email address given as a business name.
    r.* REPLACE (CASE WHEN r.business_name NOT ILIKE '[email%' THEN r.business_name END AS business_name),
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
  ) lay USING (registration_id)`;

/**
 * A listing farther than this from its registration is somewhere else, and a
 * listing within it is at the registered address. The distance is to the
 * nearest of the mapped address, the license's other addresses and the
 * centers of its parcels.
 */
export const FAR_METERS = 500;

/** Registrations within this distance of a listing are the ones that may cover it. */
export const NEAR_METERS = 200;

/** How far Airbnb moves an approximate pin, taken off its distance before testing it against `FAR_METERS`. */
export const PIN_OFFSET_METERS = 200;

/** An exemption claim with no home this close to its pin, and a parcel there of another use, may be a camp or lodge. */
export const HOME_METERS = 100;

/** Stays of this many nights or more are not short-term rental (AMC 10.90). */
export const SHORT_TERM_NIGHTS = 30;

/** A listing page not read for this many days is too old to judge. */
export const STALE_PAGE_DAYS = 14;

/**
 * The Muni numbers registrations in sequence, and hides some license pages. A
 * number missing from the published pages is a case only when it is this far
 * past the newest one, so neither a hidden page nor a new registration is
 * taken for a made-up number.
 */
export const ID_LEEWAY = 500;

/** Airbnb building types for lodging, or for what may be lodging. */
const MAYBE_LODGING_TYPES = ['HOTEL', 'BOUTIQUE_HOTEL', 'HOSTEL', 'SERVICED_APARTMENT'];

/**
 * Every active listing with what decides whether it is a case. `outcome` is
 * a base problem, a reason it was left out (`LEFT_OUT`), or NULL when nothing
 * is wrong. The tests run in order, so a listing has one outcome.
 */
const LISTING_OUTCOMES = `
WITH latest_run AS (
  SELECT max(scrape_date) AS scrape_date FROM airbnb_scrape_runs
),
-- Numbering restarts each year, so an id is held against its own year's newest.
newest AS (
  SELECT substr(registration_id, 4, 4)::INT AS id_year, max(registration_id) AS newest_id
  FROM checked_registrations
  WHERE regexp_full_match(registration_id, '${ID_RE}')
  GROUP BY id_year
),
numbered AS (
  SELECT
    i.registration_id, i.id_year, i.id_number, n.newest_id,
    coalesce(substr(n.newest_id, 8)::INT, 0) AS newest_number
  FROM (
    SELECT DISTINCT registration_id, substr(registration_id, 4, 4)::INT AS id_year, substr(registration_id, 8)::INT AS id_number
    FROM checked_listings
    WHERE regexp_full_match(registration_id, '${ID_RE}')
  ) i
  LEFT JOIN newest n USING (id_year)
),
shortest_stay AS (
  SELECT listing_id, min(min_nights) AS min_nights
  FROM calendar_current
  WHERE available AND night_date >= (SELECT scrape_date FROM latest_run)
  GROUP BY listing_id
),
-- The text where the id goes, as last read: '' when there is none.
shown_text AS (
  SELECT listing_id, trim(arg_max(registration_text, scrape_date)) AS registration_text
  FROM airbnb_listing_observations
  WHERE registration_text IS NOT NULL
  GROUP BY listing_id
),
-- Every place a license gives: its mapped address, its parcels and its other addresses.
other_addresses AS (
  SELECT o.registration_id, coalesce(g.lat, p.centroid_lat) AS lat, coalesce(g.lng, p.centroid_lon) AS lng
  FROM (
    SELECT registration_id, unnest(license_addresses) AS address FROM checked_registrations WHERE len(license_addresses) > 1
  ) o
  LEFT JOIN muni_address_geocodes g ON g.address = o.address AND g.matched_address IS NOT NULL
  LEFT JOIN property_parcels p ON p.parcel_address = upper(trim(split_part(o.address, ',', 1)))
),
license_places AS (
  SELECT registration_id, place_lat AS lat, place_lng AS lng FROM checked_registrations WHERE place_lat IS NOT NULL
  UNION
  SELECT r.registration_id, p.centroid_lat, p.centroid_lon
  FROM (
    SELECT registration_id, unnest(list_append(coalesce(license_parcel_ids, []), parcel_id)) AS parcel_id FROM checked_registrations
  ) r
  JOIN property_parcels p USING (parcel_id)
  WHERE p.centroid_lat IS NOT NULL
  UNION
  SELECT registration_id, lat, lng FROM other_addresses WHERE lat IS NOT NULL
),
-- How near a listing is, and has ever been, to a place its license gives.
nearness AS (
  SELECT
    l.listing_id,
    min(${metersSql('l.location_lat', 'l.location_lng', 'w.lat', 'w.lng')}) AS meters_now,
    min(${metersSql('o.lat', 'o.lng', 'w.lat', 'w.lng')}) AS meters_ever
  FROM checked_listings l
  JOIN license_places w USING (registration_id)
  JOIN (
    SELECT DISTINCT listing_id, location_lat AS lat, location_lng AS lng
    FROM airbnb_listing_observations
    WHERE location_lat IS NOT NULL
  ) o ON o.listing_id = l.listing_id
  GROUP BY l.listing_id
),
-- For each exemption claim, the parcel nearest its pin and whether a home is near.
claim_parcels AS (
  SELECT
    listing_id,
    arg_min(land_use, meters) AS land_use,
    arg_min(living_units, meters) AS living_units,
    coalesce(min(meters) FILTER (WHERE living_units > 0) <= ${HOME_METERS}, false) AS home_near
  FROM (
    SELECT
      l.listing_id, p.land_use, coalesce(p.total_living_units, 0) AS living_units,
      ${metersSql('l.location_lat', 'l.location_lng', 'p.centroid_lat', 'p.centroid_lon')} AS meters
    FROM checked_listings l
    JOIN property_parcels p
      ON p.centroid_lat BETWEEN l.location_lat - 0.005 AND l.location_lat + 0.005
     AND p.centroid_lon BETWEEN l.location_lng - 0.01 AND l.location_lng + 0.01
    WHERE l.claims_exempt AND p.land_use IS NOT NULL
  )
  GROUP BY listing_id
),
-- Listings beside a registration with the shown one's business name and house
-- number on another street: the shown one's street is probably mistyped.
other_street AS (
  SELECT DISTINCT l.listing_id
  FROM checked_listings l
  JOIN checked_registrations r USING (registration_id)
  JOIN checked_registrations g
    ON lower(trim(g.business_name)) = lower(trim(r.business_name))
   AND split_part(trim(g.registered_address), ' ', 1) = split_part(trim(r.registered_address), ' ', 1)
   AND g.registration_id <> r.registration_id
  WHERE ${metersSql('g.place_lat', 'g.place_lng', 'r.place_lat', 'r.place_lng')} > ${FAR_METERS}
    AND ${metersSql('l.location_lat', 'l.location_lng', 'g.place_lat', 'g.place_lng')} < ${NEAR_METERS}
),
measured AS (
  SELECT
    l.listing_id, l.name, l.url, l.listing_type, l.bedrooms, l.guest_capacity,
    l.location_lat AS lat, l.location_lng AS lng, l.location_is_exact AS pin_is_exact,
    l.host_id, l.host_name, l.page_seen_date, l.registration_id, l.claims_exempt, l.building_type,
    r.registration_id IS NOT NULL AS on_file,
    r.license_read_date IS NOT NULL AS license_page_read,
    r.is_active AS registration_is_active,
    r.place_lat IS NOT NULL AS registration_is_mapped,
    ${metersSql('l.location_lat', 'l.location_lng', 'r.place_lat', 'r.place_lng')} AS meters,
    w.meters_now - CASE WHEN l.location_is_exact THEN 0 ELSE ${PIN_OFFSET_METERS} END AS least_meters,
    w.meters_now,
    w.meters_ever,
    r.registration_id IN (SELECT registration_id FROM other_addresses WHERE lat IS NULL) AS has_unmapped_address,
    cp.living_units = 0 AND NOT cp.home_near AND NOT starts_with(cp.land_use, 'Residential') AS not_at_a_home,
    g.listing_id IS NOT NULL AS in_lodging,
    s.min_nights,
    t.registration_text,
    x.registration_id AS matched_registration_id,
    x.note AS match_note
  FROM checked_listings l
  LEFT JOIN checked_registrations r USING (registration_id)
  LEFT JOIN nearness w ON w.listing_id = l.listing_id
  LEFT JOIN claim_parcels cp ON cp.listing_id = l.listing_id
  LEFT JOIN listing_lodgings g ON g.listing_id = l.listing_id
  LEFT JOIN shortest_stay s ON s.listing_id = l.listing_id
  LEFT JOIN shown_text t ON t.listing_id = l.listing_id
  LEFT JOIN (
    SELECT m.listing_id, m.registration_id, m.note
    FROM listing_registration_matches m
    JOIN checked_registrations a USING (registration_id)
    WHERE a.is_active
  ) x ON x.listing_id = l.listing_id
)
  SELECT
    m.*,
    coalesce(n.newest_id, (SELECT max(newest_id) FROM newest)) AS newest_registration_id,
    CASE
      WHEN registration_id IS NULL AND in_lodging THEN 'lodging'
      WHEN min_nights >= ${SHORT_TERM_NIGHTS} THEN 'long-stay'
      WHEN page_seen_date IS NULL OR page_seen_date < (SELECT scrape_date FROM latest_run) - ${STALE_PAGE_DAYS} THEN 'unread'
      WHEN matched_registration_id IS NOT NULL THEN 'not-shown'
      WHEN registration_id IS NULL AND (building_type IS NULL OR registration_text IS NULL) THEN 'unread'
      WHEN registration_id IS NULL AND building_type IN (${MAYBE_LODGING_TYPES.map((t) => `'${t}'`).join(', ')}) THEN 'maybe-lodging'
      WHEN registration_id IS NULL AND claims_exempt AND not_at_a_home THEN 'not-a-home'
      WHEN registration_id IS NULL AND claims_exempt THEN 'doubtful-exemption'
      WHEN registration_id IS NULL AND registration_text = '' THEN 'no-id'
      WHEN registration_id IS NULL THEN 'unread'
      WHEN NOT on_file AND (
        n.registration_id IS NULL
        OR n.id_year < (SELECT min(id_year) FROM newest)
        OR n.id_year > year((SELECT scrape_date FROM latest_run)) + 1
        OR n.id_number > n.newest_number + ${ID_LEEWAY}
      ) THEN 'not-on-file'
      WHEN NOT on_file OR NOT license_page_read THEN 'hidden-page'
      WHEN NOT registration_is_active THEN 'lapsed'
      WHEN least_meters IS NULL THEN 'unmapped'
      WHEN least_meters > ${FAR_METERS} AND (has_unmapped_address OR NOT registration_is_mapped) THEN 'unmapped'
      WHEN least_meters > ${FAR_METERS} AND listing_id IN (SELECT listing_id FROM other_street) THEN 'other-street'
      WHEN least_meters > ${FAR_METERS} AND meters_ever <= ${FAR_METERS} THEN 'pin-moved'
      WHEN least_meters > ${FAR_METERS} THEN 'far'
      WHEN meters_now > ${FAR_METERS} THEN 'maybe-near'
    END AS outcome
  FROM measured m
  LEFT JOIN numbered n USING (registration_id)`;

/** Statements to run once, in order, before the queries: the tables they share. */
export const SETUP_SQL = [
  'CREATE OR REPLACE TABLE checked_listings AS SELECT * FROM listings_active_with_host',
  `CREATE OR REPLACE TABLE checked_registrations AS ${REGISTRATION_PLACE}`,
  `CREATE OR REPLACE TABLE listing_outcomes AS ${LISTING_OUTCOMES}`,
];

export type BaseProblem = 'not-shown' | 'no-id' | 'doubtful-exemption' | 'not-on-file' | 'lapsed' | 'far';
const BASE_PROBLEMS: BaseProblem[] = ['not-shown', 'no-id', 'doubtful-exemption', 'not-on-file', 'lapsed', 'far'];

/** Why a listing that does not plainly match a registration is not a case, in the order the page lists them. */
export type LeftOut = 'lodging' | 'maybe-lodging' | 'not-a-home' | 'pin-moved' | 'other-street' | 'hidden-page' | 'unmapped' | 'maybe-near' | 'long-stay' | 'unread';

/** Every case. Airbnb listing and host ids exceed 2^53, so they are text. */
export const CASES_SQL = `
WITH problem AS (
  SELECT *, outcome AS base_problem FROM listing_outcomes WHERE outcome IN (${BASE_PROBLEMS.map((p) => `'${p}'`).join(', ')})
),
geocoded AS (
  SELECT
    registration_id, business_name, coalesce(place_address, registered_address) AS registered_address,
    place_lat AS geocoded_lat, place_lng AS geocoded_lng, status_url, airbnb_listings_active
  FROM checked_registrations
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
    FROM listing_outcomes o
    WHERE p.base_problem = 'doubtful-exemption' AND o.host_id = p.host_id
  ) AS host_listings,
  -- The names on the registrations the host's other listings show.
  (
    SELECT list(DISTINCT hr.business_name)
    FROM listing_outcomes o
    JOIN checked_registrations hr ON hr.registration_id = o.registration_id
    WHERE o.host_id = p.host_id AND o.listing_id <> p.listing_id AND hr.business_name IS NOT NULL
  ) AS host_business_names,
  p.page_seen_date AS listing_seen_date,
  ph.photo_urls[1] AS photo_url,
  round(p.meters)::INT AS distance_m,
  p.registration_id,
  p.newest_registration_id,
  p.matched_registration_id,
  p.match_note,
  r.status AS registration_status,
  r.business_name,
  CASE WHEN len(r.license_addresses) > 1 THEN array_to_string(r.license_addresses, '; ') ELSE r.registered_address END AS registered_address,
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
    FROM listing_outcomes o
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
      'listings_showing': g.airbnb_listings_active,
      'distance_m': round(${metersSql('p.lat', 'p.lng', 'g.geocoded_lat', 'g.geocoded_lng')})::INT
    } ORDER BY ${metersSql('p.lat', 'p.lng', 'g.geocoded_lat', 'g.geocoded_lng')}, g.registration_id)
    FROM geocoded g
    WHERE g.registration_id IS DISTINCT FROM p.registration_id
      AND abs(g.geocoded_lat - p.lat) < 0.01
      AND ${metersSql('p.lat', 'p.lng', 'g.geocoded_lat', 'g.geocoded_lng')} < ${NEAR_METERS}
  ) AS registrations_near_listing
FROM problem p
LEFT JOIN checked_registrations r USING (registration_id)
LEFT JOIN listing_photos_current ph USING (listing_id)
ORDER BY p.registration_id NULLS LAST, p.meters DESC, p.name
`;

/** How far each linked listing is from its registration, and the dates of both sources. */
export const SUMMARY_SQL = `
WITH linked AS (
  SELECT ${metersSql('l.location_lat', 'l.location_lng', 'r.place_lat', 'r.place_lng')} AS meters
  FROM checked_listings l
  JOIN checked_registrations r USING (registration_id)
  WHERE r.is_active AND r.place_lat IS NOT NULL AND l.location_lat IS NOT NULL
)
SELECT
  (SELECT count(*) FROM checked_listings)::INT AS active,
  (SELECT count(*) FROM checked_listings WHERE registration_id IS NOT NULL)::INT AS showing_id,
  count(*)::INT AS compared,
  count(*) FILTER (WHERE meters <= ${NEAR_METERS})::INT AS within_200_m,
  count(*) FILTER (WHERE meters > ${NEAR_METERS} AND meters <= ${FAR_METERS})::INT AS from_200_to_500_m,
  count(*) FILTER (WHERE meters > ${FAR_METERS} AND meters <= 1000)::INT AS from_500_m_to_1_km,
  count(*) FILTER (WHERE meters > 1000)::INT AS over_1_km,
  (SELECT last_success_date FROM source_freshness WHERE source = 'airbnb') AS listing_date,
  (SELECT last_success_date FROM source_freshness WHERE source = 'muni_licenses') AS license_date
FROM linked
`;

/** How many listings each `LeftOut` reason keeps off the page. */
export const LEFT_OUT_SQL = `
SELECT outcome AS reason, count(*)::INT AS listings
FROM listing_outcomes
WHERE outcome IS NOT NULL AND outcome NOT IN (${BASE_PROBLEMS.map((p) => `'${p}'`).join(', ')})
GROUP BY outcome
`;

export type LeftOutRow = { reason: LeftOut; listings: number };

/** The lodgings whose listings show no id, with the parcel each is on. A NULL name is lodging by Airbnb's type alone. */
export const LODGINGS_SQL = `
SELECT
  g.lodging_name, g.lodging_kind, g.parcel_id, g.parcel_address, g.parcel_land_use, g.evidence,
  count(*)::INT AS listings
FROM listing_lodgings g
JOIN checked_listings l USING (listing_id)
WHERE l.registration_id IS NULL
GROUP BY ALL
ORDER BY g.lodging_name NULLS LAST, g.lodging_kind
`;

export type LodgingRow = {
  lodging_name: string | null;
  lodging_kind: string;
  parcel_id: string | null;
  parcel_address: string | null;
  parcel_land_use: string | null;
  evidence: string | null;
  listings: number;
};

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
  /** How many active listings show its id. */
  listings_showing: number;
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
  /** The listing's Registration Details reads `Exempt`. */
  claims_exempt: boolean | null;
  /** Airbnb's building type, chosen by the host: 'HOTEL', 'HOUSE', ... */
  building_type: string | null;
  /** For a doubtful exemption claim only; see the query. */
  host_listings: HostListing[] | null;
  host_business_names: string[] | null;
  listing_seen_date: number | null;
  photo_url: string | null;
  distance_m: number | null;
  registration_id: string | null;
  /** The active registration a person or agent matched the listing to, which it does not show, and why. */
  matched_registration_id: string | null;
  match_note: string | null;
  newest_registration_id: string;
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
  showing_id: number;
  compared: number;
  within_200_m: number;
  from_200_to_500_m: number;
  from_500_m_to_1_km: number;
  over_1_km: number;
  listing_date: number | null;
  license_date: number | null;
};
