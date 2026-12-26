import { revenueCol, type Model } from '@anchorage-housing/booking-model/assumptions';
import { NO_GUESTS_SQL, ROOM_TAX_RATE } from '@anchorage-housing/booking-model/estimates';

import type { Query } from '../database';
import { listingMonthsSql, selectedListingsSql, type Selection } from './listings';

/** The room tax on what the summed listings earned. */
const taxSql = (revenue: string) => `${ROOM_TAX_RATE} * sum(${revenue})`;

export interface TaxSummary {
  listings: number;
  tax: number;
  taxLow: number;
  taxHigh: number;
  /** The share of the money the top fifth and bottom half of listings earned. */
  top20: number;
  bottom50: number;
  /** Listings that probably had no guests. */
  zero: number;
}

export const taxSummarySql = (month: string): Query<TaxSummary> => `
  WITH m AS (${listingMonthsSql(month)}),
  r AS (SELECT *, ntile(100) OVER (ORDER BY coalesce(revenue, 0) DESC) AS pctile FROM m)
  SELECT count(*)::INT AS listings,
    ${taxSql('revenue')} AS tax, ${taxSql('revenue_low')} AS "taxLow", ${taxSql('revenue_high')} AS "taxHigh",
    sum(revenue) FILTER (WHERE pctile <= 20) / sum(revenue) AS top20,
    sum(revenue) FILTER (WHERE pctile > 50) / sum(revenue) AS bottom50,
    count(*) FILTER (WHERE ${NO_GUESTS_SQL})::INT AS zero
  FROM r`;

/** What each selected listing earned, most first. */
export const revenuesSql = (month: string, model: Model, selection: Selection): Query<{ v: number }> =>
  `SELECT coalesce(${revenueCol(model)}, 0) AS v FROM (${listingMonthsSql(month, selectedListingsSql(selection, 'l'))}) ORDER BY v DESC`;

/** Points on the Lorenz curve of revenues given most first: the share of all revenue the top share of listings earned. */
export function lorenzCurve(revenues: number[], points = 200): { listings: number; revenue: number; even: number }[] {
  const total = revenues.reduce((sum, v) => sum + v, 0) || 1;
  const curve = [{ listings: 0, revenue: 0, even: 0 }];
  const step = Math.max(1, Math.floor(revenues.length / points));
  let earned = 0;
  revenues.forEach((v, i) => {
    earned += v;
    if ((i + 1) % step !== 0 && i !== revenues.length - 1) return;
    const listings = (i + 1) / revenues.length;
    curve.push({ listings, revenue: earned / total, even: listings });
  });
  return curve;
}

/** Tenths of the selected listings, from the highest earners. */
export const decilesSql = (month: string, model: Model, selection: Selection): Query<{ decile: number; listings: number; revenue: number; share: number; tax: number; nights: number }> => `
  WITH r AS (
    SELECT coalesce(${revenueCol(model)}, 0) AS v, nights_booked, ntile(10) OVER (ORDER BY v DESC) AS decile
    FROM (${listingMonthsSql(month, selectedListingsSql(selection, 'l'))})
  )
  SELECT decile, count(*)::INT AS listings, sum(v) AS revenue, sum(v) / sum(sum(v)) OVER () AS share,
    ${taxSql('v')} AS tax, avg(nights_booked) AS nights
  FROM r GROUP BY decile ORDER BY decile`;

export const taxByMonthSql = (model: Model, selection: Selection): Query<{ month: number; tax: number; low: number; high: number; isPast: boolean }> => `
  SELECT m.month, ${taxSql(revenueCol(model))} AS tax, ${taxSql('revenue_low')} AS low, ${taxSql('revenue_high')} AS high, bool_and(m.is_past) AS "isPast"
  FROM est_listing_months m
  WHERE ${selectedListingsSql(selection, 'm')} AND m.month < (SELECT latest_run_date + INTERVAL 180 DAY FROM est_run_dates)
  GROUP BY m.month ORDER BY m.month`;
