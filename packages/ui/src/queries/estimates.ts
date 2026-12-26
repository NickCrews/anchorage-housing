/** What the pages that explain the estimates show: one listing's sums and calendar, and totals over all of them. */
import { MODEL_COLUMNS, type Model } from '@anchorage-housing/booking-model/assumptions';
import { LAST_MONTH_SQL } from '@anchorage-housing/booking-model/estimates';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

import type { Query } from './database';

type Row = Record<string, unknown>;

/** A listing id from a link, which may not be a number. */
const idSql = (listing: string) => `TRY_CAST(${sqlLiteral(listing)} AS BIGINT)`;

/** One listing's numbers for the last full month. */
export const lastMonthOfSql = (listing: string, model: Model): Query<Row> => {
  const { booked, occupancy, revenue, offered } = MODEL_COLUMNS[model];
  return `
  SELECT l.name, m.month, m.nights::INTEGER AS nights, m.nights_available::INTEGER AS open, m.${booked} AS booked, m.${offered} AS offered,
    m.nightly_rate AS price, m.rate_from_month, m.${occupancy} AS occupancy, m.${revenue} AS revenue
  FROM est_listing_months m JOIN est_listings l USING (listing_id)
  WHERE m.month = ${LAST_MONTH_SQL} AND m.listing_id = ${idSql(listing)}`;
};

export interface Typical {
  month: number;
  occupancy: number;
  revenue: number;
  total: number;
}

/** The typical listing in the last full month, and what all of them earned together. */
export const typicalSql = (model: Model): Query<Typical> => {
  const { occupancy, revenue } = MODEL_COLUMNS[model];
  return `
  SELECT any_value(month) AS month, median(${occupancy}) AS occupancy, median(${revenue}) AS revenue, sum(${revenue}) AS total
  FROM est_listing_months WHERE month = ${LAST_MONTH_SQL}`;
};

/** Active listings by status, but those too new to have one, with the share that have a booking ahead. */
export const STATUSES_SQL: Query<{ status: string; n: number; ahead: number }> = `
  SELECT u.status, count(*) AS n, avg((u.nights_booked_ahead > 0)::INT) AS ahead
  FROM est_listing_use u JOIN est_listings l USING (listing_id)
  WHERE l.is_active AND u.status <> ${sqlLiteral('Too new to say')} GROUP BY 1`;

/** How the average dwelling listed whole spends its nights, over those with four weeks on record. */
export const DWELLING_USE_SQL: Query<{ n: number; guests: number; unsold: number; closed: number; frehm: number }> = `
  SELECT count(*) AS n, avg(guest_share) / 100 AS guests, avg(unsold_share) / 100 AS unsold, avg(closed_share) / 100 AS closed,
    count(*) FILTER (WHERE dwelling_frehm = 'Yes') AS frehm
  FROM records_dwellings WHERE use_nights >= 28`;

/** Nights each side of the latest run that a timeline shows. */
const BEFORE = 45;
const AFTER = 15;
const LATEST = 'SELECT latest_run_date FROM est_run_dates';
const SHOWN = `BETWEEN (${LATEST}) - ${BEFORE} AND (${LATEST}) + ${AFTER}`;

/** What the model makes of each night of a listing's timeline, and any reviewed stay that ended on it. */
export const timelineNightsSql = (listing: string): Query<Row> => `
  SELECT night_date AS night, s.state, s.closed_on AS closed, s.closing_checkout AS ends, s.reviewed, s.shared, n.booked,
    c.checkout IS NOT NULL AS checkout, c.min_nights AS least, c.max_nights AS most, f.first_read
  FROM est_night_states s JOIN est_nights n USING (listing_id, night_date)
  LEFT JOIN est_reviewed_stays c ON c.listing_id = s.listing_id AND c.checkout = s.night_date
  LEFT JOIN (
    SELECT listing_id, night_date, min(valid_from) AS first_read
    FROM airbnb_calendar_status WHERE listing_id = ${idSql(listing)} GROUP BY ALL
  ) f ON f.listing_id = s.listing_id AND f.night_date = s.night_date
  WHERE s.listing_id = ${idSql(listing)} AND s.night_date ${SHOWN} ORDER BY s.night_date`;

/** When each night of the timeline was open: from the run that first saw it so until the one that no longer did. */
export const timelineOpenSql = (listing: string): Query<{ night: number; from: number; until: number | null }> => `
  SELECT night_date AS night, valid_from AS "from", valid_to AS until
  FROM airbnb_calendar_status WHERE listing_id = ${idSql(listing)} AND available AND night_date ${SHOWN}`;

/** The days we looked, starting before the first night a timeline shows. */
export const TIMELINE_RUNS_SQL: Query<{ run: number }> = `
  SELECT DISTINCT scrape_date AS run FROM airbnb_scrape_runs WHERE scrape_date >= (${LATEST}) - ${BEFORE + 10} ORDER BY run`;

/** Listings whose timelines show the most kinds of night, in an order that is the same on every visit. */
export const TIMELINE_EXAMPLES_SQL: Query<{ id: string }> = `
  SELECT n.listing_id::VARCHAR AS id
  FROM est_nights n JOIN est_listings l USING (listing_id)
  WHERE l.is_active AND l.listing_kind = 'Entire home' AND n.night_date ${SHOWN}
    AND EXISTS (FROM est_reviewed_stays s WHERE s.listing_id = n.listing_id AND s.checkout BETWEEN (${LATEST}) - ${BEFORE} AND (${LATEST}))
  GROUP BY n.listing_id
  HAVING count(*) FILTER (WHERE n.state = 'booked_observed') BETWEEN 8 AND 35
  ORDER BY count(DISTINCT n.state) DESC, hash(n.listing_id)
  LIMIT 40`;
