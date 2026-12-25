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
 * - Each closing has a chance of being a stay, `STAY_CHANCE`, from its length
 *   and how it closed. A night counts as that much of a booked night.
 *
 * The evidence is in docs/research/occupancy-backtest.
 */

/**
 * The chance that a closing was a stay, by kind of closing, fitted to the
 * reviews guests left on the day it ended (`backtest/evaluate.py`). `short` is taken
 * to be 1 and the others are relative to it, so all of them may be a little high.
 */
export const STAY_CHANCE = {
  /** Shorter than the listing's minimum stay: a gap, or a stay the host allowed anyway. */
  gap: 0.1,
  /** Up to `SHORT_NIGHTS`, seen to close on the day before it began: a late booking, or the host giving up on the night. */
  dayBefore: 0.75,
  /** Any other up to `SHORT_NIGHTS`. */
  short: 1,
  /** Up to `LONG_NIGHTS`. */
  long: 0.7,
  /** Up to `LONGEST_NIGHTS`. */
  longest: 0.5,
} as const;
export const SHORT_NIGHTS = 7;
export const LONG_NIGHTS = 14;
/** A closing longer than this is the host's. */
export const LONGEST_NIGHTS = 60;

/**
 * What a night of a long stay costs, as a share of a night of a short one: most
 * hosts give weekly and monthly discounts. Measured on quotes for the same
 * listings and first night.
 */
export const LONG_STAY_PRICES = [
  { nights: 28, share: 0.72 },
  { nights: 7, share: 0.84 },
] as const;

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
       CASE WHEN NOT available THEN closing_min_nights END AS closing_min_nights,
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
 * - `unsold`: closed in a gap too short to book, or at the listing's cutoff: nobody came, though it had been on offer
 * - `booked_observed`: in a short closing, and seen to close
 * - `booked_inferred`: in a short closing, already closed when first read
 * - `long_closing`: in a closing of more than `SHORT_NIGHTS`: a long stay, or the host's
 * - `blocked`: in a closing too long for a stay
 */
export type NightState = 'available' | 'unsold' | 'booked_observed' | 'booked_inferred' | 'long_closing' | 'blocked';

/** Each night with its state, and the chance that a closing it is part of was a stay. */
export const STATES_VIEW = `CREATE OR REPLACE VIEW est_night_states AS
   WITH states AS (
     SELECT h.listing_id, h.night_date, h.month, h.is_past, h.closed_on, h.seen_open, h.days_unread, h.closing_nights, h.closing_min_nights, h.under_min_stay,
       h.seen_open AND h.closing_end_lead = h.closing_nights AS closed_day_before,
       CASE
         WHEN h.available THEN 'available'
         WHEN h.under_min_stay OR (h.seen_open AND h.closing_end_lead <= n.notice_days) THEN 'unsold'
         WHEN h.closing_nights > ${LONGEST_NIGHTS} THEN 'blocked'
         WHEN h.closing_nights > ${SHORT_NIGHTS} THEN 'long_closing'
         WHEN h.seen_open THEN 'booked_observed'
         ELSE 'booked_inferred'
       END AS state
     FROM est_night_history h
     LEFT JOIN est_listing_notice n USING (listing_id)
   )
   SELECT *,
     (CASE
       WHEN state = 'unsold' AND under_min_stay THEN ${STAY_CHANCE.gap}
       WHEN state IN ('available', 'unsold', 'blocked') THEN 0
       WHEN state = 'long_closing' THEN CASE WHEN closing_nights <= ${LONG_NIGHTS} THEN ${STAY_CHANCE.long} ELSE ${STAY_CHANCE.longest} END
       WHEN closed_day_before THEN ${STAY_CHANCE.dayBefore}
       ELSE ${STAY_CHANCE.short}
     END)::DOUBLE AS stay_chance,
     -- A listing that takes only long stays is quoted for them, discount included.
     (CASE
       ${LONG_STAY_PRICES.map(({ nights, share }) => `WHEN closing_nights >= ${nights} THEN CASE WHEN closing_min_nights >= ${nights} THEN 1 ELSE ${share} END`).join(' ')}
       ELSE 1
     END)::DOUBLE AS price_share
   FROM states`;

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
       avg(stay_chance) AS booked_share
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
       sum(s.stay_chance) / nullif(sum(booked_share), 0) AS booked_per_share
     FROM est_night_states s
     JOIN est_listing_demand USING (listing_id)
     CROSS JOIN days d
     SEMI JOIN runs r ON r.scrape_date = s.night_date - d.days_unread
     WHERE s.is_past AND s.days_unread = 1 AND (s.state = 'available' OR (s.seen_open AND s.closed_on > s.night_date - d.days_unread))
     GROUP BY d.days_unread`,
  ],
];

/**
 * `est_nights`: each night with its state, how much of a booked night each
 * estimate counts it as, and how much of a night on offer.
 *
 * - `booked`, the middle estimate, is the chance that a guest booked it: its
 *   closing's, or that of a late booking for a past night last read open days before.
 * - `booked_low` counts only short closings we saw happen.
 * - `booked_high` counts every closing that could be a stay as one.
 * - `price_share` is what the night earns if booked, as a share of the listing's usual price.
 * - A night in a long closing was on offer if a guest took it, and otherwise the
 *   host's, so `offered` is the same chance.
 */
export const NIGHTS_VIEW = `CREATE OR REPLACE VIEW est_nights AS
   SELECT s.listing_id, s.night_date, s.month, s.is_past, s.state, s.price_share,
     CASE WHEN s.state = 'booked_observed' THEN s.stay_chance ELSE 0 END::DOUBLE AS booked_low,
     (s.stay_chance + s.late)::DOUBLE AS booked,
     (CASE WHEN s.state LIKE 'booked%' OR s.state = 'long_closing' THEN 1 ELSE s.stay_chance + s.late END)::DOUBLE AS booked_high,
     (CASE s.state WHEN 'blocked' THEN 0 WHEN 'long_closing' THEN s.stay_chance ELSE 1 END)::DOUBLE AS offered,
     (CASE s.state WHEN 'blocked' THEN 0 ELSE 1 END)::DOUBLE AS offered_high
   FROM (
     SELECT n.*,
       CASE WHEN n.is_past AND n.state = 'available' THEN least(coalesce(b.booked_per_share * d.booked_share, 0), 1) ELSE 0 END AS late
     FROM est_night_states n
     LEFT JOIN est_late_bookings b ON b.days_unread = least(n.days_unread, ${MAX_UNREAD_DAYS})
     LEFT JOIN est_listing_demand d USING (listing_id)
   ) s`;
