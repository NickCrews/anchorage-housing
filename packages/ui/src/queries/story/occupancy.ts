import { MODEL_COLUMNS, type Model } from '@anchorage-housing/booking-model/assumptions';

import type { Query } from '../database';
import { listingMonthsSql, selectedListingsSql, type Selection } from './listings';

export interface OccupancySummary {
  listings: number;
  p20: number;
  p50: number;
  p80: number;
  p50Low: number;
  p50High: number;
  /** Nights closed by hosts, as a share of all. */
  blockedShare: number;
  /** Listings closed for more than half the month. */
  mostlyBlocked: number;
}

export const occupancySummarySql = (month: string): Query<OccupancySummary> => `
  SELECT count(*)::INT AS listings,
    quantile_cont(occupancy, 0.2) AS p20, quantile_cont(occupancy, 0.5) AS p50,
    quantile_cont(occupancy, 0.8) AS p80,
    quantile_cont(occupancy_low, 0.5) AS "p50Low", quantile_cont(occupancy_high, 0.5) AS "p50High",
    sum(nights_blocked) / sum(nights) AS "blockedShare",
    count(*) FILTER (WHERE nights_blocked > nights / 2)::INT AS "mostlyBlocked"
  FROM (${listingMonthsSql(month)})`;

/** Active entire-home listings, the most nights any has on record, and how many are FREHM under each model. */
export const FREHM_SUMMARY_SQL: Query<{ entireHomes: number; nights: number; low: number; middle: number; high: number }> = `
  SELECT count(*) FILTER (WHERE f.model = 'middle')::INT AS "entireHomes",
    max(f.nights)::INT AS nights,
    count(*) FILTER (WHERE f.model = 'low' AND f.is_frehm)::INT AS low,
    count(*) FILTER (WHERE f.model = 'middle' AND f.is_frehm)::INT AS middle,
    count(*) FILTER (WHERE f.model = 'high' AND f.is_frehm)::INT AS high
  FROM est_listing_frehm f JOIN est_listings l USING (listing_id)
  WHERE l.is_active AND f.is_entire_home`;

/** Active listings without guests lately, by why. */
export const NO_GUESTS_LATELY_SQL: Query<{ closed: number; open: number }> = `
  SELECT count(*) FILTER (WHERE u.status = 'Closed by host')::INT AS closed, count(*) FILTER (WHERE u.status = 'Open, no bookings')::INT AS open
  FROM est_listing_use u JOIN est_listings l USING (listing_id) WHERE l.is_active`;

/** The selected listings' nights by what became of them, which add up to one per listing with a calendar that night. */
export const nightsSql = (selection: Selection): Query<{ night: number; booked: number; inferred: number; blocked: number; unsold: number; available: number }> => `
  SELECT n.night_date AS night,
    round(sum(booked_low))::INT AS booked,
    round(sum(booked - booked_low))::INT AS inferred,
    round(sum(1 - offered))::INT AS blocked,
    round(coalesce(sum(offered - booked) FILTER (WHERE state <> 'available'), 0))::INT AS unsold,
    round(coalesce(sum(offered - booked) FILTER (WHERE state = 'available'), 0))::INT AS available
  FROM est_nights n
  WHERE n.night_date < (SELECT latest_run_date + INTERVAL 120 DAY FROM est_run_dates) AND ${selectedListingsSql(selection, 'n')}
  GROUP BY ALL ORDER BY night`;

export const occupancyByMonthSql = (model: Model, selection: Selection): Query<{ month: number; p20: number; p50: number; p80: number; p50Low: number; p50High: number; isPast: boolean }> => {
  const { occupancy } = MODEL_COLUMNS[model];
  return `
  SELECT m.month,
    quantile_cont(${occupancy}, 0.2) AS p20, quantile_cont(${occupancy}, 0.5) AS p50, quantile_cont(${occupancy}, 0.8) AS p80,
    quantile_cont(occupancy_low, 0.5) AS "p50Low", quantile_cont(occupancy_high, 0.5) AS "p50High",
    bool_and(m.is_past) AS "isPast"
  FROM est_listing_months m
  WHERE ${selectedListingsSql(selection, 'm')} AND m.month <= (SELECT latest_run_date + INTERVAL 300 DAY FROM est_run_dates)
  GROUP BY m.month ORDER BY m.month`;
};

/** Listings by FREHM. */
export const frehmCountsSql = ({ table, predicate }: Selection): Query<{ value: string; n: number }> => `
  SELECT "FREHM?" AS value, count(*)::INT AS n FROM ${table} WHERE ${predicate} GROUP BY ALL`;
