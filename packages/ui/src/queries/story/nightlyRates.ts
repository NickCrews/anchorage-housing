import type { Query } from '../database';
import { BEDROOMS_SQL, selectedListingsSql, type Selection } from './listings';

export type RateGroup = 'month' | 'bedrooms' | 'area' | 'kind';

/** The SQL key and sort for each grouping of `est_quotes q` joined to `est_listings l`. */
const GROUP_SQL: Record<RateGroup, { key: string; sort: string }> = {
  month: { key: "strftime(q.month, '%Y-%m-%d')", sort: 'min(q.month)' },
  bedrooms: { key: BEDROOMS_SQL, sort: "min(CASE WHEN l.bedrooms ILIKE 'studio%' THEN 0 ELSE coalesce(least(l.bedroom_count, 5), 99) END)" },
  area: { key: 'l.area', sort: 'l.area' },
  kind: { key: 'l.listing_kind', sort: 'l.listing_kind' },
};

interface Rates {
  p20: number;
  p50: number;
  p80: number;
  mean: number;
}
const RATES_SQL = `
    quantile_cont(quoted_nightly, 0.2) AS p20, quantile_cont(quoted_nightly, 0.5) AS p50,
    quantile_cont(quoted_nightly, 0.8) AS p80, avg(quoted_nightly) AS mean`;

/** Asking prices for stays that start in a month, each listing counted once. */
export const rateSummarySql = (month: string): Query<Rates> => `SELECT ${RATES_SQL} FROM est_quotes WHERE month = DATE '${month}'`;

/** The typical price of an entire home by bedrooms. */
export const rateByBedroomsSql = (month: string): Query<{ studio: number; two: number; four: number }> => `
  SELECT
    median(quoted_nightly) FILTER (WHERE l.bedrooms ILIKE 'studio%' OR l.bedroom_count = 1) AS studio,
    median(quoted_nightly) FILTER (WHERE l.bedroom_count = 2) AS two,
    median(quoted_nightly) FILTER (WHERE l.bedroom_count >= 4) AS four
  FROM est_quotes q JOIN est_listings l USING (listing_id)
  WHERE q.month = DATE '${month}' AND l.listing_kind = 'Entire home'`;

/** The typical price in each area. */
export const rateByAreaSql = (month: string): Query<{ girdwood: number; bowl: number; eagle: number }> => `
  SELECT
    median(quoted_nightly) FILTER (WHERE l.area = 'Girdwood') AS girdwood,
    median(quoted_nightly) FILTER (WHERE l.area = 'Anchorage Bowl') AS bowl,
    median(quoted_nightly) FILTER (WHERE l.area = 'Eagle River–Chugiak') AS eagle
  FROM est_quotes q JOIN est_listings l USING (listing_id)
  WHERE q.month = DATE '${month}'`;

/** Asking prices of the selected listings by group: every month, or the groups within `month`. */
export const rateGroupsSql = (group: RateGroup, month: string, selection: Selection): Query<Rates & { key: string; listings: number }> => `
  SELECT ${GROUP_SQL[group].key} AS key, count(*)::INT AS listings, ${RATES_SQL}
  FROM est_quotes q JOIN est_listings l USING (listing_id)
  WHERE ${group === 'month' ? 'true' : `q.month = DATE '${month}'`} AND ${selectedListingsSql(selection, 'l')}
  GROUP BY key ORDER BY ${GROUP_SQL[group].sort}`;
