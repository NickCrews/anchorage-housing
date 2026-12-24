/**
 * What each night of a listing's calendar is taken to mean, as SQL. Airbnb
 * publishes one bit per night, available or not, so whether a guest took a
 * night that closed is worked out from how it closed:
 *
 * - A night's state is the last one read on a run *before* that night.
 *   Airbnb closes most nights on their own date, booked or not.
 * - A **closing** is consecutive nights that closed between the same two
 *   runs. One booking closes its nights together, so back-to-back stays are
 *   separate closings however long the calendar stays closed. Nights already
 *   closed when first read are one closing for each unbroken stretch.
 * - A closing shorter than the listing's own minimum stay cannot be a stay. It
 *   is a gap nobody can book, or the host's notice cutoff passing.
 * - A closing longer than `stayNights` is the host's.
 * - Every other closing is a booking.
 *
 * The evidence for each rule is in docs/research/occupancy-backtest.
 */

/** How many days ahead a notice cutoff is looked for. */
const MAX_NOTICE_DAYS = 7;
/** A listing has a cutoff at a lead time if at least this share of the nights still open closed on reaching it. */
const NOTICE_SHARE = 0.5;
/** How many nights must have reached a lead time for that share to mean anything. */
const NOTICE_MIN_NIGHTS = 8;

/**
 * Tables no assumption changes. `est_night_history` has one row per listing per
 * night with calendar data from a run before the night. Past nights are
 * settled; future nights are on the books.
 */
export const NIGHT_STATEMENTS: [table: string, sql: string][] = [
  [
    'est_night_history',
    `CREATE OR REPLACE TABLE est_night_history AS
     WITH readings AS (
       SELECT listing_id, night_date, available, min_nights, valid_from,
         max(valid_from) FILTER (WHERE available) OVER (PARTITION BY listing_id, night_date) AS last_open
       FROM airbnb_calendar_status
       -- Of two readings on one day, the later is the one that held.
       WHERE valid_from < night_date AND valid_to IS DISTINCT FROM valid_from
     ),
     nights AS (
       SELECT listing_id, night_date,
         arg_max(available, valid_from) AS available,
         any_value(last_open) IS NOT NULL AS seen_open,
         min(valid_from) FILTER (WHERE NOT available AND valid_from > coalesce(last_open, DATE '1970-01-01')) AS closed_on,
         coalesce(arg_max(min_nights, valid_from) FILTER (WHERE available), arg_max(min_nights, valid_from), 1) AS min_nights
       FROM readings
       GROUP BY ALL
     ),
     -- Keep the nights calendar_current keeps: it drops inactive listings' frozen future nights.
     kept AS (
       SELECT n.* FROM nights n SEMI JOIN calendar_current c USING (listing_id, night_date)
     ),
     keyed AS (
       SELECT *,
         night_date - CAST(row_number() OVER (PARTITION BY listing_id, available, seen_open, closed_on ORDER BY night_date) AS INTEGER) AS closing_key
       FROM kept
     ),
     closings AS (
       SELECT *,
         CAST(count(*) OVER closing AS INTEGER) AS closing_nights,
         min(min_nights) OVER closing AS closing_min_nights,
         max(night_date) OVER closing AS closing_end
       FROM keyed
       WINDOW closing AS (PARTITION BY listing_id, available, seen_open, closed_on, closing_key)
     ),
     runs AS (
       SELECT night_date, max(r.scrape_date) AS read_on
       FROM (SELECT DISTINCT night_date FROM kept) JOIN (SELECT DISTINCT scrape_date FROM airbnb_scrape_runs) r ON r.scrape_date < night_date
       GROUP BY night_date
     )
     SELECT
       listing_id,
       night_date,
       CAST(date_trunc('month', night_date) AS DATE) AS month,
       night_date < (SELECT latest_run_date FROM est_run_dates) AS is_past,
       available,
       seen_open,
       CASE WHEN NOT available THEN closed_on END AS closed_on,
       CASE WHEN NOT available THEN closing_nights END AS closing_nights,
       CASE WHEN NOT available THEN closing_nights < closing_min_nights END AS under_min_stay,
       CASE WHEN NOT available THEN closing_end - closed_on END AS closing_end_lead,
       CAST(night_date - read_on AS INTEGER) AS days_unread
     FROM closings JOIN runs USING (night_date)`,
  ],
  [
    // How many days before a night each listing stops taking bookings, 0 where no cutoff shows.
    'est_listing_notice',
    `CREATE OR REPLACE TABLE est_listing_notice AS
     WITH runs AS (SELECT DISTINCT scrape_date FROM airbnb_scrape_runs),
     leads AS (SELECT CAST(unnest(range(1, ${MAX_NOTICE_DAYS + 1})) AS INTEGER) AS lead_days),
     reached AS (
       SELECT h.listing_id, d.lead_days, count(*) AS nights, avg(CAST(coalesce(h.closed_on = h.night_date - d.lead_days, false) AS INTEGER)) AS share_closed
       FROM est_night_history h
       CROSS JOIN leads d
       SEMI JOIN runs a ON a.scrape_date = h.night_date - d.lead_days
       SEMI JOIN runs b ON b.scrape_date = h.night_date - d.lead_days - 1
       WHERE h.is_past AND h.seen_open AND (h.available OR h.closed_on >= h.night_date - d.lead_days)
       GROUP BY ALL
     )
     SELECT listing_id, max(lead_days) AS notice_days
     FROM reached
     WHERE nights >= ${NOTICE_MIN_NIGHTS} AND share_closed >= ${NOTICE_SHARE}
     GROUP BY listing_id`,
  ],
];

/**
 * What a night can be:
 *
 * - `available`: open when last read
 * - `unsold`: closed, but not by a stay: nobody came, though it had been on offer
 * - `booked_observed`: booked, and seen to close
 * - `booked_inferred`: already closed when first read, in a stretch short enough to be guests
 * - `long_closing`: longer than a usual stay, though a long stay could explain it. Only the high estimate counts it as booked
 * - `blocked`: closed by the host
 */
export type NightState = 'available' | 'unsold' | 'booked_observed' | 'booked_inferred' | 'long_closing' | 'blocked';

/**
 * How much longer than one stay a stretch already closed when first read may
 * be, and how much longer the high estimate lets every closing be. A first
 * reading cannot tell back-to-back stays apart.
 */
const SLACK = 2;

/** Each night with its state. */
export const statesView = (stayNights: number): string =>
  `CREATE OR REPLACE VIEW est_night_states AS
   SELECT h.listing_id, h.night_date, h.month, h.is_past, h.closed_on, h.seen_open, h.days_unread,
     CASE
       WHEN h.available THEN 'available'
       WHEN h.under_min_stay THEN 'unsold'
       WHEN h.seen_open AND h.closing_end_lead <= n.notice_days THEN 'unsold'
       WHEN h.seen_open AND h.closing_nights <= ${stayNights} THEN 'booked_observed'
       WHEN NOT h.seen_open AND h.closing_nights <= ${stayNights * SLACK} THEN 'booked_inferred'
       WHEN h.closing_nights <= ${stayNights * SLACK} * CASE WHEN h.seen_open THEN 1 ELSE ${SLACK} END THEN 'long_closing'
       ELSE 'blocked'
     END AS state
   FROM est_night_history h
   LEFT JOIN est_listing_notice n USING (listing_id)`;

/** The longest gap between runs that the late bookings are measured over. */
const MAX_UNREAD_DAYS = 10;

/**
 * Bookings made after the last run before a night are never seen, and runs
 * have been up to ten days apart. Nights read the day before show how many
 * such bookings to expect: `est_late_bookings` has, for a night still open
 * some days before, the chance it was booked by the day before, per unit of
 * the listing's own booked share (`est_listing_demand`).
 */
export const LATE_STATEMENTS: [table: string, sql: string][] = [
  [
    'est_listing_demand',
    `CREATE OR REPLACE TABLE est_listing_demand AS
     SELECT listing_id,
       count(*) FILTER (WHERE state LIKE 'booked%') / count(*) AS booked_share
     FROM est_night_states
     WHERE is_past AND days_unread = 1 AND state NOT IN ('blocked', 'long_closing')
     GROUP BY listing_id`,
  ],
  [
    'est_late_bookings',
    `CREATE OR REPLACE TABLE est_late_bookings AS
     WITH runs AS (SELECT DISTINCT scrape_date FROM airbnb_scrape_runs),
     days AS (SELECT CAST(unnest(range(2, ${MAX_UNREAD_DAYS + 1})) AS INTEGER) AS days_unread)
     SELECT d.days_unread, count(*) AS nights,
       count(*) FILTER (WHERE s.state LIKE 'booked%') / nullif(sum(booked_share), 0) AS booked_per_share
     FROM est_night_states s
     JOIN est_listing_demand USING (listing_id)
     CROSS JOIN days d
     SEMI JOIN runs r ON r.scrape_date = s.night_date - d.days_unread
     WHERE s.is_past AND s.days_unread = 1 AND (s.state = 'available' OR (s.seen_open AND s.closed_on > s.night_date - d.days_unread))
     GROUP BY d.days_unread`,
  ],
];

/**
 * `est_nights`: each night with its state and how much of a booked night each
 * estimate counts it as. That is 0 or 1, but for a past night last read open
 * days before, which the middle and high estimates count as its chance of a
 * late booking.
 */
export const nightsView = (): string =>
  `CREATE OR REPLACE VIEW est_nights AS
   SELECT s.listing_id, s.night_date, s.month, s.is_past, s.state,
     CASE WHEN s.state = 'booked_observed' THEN 1.0 ELSE 0.0 END::DOUBLE AS booked_low,
     (CASE WHEN s.state LIKE 'booked%' THEN 1.0 ELSE s.late END)::DOUBLE AS booked,
     (CASE WHEN s.state LIKE 'booked%' OR s.state = 'long_closing' THEN 1.0 ELSE s.late END)::DOUBLE AS booked_high
   FROM (
     SELECT n.*,
       CASE WHEN n.is_past AND n.state = 'available' THEN least(coalesce(b.booked_per_share * d.booked_share, 0), 1) ELSE 0 END AS late
     FROM est_night_states n
     LEFT JOIN est_late_bookings b ON b.days_unread = least(n.days_unread, ${MAX_UNREAD_DAYS})
     LEFT JOIN est_listing_demand d USING (listing_id)
   ) s`;
