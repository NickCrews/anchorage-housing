import type { ListingType } from '@anchorage-housing/utils/airbnbValues';
import { sqlList, sqlLiteral } from '@anchorage-housing/utils/sql';

import type { Assumptions } from './assumptions.ts';
import { FREHM_STATEMENT } from './freh.ts';
import { claimsHomeSql } from './listings.ts';
import { COMPANY_WORDS, TRUST_WORDS } from './nameKind.ts';
import { NIGHT_STATEMENTS } from './nights.ts';
import { LISTING_USE_STATEMENT } from './use.ts';

/**
 * The estimates the story is told with, as SQL run in the browser once the
 * database is attached. They are the site's interpretation, not facts the
 * database records, so they live here and not in `packages/db`.
 *
 * Airbnb publishes one bit per night, available or not, and prices only
 * stays that are still open. Revenue and occupancy therefore have to be
 * estimated:
 *
 * - `nights.ts` works out how likely it is that guests booked each closed night.
 * - Each listing-month is priced at the median of the listing's quotes
 *   whose check-in falls in that month, else of all its quotes. A quote seen
 *   just before its night was booked is no higher or lower than that median.
 *   Nights of long stays are discounted, as Airbnb quotes them.
 *
 * Every figure has a band. Low counts only short closings that were seen. High
 * counts every closing that could be a stay as one.
 */

/** Anchorage's room tax on stays under 30 days (AMC 12.20). */
export const ROOM_TAX_RATE = 0.12;

/** The Muni's places, for mailing addresses. */
export const MUNI_CITIES = [
  'ANCHORAGE',
  'EAGLE RIVER',
  'CHUGIAK',
  'GIRDWOOD',
  'INDIAN',
  'JBER',
  'ELMENDORF AFB',
  'FORT RICHARDSON',
  'FT RICHARDSON',
  'BIRD CREEK',
  'PETERS CREEK',
  'EKLUTNA',
];

/** The community councils of the Eagle River and Chugiak area. */
export const EAGLE_RIVER_COUNCILS = ['Eagle River', 'Eagle River Valley', 'Chugiak', 'Birchwood', 'South Fork', 'Eklutna Valley'];

const COUNCIL_AREA = `CASE
  WHEN community_council = 'Girdwood' OR location_subtitle ILIKE '%girdwood%' THEN 'Girdwood'
  WHEN community_council IN ${sqlList(EAGLE_RIVER_COUNCILS)}
    OR location_subtitle ILIKE '%eagle river%' OR location_subtitle ILIKE '%chugiak%' THEN 'Eagle River–Chugiak'
  ELSE 'Anchorage Bowl'
END`;

/** The first month whose calendars were read from its first day, as a scalar subquery. Bookings in the days before it closed before anyone looked. */
export const FIRST_MONTH_SQL = `(SELECT date_trunc('month', first_run_date + INTERVAL 1 MONTH - INTERVAL 1 DAY)::DATE FROM est_run_dates)`;

/** The last month that is over for every listing, as a scalar subquery. */
export const LAST_MONTH_SQL = `(SELECT max(month) FROM (SELECT month FROM est_listing_months GROUP BY month HAVING bool_and(is_past)))`;

/**
 * Statements that create the `est_*` tables no assumption changes, in order.
 * Each is a separate statement so a failure names the table.
 */
export const ESTIMATE_STATEMENTS: [table: string, sql: string][] = [
  [
    'est_run_dates',
    `CREATE OR REPLACE TABLE est_run_dates AS
     SELECT
       min(scrape_date) AS first_run_date,
       max(scrape_date) AS latest_run_date
     FROM airbnb_scrape_runs`,
  ],
  ...NIGHT_STATEMENTS,
  [
    // Quoted nightly price per listing per check-in month.
    'est_quotes',
    `CREATE OR REPLACE TABLE est_quotes AS
     SELECT
       listing_id,
       CAST(date_trunc('month', quote_check_in) AS DATE) AS month,
       count(*) AS quotes,
       median(quote_total / quote_nights) AS quoted_nightly
     FROM airbnb_listing_observations
     WHERE quote_total IS NOT NULL AND quote_nights > 0
     GROUP BY ALL`,
  ],
  [
    'est_listing_rate',
    `CREATE OR REPLACE TABLE est_listing_rate AS
     SELECT
       listing_id,
       median(quote_total / quote_nights) AS quoted_nightly
     FROM airbnb_listing_observations
     WHERE quote_total IS NOT NULL AND quote_nights > 0
     GROUP BY ALL`,
  ],
  [
    // Each listing seen on the latest run's version, with its host,
    // registration, place, parcel and the parcel's owner. The registration is
    // the one it was matched to, or else the one it shows;
    // registration_is_active is about the shown one only. The place is the
    // dwelling the listing rents out: a listing can show the registration of
    // another one, and then the registration says nothing about where it is.
    'est_listings',
    `CREATE OR REPLACE TABLE est_listings AS
     WITH latest AS (
       SELECT *
       FROM listings
       QUALIFY row_number() OVER (PARTITION BY listing_id ORDER BY valid_from DESC) = 1
     ),
     -- One parcel per listing: the dwellings a listing rents out together are neighbors.
     rented AS (
       SELECT source_id::BIGINT AS listing_id, min(parcel_id) AS parcel_id
       FROM dwelling_links
       WHERE source = 'listing'
       GROUP BY 1
     ),
     -- A license can name no parcel, or its owner's; the link says where the dwelling is.
     registered AS (
       SELECT r.*, k.parcel_id AS dwelling_parcel_id
       FROM registrations r
       LEFT JOIN (SELECT source_id AS registration_id, min(parcel_id) AS parcel_id FROM dwelling_links WHERE source = 'registration' GROUP BY 1) k
         USING (registration_id)
     ),
     joined AS (
       SELECT
         l.listing_id, l.name, l.url, l.listing_type, l.bedrooms, l.guest_capacity,
         l.host_id, l.is_active, l.registration_id, l.claims_exempt, l.location_subtitle,
         l.location_lat, l.location_lng, l.location_is_exact,
         m.registration_id AS matched_registration_id,
         CASE WHEN m.registration_id IS NULL THEN r.is_active END AS registration_is_active,
         CASE WHEN m.registration_id IS NOT NULL THEN r.is_active END AS matched_registration_is_active,
         d.parcel_id IS NOT NULL AND r.dwelling_parcel_id IS DISTINCT FROM d.parcel_id AS is_elsewhere,
         CASE WHEN is_elsewhere THEN NULL ELSE r.registered_address END AS registered_address,
         CASE WHEN is_elsewhere THEN p.community_council ELSE coalesce(r.community_council, p.community_council) END AS community_council,
         CASE WHEN is_elsewhere OR r.geocoded_lat IS NULL THEN p.centroid_lat ELSE r.geocoded_lat END AS geocoded_lat,
         CASE WHEN is_elsewhere OR r.geocoded_lat IS NULL THEN p.centroid_lon ELSE r.geocoded_lng END AS geocoded_lng,
         p.parcel_id, p.parcel_type,
         p.total_living_units, p.owner_name, p.owner_city, p.owner_state,
         p.exemption_types_all, p.appraised_total_value,
         g.lodging_kind, g.lodging_name
       FROM latest l
       LEFT JOIN listing_registration_matches m USING (listing_id)
       LEFT JOIN registered r ON r.registration_id = coalesce(m.registration_id, l.registration_id)
       LEFT JOIN rented d ON d.listing_id = l.listing_id
       LEFT JOIN property_parcels p ON p.parcel_id = coalesce(d.parcel_id, r.parcel_id)
       LEFT JOIN listing_lodgings g ON g.listing_id = l.listing_id
     )
     SELECT
       * EXCLUDE (is_elsewhere),
       coalesce(geocoded_lat, location_lat) AS lat,
       coalesce(geocoded_lng, location_lng) AS lng,
       ${COUNCIL_AREA} AS area,
       CASE
         WHEN lodging_kind IS NOT NULL OR listing_type = ${sqlLiteral('hotel_room' satisfies ListingType)} THEN 'Hotel or hostel'
         WHEN listing_type = ${sqlLiteral('entire_home' satisfies ListingType)} THEN 'Entire home'
         WHEN listing_type IN ${sqlList(['private_room', 'shared_room'] satisfies ListingType[])} THEN 'Room'
         ELSE 'Unknown'
       END AS listing_kind,
       try_cast(regexp_extract(bedrooms, '^(\\d+)', 1) AS INTEGER) AS bedroom_count,
       CASE
         WHEN owner_name IS NULL THEN 'Unknown'
         WHEN regexp_matches(owner_name, ${sqlLiteral(COMPANY_WORDS)}) THEN 'Company'
         WHEN regexp_matches(owner_name, ${sqlLiteral(TRUST_WORDS)}) THEN 'Trust'
         ELSE 'Individual'
       END AS owner_kind,
       CASE
         WHEN owner_name IS NULL THEN 'Unknown'
         WHEN upper(trim(owner_state)) = 'AK' AND upper(trim(owner_city)) IN ${sqlList(MUNI_CITIES)} THEN 'In the Muni'
         WHEN upper(trim(owner_state)) = 'AK' THEN 'Elsewhere in Alaska'
         ELSE 'Outside Alaska'
       END AS owner_mailing,
       ${claimsHomeSql('exemption_types_all')} AS owner_occupied_exemption
     FROM joined`,
  ],
];

/** A statement that makes a table. */
export type Statement = { name: string; sql: string };

const tables = (statements: [table: string, sql: string][]): Statement[] => statements.map(([name, sql]) => ({ name, sql }));

/** Statements that create the tables that follow the assumptions, in order. */
export const assumedStatements = ({ pricePercent }: Assumptions): Statement[] => [
  ...tables([
    [
      // One row per listing per month with calendar data.
      'est_listing_months',
      `CREATE OR REPLACE TABLE est_listing_months AS
     WITH counts AS (
       SELECT
         listing_id,
         month,
         bool_and(is_past) AS is_past,
         count(*) AS nights,
         count(*) FILTER (WHERE state = 'available') AS nights_available,
         count(*) FILTER (WHERE state = 'unsold') AS nights_unsold,
         count(*) - sum(offered) AS nights_blocked,
         sum(offered) AS nights_offered,
         sum(offered_high) AS nights_offered_high,
         sum(booked_low) AS nights_booked_low,
         sum(booked) AS nights_booked,
         sum(booked_high) AS nights_booked_high,
         -- The same, with nights of long stays counted at their share of the price.
         sum(booked_low * price_share) AS nights_paid_low,
         sum(booked * price_share) AS nights_paid,
         sum(booked_high * price_share) AS nights_paid_high
       FROM est_nights
       GROUP BY ALL
     )
     SELECT
       c.*,
       coalesce(q.quoted_nightly, r.quoted_nightly) AS nightly_rate,
       q.quoted_nightly IS NOT NULL AS rate_from_month,
       -- Booked nights over nights offered: those open, unsold or booked.
       nights_booked_low / nullif(nights_offered, 0) AS occupancy_low,
       nights_booked / nullif(nights_offered, 0) AS occupancy,
       nights_booked_high / nullif(nights_offered_high, 0) AS occupancy_high,
       nights_paid_low * coalesce(q.quoted_nightly, r.quoted_nightly) * ${pricePercent / 100} AS revenue_low,
       nights_paid * coalesce(q.quoted_nightly, r.quoted_nightly) * ${pricePercent / 100} AS revenue,
       nights_paid_high * coalesce(q.quoted_nightly, r.quoted_nightly) * ${pricePercent / 100} AS revenue_high
     FROM counts c
     LEFT JOIN est_quotes q USING (listing_id, month)
     LEFT JOIN est_listing_rate r USING (listing_id)`,
    ],
    FREHM_STATEMENT,
    LISTING_USE_STATEMENT,
  ]),
];
