import { revenueCol, type Model } from '@anchorage-housing/booking-model/assumptions';

import type { Query } from '../database';
import { listingMonthsSql, selectedListingsSql, type Selection } from './listings';

export interface OwnerSummary {
  listings: number;
  /** Listings with a known owner, which every share below is of. */
  matched: number;
  /** Owned by a person whose tax bill goes to the Muni. */
  muniIndividual: number;
  company: number;
  companyRevenue: number;
  /** Whose tax bill goes outside the Muni. */
  outside: number;
  outsideRevenue: number;
}

export const ownerSummarySql = (month: string): Query<OwnerSummary> => `
  WITH m AS (${listingMonthsSql(month)}),
  k AS (SELECT * FROM m WHERE owner_kind <> 'Unknown')
  SELECT (SELECT count(*) FROM m)::INT AS listings, count(*)::INT AS matched,
    count(*) FILTER (WHERE owner_kind = 'Individual' AND owner_mailing = 'In the Muni') / count(*) AS "muniIndividual",
    count(*) FILTER (WHERE owner_kind = 'Company') / count(*) AS company,
    sum(revenue) FILTER (WHERE owner_kind = 'Company') / sum(revenue) AS "companyRevenue",
    count(*) FILTER (WHERE owner_mailing <> 'In the Muni') / count(*) AS outside,
    sum(revenue) FILTER (WHERE owner_mailing <> 'In the Muni') / sum(revenue) AS "outsideRevenue"
  FROM k`;

export type OwnerMetric = 'listings' | 'revenue';

/** The selected listings, or what they earned, by the kind of owner and where its tax bill goes. */
export const ownerGroupsSql = (metric: OwnerMetric, month: string, model: Model, selection: Selection): Query<{ kind: string; mailing: string; v: number }> => `
  SELECT owner_kind AS kind, owner_mailing AS mailing, ${metric === 'listings' ? 'count(*)' : `coalesce(sum(${revenueCol(model)}), 0)`} AS v
  FROM (${listingMonthsSql(month, selectedListingsSql(selection, 'l'))})
  WHERE owner_kind <> 'Unknown' GROUP BY ALL`;

/** The owners of the most selected listings. */
export const topOwnersSql = (month: string, model: Model, selection: Selection): Query<{ owner: string; kind: string; mailing: string; listings: number; parcels: number; revenue: number }> => `
  SELECT owner_name AS owner, any_value(owner_kind) AS kind, any_value(owner_city || ', ' || owner_state) AS mailing,
    count(*)::INT AS listings, count(DISTINCT parcel_id)::INT AS parcels, coalesce(sum(${revenueCol(model)}), 0) AS revenue
  FROM (${listingMonthsSql(month, selectedListingsSql(selection, 'l'))}) WHERE owner_name IS NOT NULL
  GROUP BY owner_name ORDER BY listings DESC, revenue DESC LIMIT 40`;
