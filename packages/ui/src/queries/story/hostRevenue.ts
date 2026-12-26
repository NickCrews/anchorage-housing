import { revenueCol, type Model } from '@anchorage-housing/booking-model/assumptions';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

import type { Query } from '../database';
import { selectedListingsSql, type Selection } from './listings';

/** Anchorage host listing portfolio sizes, as bins. Where a casual host ends is the reader's call. */
const SIZE_BIN = `CASE
  WHEN listings = 1 THEN '1'
  WHEN listings = 2 THEN '2'
  WHEN listings <= 5 THEN '3–5'
  WHEN listings <= 10 THEN '6–10'
  ELSE '11+'
END`;

/**
 * CTEs for one month's listings with calendar data. `h` has the listings and
 * revenue of each host or co-host, so a listing counts for everyone who runs
 * it; `largest` has each listing once, with how many the largest of them runs.
 */
const hostsSql = (month: string, model: Model, where = 'true') => `
  g AS (
    SELECT c.manager, c.name, listing_id, coalesce(m.${revenueCol(model)}, 0) AS revenue
    FROM est_listing_months m
    JOIN est_listings l USING (listing_id)
    JOIN est_listing_managers c USING (listing_id)
    WHERE m.month = DATE '${month}' AND ${where}
  ),
  h AS (
    SELECT manager, any_value(name) AS name, count(*) AS listings, sum(revenue) AS revenue
    FROM g GROUP BY manager
  ),
  largest AS (
    SELECT listing_id, any_value(g.revenue) AS revenue, max(h.listings) AS listings
    FROM g JOIN h USING (manager) GROUP BY listing_id
  )
`;

export interface HostSummary {
  hosts: number;
  /** Those with one listing: their share of hosts, and of the money, for listings run only by them. */
  singleShareHosts: number;
  singleShareRevenue: number;
  /** Those with six or more, and the listings any of them runs. */
  bigShareHosts: number;
  bigShareRevenue: number;
  topHostId: string;
  topHostName: string;
  topHostListings: number;
  topHostRevenue: number;
}

export const hostSummarySql = (month: string): Query<HostSummary> => `
  WITH ${hostsSql(month, 'middle')},
  r AS (
    SELECT sum(revenue) FILTER (WHERE listings = 1) / sum(revenue) AS single,
           sum(revenue) FILTER (WHERE listings >= 6) / sum(revenue) AS big
    FROM largest
  )
  SELECT
    count(*)::INT AS hosts,
    count(*) FILTER (WHERE listings = 1) / count(*) AS "singleShareHosts",
    (SELECT single FROM r) AS "singleShareRevenue",
    count(*) FILTER (WHERE listings >= 6) / count(*) AS "bigShareHosts",
    (SELECT big FROM r) AS "bigShareRevenue",
    arg_max(manager, revenue) AS "topHostId",
    arg_max(coalesce(name, '(unnamed)'), revenue) AS "topHostName",
    arg_max(listings, revenue)::INT AS "topHostListings",
    max(revenue) AS "topHostRevenue"
  FROM h`;

/** Each size of host, smallest first, with its share of hosts, listings and earnings. */
export const hostSizesSql = (month: string, model: Model, selection: Selection): Query<{ size: string; hosts: number; listings: number; revenue: number }> => `
  WITH ${hostsSql(month, model, selectedListingsSql(selection, 'l'))},
  people AS (SELECT ${SIZE_BIN} AS size, min(listings) AS smallest, count(*) AS n FROM h GROUP BY size),
  run AS (SELECT ${SIZE_BIN} AS size, count(*) AS n, sum(revenue) AS revenue FROM largest GROUP BY size)
  SELECT size,
    people.n / sum(people.n) OVER () AS hosts,
    coalesce(run.n, 0) / sum(run.n) OVER () AS listings,
    coalesce(run.revenue, 0) / nullif(sum(run.revenue) OVER (), 0) AS revenue
  FROM people LEFT JOIN run USING (size) ORDER BY smallest`;

/** The hosts whose listings earned the most, with their share of what all listings earned. */
export const topHostsSql = (month: string, model: Model, selection: Selection): Query<{ hostId: string; hostName: string; listings: number; revenue: number; share: number }> => `
  WITH ${hostsSql(month, model, selectedListingsSql(selection, 'l'))}
  SELECT manager AS "hostId", coalesce(name, '(unnamed)') AS "hostName", listings::INT AS listings, revenue,
    revenue / nullif((SELECT sum(revenue) FROM largest), 0) AS share
  FROM h
  ORDER BY revenue DESC LIMIT 40`;

export const hostNameSql = (manager: string): Query<{ name: string | null }> => `SELECT any_value(name) AS name FROM est_listing_managers WHERE manager = ${sqlLiteral(manager)}`;

/** What one host's listings earned each month: the seven that earned most by name, and the rest together. */
export const hostMonthsSql = (manager: string, model: Model): Query<{ month: number; listingName: string; revenue: number; isPast: boolean }> => `
  WITH m AS (
    SELECT m.month, l.listing_id, l.name, coalesce(m.${revenueCol(model)}, 0) AS revenue, m.is_past
    FROM est_listing_months m JOIN est_listings l USING (listing_id)
    WHERE l.listing_id IN (SELECT listing_id FROM est_listing_managers WHERE manager = ${sqlLiteral(manager)})
  ),
  top AS (SELECT listing_id FROM m GROUP BY listing_id ORDER BY sum(revenue) DESC LIMIT 7)
  SELECT month,
    CASE WHEN listing_id IN (SELECT listing_id FROM top) THEN name ELSE 'Other listings' END AS "listingName",
    sum(revenue) AS revenue, bool_and(is_past) AS "isPast"
  FROM m GROUP BY ALL ORDER BY month`;
