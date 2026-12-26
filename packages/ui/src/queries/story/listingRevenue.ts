import { NO_GUESTS_SQL } from '@anchorage-housing/booking-model/estimates';

import type { Query } from '../database';
import { listingMonthsSql } from './listings';

export interface RevenueSummary {
  listings: number;
  p20: number;
  p50: number;
  p80: number;
  /** Listings that probably had no guests. */
  zero: number;
  /** The top tenth of listings' share of the money. */
  topShare: number;
  p50Low: number;
  p50High: number;
}

/** What listings earned in a month. Those with no price have no estimate and are left out. */
export const revenueSummarySql = (month: string): Query<RevenueSummary> => `
  WITH m AS (${listingMonthsSql(month)}),
  ranked AS (SELECT *, ntile(10) OVER (ORDER BY revenue DESC) AS decile FROM m WHERE revenue IS NOT NULL)
  SELECT
    count(*)::INT AS listings,
    quantile_cont(revenue, 0.2) AS p20,
    quantile_cont(revenue, 0.5) AS p50,
    quantile_cont(revenue, 0.8) AS p80,
    count(*) FILTER (WHERE ${NO_GUESTS_SQL})::INT AS zero,
    sum(revenue) FILTER (WHERE decile = 1) / sum(revenue) AS "topShare",
    quantile_cont(revenue_low, 0.5) AS "p50Low",
    quantile_cont(revenue_high, 0.5) AS "p50High"
  FROM ranked`;
