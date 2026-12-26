/**
 * What a listing and a dwelling are used for, as estimates. Occupancy says how
 * well a listing sells the nights it offers, so it cannot say why a listing
 * sold none, and it has no answer for a listing that offers none. These do:
 *
 * - A listing's **status**: whether it has guests, is open without any, or is
 *   closed by its host. An abandoned listing drops out of Airbnb's search, so it
 *   stops being active and needs no status.
 * - A dwelling's **nights**, all of them, split between guests, on offer
 *   but unsold, and closed by the host. Unsold nights were probably empty. On a
 *   closed night the owner, a tenant or nobody may have slept there. FREHM's two
 *   tests read this split.
 */

import { FREH_BOOKED_NIGHTS, FREH_OFFERED_NIGHTS, FREH_WINDOW_NIGHTS, FREHM_MIN_NIGHTS } from './freh.ts';

/** The past nights a listing's status looks at: one season. */
export const STATUS_WINDOW_NIGHTS = 90;

/** In the order they take colors. */
export const LISTING_STATUS = ['Has guests', 'Open, no bookings', 'Closed by host', 'Too new to say'] as const;

/**
 * One row per listing with past nights on record: its nights in the window, what
 * is ahead, and its status. It has guests if some night is at least as likely as
 * not to have been booked.
 */
export const LISTING_USE_STATEMENT: [table: string, sql: string] = [
  'est_listing_use',
  `CREATE OR REPLACE TABLE est_listing_use AS
   WITH counts AS (
     SELECT
       listing_id,
       count(*) FILTER (WHERE recent) AS nights,
       count(*) FILTER (WHERE recent AND booked >= 0.5) AS nights_booked,
       coalesce(sum(1 - offered) FILTER (WHERE recent), 0) AS nights_closed,
       count(*) FILTER (WHERE NOT is_past AND booked >= 0.5) AS nights_booked_ahead,
       count(*) FILTER (WHERE NOT is_past AND state = 'available') AS nights_open_ahead
     FROM (SELECT *, is_past AND night_date >= (SELECT latest_run_date - ${STATUS_WINDOW_NIGHTS} FROM est_run_dates) AS recent FROM est_nights)
     GROUP BY listing_id
   )
   SELECT *,
     CASE
       WHEN nights_booked > 0 THEN 'Has guests'
       WHEN nights < ${FREHM_MIN_NIGHTS} THEN 'Too new to say'
       WHEN nights_closed <= nights / 2 THEN 'Open, no bookings'
       ELSE 'Closed by host'
     END AS status
   FROM counts`,
];

/**
 * One row per dwelling an active listing rents out whole, alone or with other
 * dwellings. A guest through any of its listings is a guest in it, so
 * nights that several of its listings show as booked count once.
 */
export const dwellingUseStatement = (bookedColumn: string): string =>
  `CREATE OR REPLACE TABLE dwelling_use AS
   WITH by_night AS (
     SELECT dl.dwelling_id, n.night_date,
       max(n.${bookedColumn}) AS guests,
       greatest(max(n.offered), max(n.${bookedColumn})) AS offered
     FROM dwelling_listings dl
     JOIN est_listings l USING (listing_id)
     JOIN est_nights n USING (listing_id)
     WHERE l.is_active AND l.listing_kind = 'Entire home' AND dl.room IS NULL
       AND n.is_past AND n.night_date >= (SELECT latest_run_date - ${FREH_WINDOW_NIGHTS} FROM est_run_dates)
     GROUP BY ALL
   ),
   counts AS (
     SELECT dwelling_id, count(*)::INTEGER AS use_nights, sum(guests) AS guest_nights, sum(offered) AS offered_nights
     FROM by_night GROUP BY dwelling_id
   )
   SELECT dwelling_id, use_nights,
     round(100 * guest_nights / use_nights) AS guest_share,
     round(100 * (offered_nights - guest_nights) / use_nights) AS unsold_share,
     round(100 * (use_nights - offered_nights) / use_nights) AS closed_share,
     CASE
       WHEN use_nights < ${FREHM_MIN_NIGHTS} THEN 'Unknown'
       WHEN offered_nights / use_nights >= ${FREH_OFFERED_NIGHTS} / ${FREH_WINDOW_NIGHTS} AND guest_nights / use_nights >= ${FREH_BOOKED_NIGHTS} / ${FREH_WINDOW_NIGHTS} THEN 'Yes'
       ELSE 'No'
     END AS dwelling_frehm
   FROM counts`;
