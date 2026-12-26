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
 * - Guests who review on Airbnb are dated by their checkout, so a review says a
 *   stay ended that day, and its stay length how many nights it had. Those nights
 *   were booked, whatever the calendar showed. A closing is split where a reviewed
 *   stay in it began or ended.
 * - Any other closing has a chance of being a stay, `STAY_CHANCE`, from its length
 *   and how it closed, less if its listing's guests usually leave reviews and none
 *   came. A night counts as that much of a booked night.
 * - A night last read open has a small chance of a late booking.
 *
 * The evidence is in docs/research/occupancy-backtest.
 */

import type { StayLength } from '@anchorage-housing/utils/airbnbValues';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

/**
 * The chance that a closing was a stay, by kind of closing, fitted to the
 * reviews guests left on the day it ended (`backtest/evaluate.py`). `short` is taken
 * to be 1 and the others are relative to it, so all of them may be a little high.
 */
export const STAY_CHANCE = {
  /** Shorter than the listing's minimum stay: a gap, or a stay the host allowed anyway. */
  gap: 0.15,
  /** Up to `SHORT_NIGHTS`, seen to close on the day before it began: a late booking, or the host giving up on the night. */
  dayBefore: 0.75,
  /** Any other up to `SHORT_NIGHTS`. */
  short: 1,
  /** Up to `LONG_NIGHTS`. */
  long: 0.7,
  /** Up to `LONGEST_NIGHTS`. */
  longest: 0.5,
  /** Up to `SHORT_NIGHTS` left of a closing that a reviewed stay had the rest of. */
  rest: 0.5,
} as const;
/**
 * What is left of the chance of a closing of up to `SHORT_NIGHTS` when another listing of the host closed for
 * the same nights between the same two runs: one stay shown twice, or the host closing both. Fitted like `STAY_CHANCE`.
 */
export const SHARED_CLOSING = 0.75;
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

/** The nights each of Airbnb's stay lengths can mean, from closings that ended with a review. */
export const STAY_LENGTH_NIGHTS: Record<StayLength, { min: number; max: number | null }> = {
  'one-night': { min: 1, max: 1 },
  'few-nights': { min: 2, max: 6 },
  'about-a-week': { min: 7, max: 10 },
  'over-a-week': { min: 10, max: null },
};

/** Airbnb shows a guest's review once the host has reviewed them too, or after this many days. */
export const REVIEW_HIDDEN_DAYS = 14;
/** How many closings' worth of the average listing's reviews a listing's own habit is blended with. */
const HABIT_PRIOR_CLOSINGS = 4;
/**
 * The chance that a past night read open the day before was booked after that, per
 * unit of the listing's own booked share. Fitted like `STAY_CHANCE`, on nights read open that a review followed.
 */
export const SAME_DAY_PER_SHARE = 0.25;

/** How many days ahead a notice cutoff is looked for. */
const MAX_NOTICE_DAYS = 7;
/** A listing has a cutoff at a lead time if at least this share of the nights still open closed on reaching it. */
const NOTICE_SHARE = 0.5;
/** How many nights must have reached a lead time for that share to mean anything. */
const NOTICE_MIN_NIGHTS = 8;

const stayNights = (bound: 'min' | 'max'): string =>
  `CASE stay_length ${Object.entries(STAY_LENGTH_NIGHTS)
    .map(([length, nights]) => `WHEN ${sqlLiteral(length)} THEN ${nights[bound] ?? 'NULL'}`)
    .join(' ')} END`;

/**
 * Tables no assumption changes. `est_night_history` has one row per listing per
 * night with calendar data from a run before the night. Past nights are
 * settled; future nights are on the books.
 */
const HISTORY_STATEMENTS: [table: string, sql: string][] = [
  [
    // One row per listing per day a reviewed stay ended, with the fewest and most nights it had (NULL when not known).
    'est_reviewed_stays',
    `CREATE OR REPLACE TABLE est_reviewed_stays AS
     SELECT listing_id,
       CAST(created_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/Anchorage' AS DATE) AS checkout,
       coalesce(max(${stayNights('min')}), 1) AS min_nights,
       CASE WHEN bool_and(coalesce(stay_length <> 'over-a-week', false)) THEN max(${stayNights('max')}) END AS max_nights
     FROM airbnb_reviews
     GROUP BY ALL`,
  ],
  [
    // The checkouts of each listing that would show a review by now if the guest left one.
    'est_reviews_known',
    `CREATE OR REPLACE TABLE est_reviews_known AS
     WITH stored AS (SELECT listing_id, count(*) AS reviews, min(created_at) AS oldest FROM airbnb_reviews GROUP BY listing_id)
     SELECT r.listing_id,
       CASE WHEN coalesce(any_value(s.reviews), 0) >= arg_max(r.review_count, r.scrape_date) THEN DATE '1970-01-01' ELSE CAST(any_value(s.oldest) AS DATE) + 1 END AS known_from,
       max(r.scrape_date) - ${REVIEW_HIDDEN_DAYS + 1} AS known_to
     FROM airbnb_review_reads r LEFT JOIN stored s USING (listing_id)
     GROUP BY r.listing_id`,
  ],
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
         CAST(count(*) OVER closing AS INTEGER) AS whole_nights,
         min(min_nights) OVER closing AS closing_min_nights,
         max(night_date) OVER closing AS whole_end
       FROM keyed
       WINDOW closing AS (PARTITION BY listing_id, available, seen_open, closed_on, closing_key)
     ),
     -- A reviewed stay's checkout starts a new part of a closing, and so does the earliest night it can have begun,
     -- unless the reviewed guest before was still there.
     cuts AS (
       SELECT listing_id, checkout AS night_date, checkout FROM est_reviewed_stays
       UNION ALL
       SELECT listing_id, checkout - max_nights, checkout
       FROM (SELECT *, lag(checkout, 1, DATE '1970-01-01') OVER (PARTITION BY listing_id ORDER BY checkout) AS before FROM est_reviewed_stays)
       WHERE checkout - max_nights > before
     ),
     -- A stay that ended after the closing did was not in it, so it does not cut it.
     cut_nights AS (
       SELECT DISTINCT c.listing_id, c.night_date
       FROM closings c JOIN cuts k ON k.listing_id = c.listing_id AND k.night_date = c.night_date
       WHERE k.checkout <= c.whole_end + 1
     ),
     parts AS (
       SELECT c.*,
         count(k.night_date) OVER (PARTITION BY c.listing_id, c.available, c.seen_open, c.closed_on, c.closing_key ORDER BY c.night_date) AS part
       FROM closings c LEFT JOIN cut_nights k USING (listing_id, night_date)
     ),
     split AS (
       SELECT *,
         CAST(count(*) OVER part AS INTEGER) AS closing_nights,
         max(night_date) OVER part AS closing_end
       FROM parts
       WINDOW part AS (PARTITION BY listing_id, available, seen_open, closed_on, closing_key, part)
     ),
     -- Nights a review shows were booked.
     reviewed AS (
       SELECT DISTINCT listing_id, CAST(unnest(range(checkout - min_nights, checkout, INTERVAL 1 DAY)) AS DATE) AS night_date FROM est_reviewed_stays
     ),
     runs AS (
       SELECT night_date, max(r.scrape_date) AS read_on
       FROM (SELECT DISTINCT night_date FROM kept) JOIN (SELECT DISTINCT scrape_date FROM airbnb_scrape_runs) r ON r.scrape_date < night_date
       GROUP BY night_date
     )
     SELECT
       s.listing_id,
       s.night_date,
       CAST(date_trunc('month', s.night_date) AS DATE) AS month,
       s.night_date < (SELECT latest_run_date FROM est_run_dates) AS is_past,
       available,
       seen_open,
       CASE WHEN NOT available THEN closed_on END AS closed_on,
       CASE WHEN NOT available THEN closing_nights END AS closing_nights,
       CASE WHEN NOT available THEN whole_nights < closing_min_nights END AS under_min_stay,
       CASE WHEN NOT available THEN whole_end - closed_on END AS closing_end_lead,
       CASE WHEN NOT available THEN closing_end + 1 END AS closing_checkout,
       CASE WHEN NOT available THEN closing_nights < whole_nights END AS is_part,
       r.night_date IS NOT NULL OR (NOT available AND e.checkout IS NOT NULL) AS reviewed,
       -- Whether a stay that ended with the closing, or after the night if it was open, would show its review by now.
       -- The end of a part just before a reviewed stay is a guess, so no review there means little. Nor does one
       -- on open nights that a later review ends a stretch of: hidden reviews are predicted worse if it counts.
       coalesce(closing_end = whole_end AND (CASE WHEN available THEN s.night_date ELSE closing_end END) + 1 BETWEEN w.known_from AND w.known_to, false) AS review_known,
       CASE WHEN NOT available THEN closing_min_nights END AS closing_min_nights,
       CAST(s.night_date - read_on AS INTEGER) AS days_unread
     FROM split s
     JOIN runs USING (night_date)
     LEFT JOIN reviewed r USING (listing_id, night_date)
     LEFT JOIN est_reviewed_stays e ON e.listing_id = s.listing_id AND e.checkout = s.closing_end + 1
     LEFT JOIN est_reviews_known w ON w.listing_id = s.listing_id`,
  ],
  [
    // Closings seen on more than one listing of a host: the same nights, between the same two runs.
    'est_shared_closings',
    `CREATE OR REPLACE TABLE est_shared_closings AS
     WITH hosts AS (SELECT listing_id, arg_max(host_id, valid_from) AS host_id FROM listings GROUP BY listing_id),
     closings AS (
       SELECT h.listing_id, any_value(o.host_id) AS host_id, closed_on, closing_end_lead, count(*) AS nights
       FROM est_night_history h JOIN hosts o USING (listing_id)
       WHERE NOT h.available AND h.seen_open AND NOT h.under_min_stay AND o.host_id IS NOT NULL
       GROUP BY h.listing_id, closed_on, closing_end_lead
     )
     SELECT listing_id, closed_on, closing_end_lead
     FROM closings
     QUALIFY count(*) OVER (PARTITION BY host_id, closed_on, closing_end_lead, nights) > 1`,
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
  [
    // How often each listing's stays are reviewed, from its short closings, blended with the average.
    'est_review_habit',
    `CREATE OR REPLACE TABLE est_review_habit AS
     WITH short AS (
       SELECT DISTINCT listing_id, closing_checkout, reviewed
       FROM est_night_history
       WHERE NOT available AND seen_open AND NOT is_part AND NOT under_min_stay AND closing_nights <= ${SHORT_NIGHTS} AND review_known
         AND closing_end_lead > closing_nights
     ),
     average AS (SELECT coalesce(avg(CAST(reviewed AS INTEGER)), 0) AS share FROM short)
     SELECT k.listing_id,
       (count(*) FILTER (WHERE s.reviewed) + ${HABIT_PRIOR_CLOSINGS} * any_value(a.share)) / (count(s.listing_id) + ${HABIT_PRIOR_CLOSINGS}) AS review_share
     FROM est_reviews_known k CROSS JOIN average a LEFT JOIN short s ON s.listing_id = k.listing_id
     GROUP BY k.listing_id`,
  ],
];

/**
 * What a night can be:
 *
 * - `available`: open when last read
 * - `unsold`: closed in a gap too short to book, or at the listing's cutoff: nobody came, though it had been on offer
 * - `booked_observed`: seen to close, in a short closing or one a review shows was a stay
 * - `booked_inferred`: the same, but already closed when first read, or open until a review showed it was booked
 * - `long_closing`: in a closing of more than `SHORT_NIGHTS` with no review: a long stay, or the host's
 * - `blocked`: in a closing too long for a stay
 */
export type NightState = 'available' | 'unsold' | 'booked_observed' | 'booked_inferred' | 'long_closing' | 'blocked';

/** The chance a stay happened if no review of it came: less than `chance`, the more so the larger the share of stays that are reviewed. */
export const chanceUnreviewed = (chance: number, reviewShare: number): number => (chance * (1 - reviewShare)) / (1 - chance * reviewShare);

export type ExampleClosing = {
  nights: number;
  minNights: number;
  /** Whether it was seen to close on the day before its first night. */
  closedDayBefore: boolean;
  /** Reviewed, with Airbnb's stay length or none; or no review came; or too soon to tell. */
  review: StayLength | 'reviewed' | 'none' | 'unknown';
  /** The share of the listing's stays that are reviewed. */
  reviewShare: number;
};

/** The chance each night of one closing was booked, as the statements below work it out, for a page that explains them. */
export function exampleChances({ nights, minNights, closedDayBefore, review, reviewShare }: ExampleClosing): number[] {
  const byLength = (length: number, short: number) =>
    length > LONGEST_NIGHTS ? 0 : length > LONG_NIGHTS ? STAY_CHANCE.longest : length > SHORT_NIGHTS ? STAY_CHANCE.long : short;
  if (review === 'none' || review === 'unknown') {
    const chance = nights < minNights ? STAY_CHANCE.gap : byLength(nights, closedDayBefore ? STAY_CHANCE.dayBefore : STAY_CHANCE.short);
    return Array<number>(nights).fill(review === 'none' ? chanceUnreviewed(chance, reviewShare) : chance);
  }
  const stay = Math.min(nights, (review === 'reviewed' ? null : STAY_LENGTH_NIGHTS[review].max) ?? nights);
  const rest = nights < minNights ? STAY_CHANCE.gap : byLength(nights - stay, STAY_CHANCE.rest);
  return [...Array<number>(nights - stay).fill(rest), ...Array<number>(stay).fill(1)];
}

/** The chance `p` that there was a stay, given that no review of it came, where one would show by now. */
const unreviewed = (p: string): string => `(CASE WHEN review_known THEN (${p}) * (1 - review_share) / (1 - (${p}) * review_share) ELSE ${p} END)`;

/** Each night with its state, and the chance that a closing it is part of was a stay. */
const STATES = `CREATE OR REPLACE TABLE est_night_states AS
   WITH states AS (
     SELECT h.* EXCLUDE (review_known), h.seen_open AND c.listing_id IS NOT NULL AS shared, h.review_known AND r.review_share IS NOT NULL AS review_known, coalesce(r.review_share, 0) AS review_share,
       CASE
         WHEN h.reviewed THEN CASE WHEN h.available OR NOT h.seen_open THEN 'booked_inferred' ELSE 'booked_observed' END
         WHEN h.available THEN 'available'
         WHEN h.under_min_stay OR (h.seen_open AND h.closing_end_lead <= n.notice_days) THEN 'unsold'
         WHEN h.closing_nights > ${LONGEST_NIGHTS} THEN 'blocked'
         WHEN h.closing_nights > ${SHORT_NIGHTS} THEN 'long_closing'
         WHEN h.seen_open THEN 'booked_observed'
         ELSE 'booked_inferred'
       END AS state
     FROM est_night_history h
     LEFT JOIN est_listing_notice n USING (listing_id)
     LEFT JOIN est_review_habit r USING (listing_id)
     LEFT JOIN est_shared_closings c ON c.listing_id = h.listing_id AND c.closed_on = h.closed_on AND c.closing_end_lead = h.closing_end_lead
   ),
   chances AS (
     SELECT *,
       (CASE
         WHEN reviewed THEN 1
         WHEN state = 'unsold' AND under_min_stay THEN ${STAY_CHANCE.gap}
         WHEN state IN ('available', 'unsold', 'blocked') THEN 0
         WHEN state = 'long_closing' THEN CASE WHEN closing_nights <= ${LONG_NIGHTS} THEN ${STAY_CHANCE.long} ELSE ${STAY_CHANCE.longest} END
         WHEN is_part THEN ${STAY_CHANCE.rest}
         WHEN seen_open AND closing_end_lead = closing_nights THEN ${STAY_CHANCE.dayBefore}
         ELSE ${STAY_CHANCE.short}
       END * CASE WHEN shared AND NOT reviewed AND state = 'booked_observed' THEN ${SHARED_CLOSING} ELSE 1 END)::DOUBLE AS kind_chance
     FROM states
   )
   SELECT *,
     CASE WHEN reviewed THEN 1 ELSE ${unreviewed('kind_chance')} END AS stay_chance,
     -- A listing that takes only long stays is quoted for them, discount included.
     (CASE
       ${LONG_STAY_PRICES.map(({ nights, share }) => `WHEN closing_nights >= ${nights} THEN CASE WHEN closing_min_nights >= ${nights} THEN 1 ELSE ${share} END`).join(' ')}
       ELSE 1
     END)::DOUBLE AS price_share
   FROM chances`;

/** The longest gap between runs that the late bookings are measured over. */
const MAX_UNREAD_DAYS = 10;

/**
 * Bookings made after the last run before a night are never seen, and runs
 * have been up to ten days apart. Nights read the day before show how many
 * such bookings to expect: `est_late_bookings` has, for a night still open
 * some days before, the chance it was booked by the day before, per unit of
 * the listing's own booked share (`est_listing_demand`). Only reviews show those
 * booked later still (`SAME_DAY_PER_SHARE`).
 */
const LATE_STATEMENTS: [table: string, sql: string][] = [
  [
    'est_listing_demand',
    `CREATE OR REPLACE TABLE est_listing_demand AS
     SELECT listing_id,
       avg(kind_chance) AS booked_share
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
       coalesce(sum(s.kind_chance) FILTER (WHERE NOT s.available), 0) / nullif(sum(booked_share), 0) AS booked_per_share
     FROM est_night_states s
     JOIN est_listing_demand USING (listing_id)
     CROSS JOIN days d
     SEMI JOIN runs r ON r.scrape_date = s.night_date - d.days_unread
     WHERE s.is_past AND s.days_unread = 1 AND (s.available OR (s.seen_open AND s.closed_on > s.night_date - d.days_unread))
     GROUP BY d.days_unread`,
  ],
];

/**
 * `est_nights`: each night with its state, how much of a booked night each
 * estimate counts it as, and how much of a night on offer.
 *
 * - `booked`, the middle estimate, is the chance that a guest booked it: its
 *   closing's, or that of a late booking for a past night last read open days before.
 * - `booked_low` counts only short closings we saw happen, and nights a review shows were booked.
 * - `booked_high` counts every closing that could be a stay as one.
 * - `price_share` is what the night earns if booked, as a share of the listing's usual price.
 * - A night in a long closing was on offer if a guest took it, and otherwise the
 *   host's, so `offered` is the same chance.
 */
const NIGHTS = `CREATE OR REPLACE TABLE est_nights AS
   SELECT s.listing_id, s.night_date, s.month, s.is_past, s.state, s.price_share,
     CASE WHEN s.reviewed THEN 1 WHEN s.state = 'booked_observed' THEN s.stay_chance ELSE 0 END::DOUBLE AS booked_low,
     (s.stay_chance + s.late)::DOUBLE AS booked,
     (CASE WHEN s.state LIKE 'booked%' OR s.state = 'long_closing' THEN 1 ELSE s.stay_chance + s.late END)::DOUBLE AS booked_high,
     (CASE s.state WHEN 'blocked' THEN 0 WHEN 'long_closing' THEN s.stay_chance ELSE 1 END)::DOUBLE AS offered,
     (CASE s.state WHEN 'blocked' THEN 0 ELSE 1 END)::DOUBLE AS offered_high
   FROM (
     SELECT * EXCLUDE (late), ${unreviewed('late')} AS late
     FROM (
       SELECT n.*,
         -- Booked by the day before, or else after that.
         CASE WHEN n.is_past AND n.state = 'available' THEN 1 - (1 - least(coalesce(b.booked_per_share * d.booked_share, 0), 1)) * (1 - ${SAME_DAY_PER_SHARE} * coalesce(d.booked_share, 0)) ELSE 0 END AS late
       FROM est_night_states n
       LEFT JOIN est_late_bookings b ON b.days_unread = least(n.days_unread, ${MAX_UNREAD_DAYS})
       LEFT JOIN est_listing_demand d USING (listing_id)
     )
   ) s`;

/** Statements that create every table above, in order. No assumption of the reader's changes them. */
export const NIGHT_STATEMENTS: [table: string, sql: string][] = [...HISTORY_STATEMENTS, ['est_night_states', STATES], ...LATE_STATEMENTS, ['est_nights', NIGHTS]];
