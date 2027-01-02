import { bookedNightCol, MODEL_COLUMNS, type Model } from '@anchorage-housing/booking-model/assumptions';
import { FIRST_MONTH_SQL, LAST_MONTH_SQL } from '@anchorage-housing/booking-model/estimates';

import type { Query } from './database';
import { NOT_ON_AIRBNB } from './coverage.ts';
import { DWELLING_TYPE } from './records';

/**
 * What the reports know of each dwelling with an active Airbnb listing: what it
 * is, when it is booked and what it earns. They count dwellings, not listings,
 * so one listed twice counts once. They read `who_listings` (`owners.ts`). Their
 * nights start with the first month whose calendars were read from its first day.
 */

/** How many nights ahead the reports look. Calendars further ahead say little about bookings. */
const AHEAD = `(SELECT latest_run_date + 60 FROM est_run_dates)`;

/** Each listing's dwellings, with how many it rents out together. */
const LISTED = `SELECT listing_id, dwelling_id, community_council, is_whole, count(*) OVER (PARTITION BY listing_id) AS shared FROM who_listings`;

/**
 * Each dwelling's months. Its listings as a whole share its nights, so it takes
 * the one that earned most. Listings of its rooms add up. A listing of several
 * dwellings counts an equal part of its earnings for each, and all of its nights.
 */
const monthsSql = (model: Model) => {
  const { revenue, booked, offered } = MODEL_COLUMNS[model];
  return `
  SELECT dwelling_id, community_council, month, is_past, nights, booked, offered, revenue, low, high
  FROM (
    SELECT w.dwelling_id, w.community_council, w.listing_id, e.month, e.is_past, e.nights::DOUBLE AS nights, e.${booked}::DOUBLE AS booked, e.${offered}::DOUBLE AS offered,
      coalesce(e.${revenue}, 0) / w.shared AS revenue, coalesce(e.revenue_low, 0) / w.shared AS low, coalesce(e.revenue_high, 0) / w.shared AS high
    FROM (${LISTED}) w JOIN est_listing_months e ON e.listing_id::VARCHAR = w.listing_id
    WHERE w.is_whole
    UNION ALL
    SELECT w.dwelling_id, any_value(w.community_council), 'rooms', e.month, bool_and(e.is_past), max(e.nights), least(max(e.nights), sum(e.${booked})), least(max(e.nights), sum(e.${offered})),
      sum(coalesce(e.${revenue}, 0) / w.shared), sum(coalesce(e.revenue_low, 0) / w.shared), sum(coalesce(e.revenue_high, 0) / w.shared)
    FROM (${LISTED}) w JOIN est_listing_months e ON e.listing_id::VARCHAR = w.listing_id
    WHERE NOT w.is_whole
    GROUP BY w.dwelling_id, e.month
  )
  QUALIFY row_number() OVER (PARTITION BY dwelling_id, month ORDER BY revenue DESC, booked DESC, listing_id) = 1`;
};

export interface Earned {
  id: string;
  /** Estimated earnings over the finished months, and what the low and high estimates make of them. */
  revenue: number;
  low: number;
  high: number;
  /** Nights on record in those months, and how many were booked, and were booked or open to guests. */
  nights: number;
  booked: number;
  offered: number;
}

/** What each dwelling earned over the finished months. */
export const dwellingEarningsSql = (model: Model): Query<Earned> => `
  SELECT dwelling_id AS id, sum(revenue) AS revenue, sum(low) AS low, sum(high) AS high, sum(nights) AS nights, sum(booked) AS booked, sum(offered) AS offered
  FROM (${monthsSql(model)}) WHERE month BETWEEN ${FIRST_MONTH_SQL} AND ${LAST_MONTH_SQL}
  GROUP BY 1`;

export interface CouncilMonth {
  council: string | null;
  month: number;
  /** Every night of the month is over. */
  finished: boolean;
  dwellings: number;
  revenue: number;
  low: number;
  high: number;
  nights: number;
  booked: number;
  offered: number;
}

/** Every month from the first whose calendars were read from its first day, and any that is over soon, by community council. Those not over hold only the bookings made so far. */
export const councilMonthsSql = (model: Model): Query<CouncilMonth> => `
  SELECT community_council AS council, month, month <= ${LAST_MONTH_SQL} AS finished, count(DISTINCT dwelling_id)::INTEGER AS dwellings, sum(revenue) AS revenue, sum(low) AS low, sum(high) AS high,
    sum(nights) AS nights, sum(booked) AS booked, sum(offered) AS offered
  FROM (${monthsSql(model)}) WHERE month >= ${FIRST_MONTH_SQL} AND month + INTERVAL 1 MONTH <= ${AHEAD} GROUP BY ALL ORDER BY month, council`;

/** What each dwelling is, and what guests are asked to pay. */
export interface Facts {
  id: string;
  type: string | null;
  /** 0 is a studio. Null for one listed only by the room. */
  bedrooms: number | null;
  lng: number | null;
  lat: number | null;
  /** `Yes` for one that is mainly a short-term rental, by the FREHM test. Null for one listed only by the room. */
  mainly: 'Yes' | 'No' | 'Unknown' | null;
  /** The middle price asked for a night in the whole dwelling, before fees and tax, of the months that have begun. */
  price: number | null;
  /** When a guest first reviewed any of its listings. */
  started: number | null;
}
export const DWELLING_FACTS_SQL: Query<Facts> = `
  SELECT r.id, r.dwelling_type AS type, r.bedrooms, r.lng, r.lat, r.dwelling_frehm AS mainly, p.price, f.started
  FROM records_dwellings r
  JOIN (SELECT DISTINCT dwelling_id FROM who_listings) d ON d.dwelling_id = r.id
  LEFT JOIN (
    SELECT dwelling_id, median(quoted_nightly / shared) AS price
    FROM (${LISTED}) w JOIN est_quotes q ON q.listing_id::VARCHAR = w.listing_id
    WHERE w.is_whole AND q.month <= (SELECT latest_run_date FROM est_run_dates)
    GROUP BY 1
  ) p ON p.dwelling_id = r.id
  LEFT JOIN (
    SELECT dwelling_id, min(first_review_date) AS started
    FROM who_listings w JOIN airbnb_listing_first_reviews v ON v.listing_id::VARCHAR = w.listing_id
    GROUP BY 1
  ) f ON f.dwelling_id = r.id`;

/** Every dwelling of each type in each community council, listed or not. A parcel's dwellings are of the parcel's type. */
export const TYPE_DWELLINGS_SQL: Query<{ council: string | null; type: string | null; dwellings: number }> = `
  SELECT p.community_council AS council, ${DWELLING_TYPE} AS type, sum(d.dwellings)::INTEGER AS dwellings
  FROM parcel_dwellings d JOIN property_parcels p USING (parcel_id) GROUP BY ALL`;

/** The share of listed nights with a guest, by day of the week, 0 for Sunday, over the nights on record. A dwelling listed twice counts for each listing. */
export const weekdaysSql = (model: Model): Query<{ council: string | null; weekday: number; nights: number; booked: number }> => `
  SELECT w.community_council AS council, dayofweek(n.night_date)::INTEGER AS weekday, count(*)::INTEGER AS nights, sum(n.${bookedNightCol(model)}) AS booked
  FROM who_listings w JOIN est_nights n ON n.listing_id::VARCHAR = w.listing_id
  WHERE n.is_past AND n.night_date >= ${FIRST_MONTH_SQL} GROUP BY ALL ORDER BY council, weekday`;

export interface CouncilNight {
  council: string | null;
  night: number;
  past: boolean;
  dwellings: number;
  capacity: number;
}
/**
 * Each night's dwellings with a guest in each community council, and how many guests those dwellings have
 * room for. A night in several listings of one dwelling counts once. Nights ahead hold the bookings made so far.
 */
export const guestNightsSql = (model: Model): Query<CouncilNight> => {
  const booked = `n.${bookedNightCol(model)}`;
  return `
  WITH each AS (
    SELECT n.night_date, n.is_past, w.community_council, w.dwelling_id,
      coalesce(max(${booked}) FILTER (WHERE w.is_whole), 0) AS whole, coalesce(max(${booked} * l.guest_capacity / w.shared) FILTER (WHERE w.is_whole), 0) AS whole_guests,
      least(1, coalesce(sum(${booked}) FILTER (WHERE NOT w.is_whole), 0)) AS rooms, coalesce(sum(${booked} * l.guest_capacity) FILTER (WHERE NOT w.is_whole), 0) AS room_guests
    FROM (${LISTED}) w JOIN est_nights n ON n.listing_id::VARCHAR = w.listing_id JOIN est_listings l ON l.listing_id = n.listing_id
    WHERE n.night_date >= ${FIRST_MONTH_SQL} AND n.night_date < ${AHEAD}
    GROUP BY ALL
  )
  SELECT community_council AS council, night_date AS night, is_past AS past, sum(greatest(whole, rooms)) AS dwellings, sum(greatest(whole_guests, room_guests)) AS capacity
  FROM each GROUP BY ALL ORDER BY night, council`;
};

/** The days of the finished months, and on how many of them the calendars were read. */
export const DAYS_READ_SQL: Query<{ days: number; looked: number }> = `
  SELECT date_diff('day', m.first, m.until)::INTEGER AS days, count(DISTINCT r.scrape_date)::INTEGER AS looked
  FROM (SELECT ${FIRST_MONTH_SQL} AS first, ${LAST_MONTH_SQL} + INTERVAL 1 MONTH AS until) m
  LEFT JOIN airbnb_scrape_runs r ON r.scrape_date >= m.first AND r.scrape_date < m.until
  GROUP BY ALL`;

/** Active registrations, and those that no active Airbnb listing shows or was matched to. */
export const REGISTRATIONS_SQL: Query<{ active: number; elsewhere: number }> = `
  SELECT count(*)::INTEGER AS active,
    count(*) FILTER (WHERE ${NOT_ON_AIRBNB})::INTEGER AS elsewhere
  FROM registrations_active`;

/** The parcels under the dwellings listed whole, as the rent model reads them. */
export const listedParcelsSql = (columns: string): Query<Record<string, unknown>> => `
  SELECT w.dwelling_id AS id, ${columns}
  FROM (SELECT DISTINCT dwelling_id, parcel_id FROM who_listings WHERE is_whole) w JOIN property_parcels p USING (parcel_id)`;
