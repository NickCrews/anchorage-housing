import { revenueCol, type Model } from '@anchorage-housing/booking-model/assumptions';
import { LIVES_THERE_SQL } from '@anchorage-housing/booking-model/listings';

import type { Query } from '../database';
import { selectedListingsSql, type Selection } from './listings';

/** Bedroom bins for entire-home listings; studios count with one bedroom. */
export const BEDROOM_BINS = ['1', '2', '3', '4+'] as const;
export type BedroomBin = (typeof BEDROOM_BINS)[number];

const BEDROOM_BIN_SQL = `CASE
  WHEN l.bedrooms ILIKE 'studio%' OR l.bedroom_count <= 1 THEN '1'
  WHEN l.bedroom_count = 2 THEN '2'
  WHEN l.bedroom_count = 3 THEN '3'
  WHEN l.bedroom_count >= 4 THEN '4+'
END`;

/** What the reader compares: a month under a model, against a long-term rent by bedrooms. */
export interface RentComparison {
  month: string;
  model: Model;
  /** Monthly long-term rent. */
  rent: Record<BedroomBin, number>;
  /** The share of short-term revenue spent earning it. */
  costShare: number;
}

/** Each entire-home listing with a known number of bedrooms: what it netted in the month, and the rent it would fetch. */
const entireHomesSql = ({ month, model, rent, costShare }: RentComparison, where = 'true') => `
  SELECT *, CASE bedroom_bin ${BEDROOM_BINS.map((bin) => `WHEN '${bin}' THEN ${rent[bin]}`).join(' ')} END AS rent
  FROM (
    SELECT m.listing_id, l.name, ${BEDROOM_BIN_SQL} AS bedroom_bin,
      coalesce(m.${revenueCol(model)}, 0) * ${1 - costShare} AS str_net,
      ${LIVES_THERE_SQL} AS lives_there
    FROM est_listing_months m JOIN est_listings l USING (listing_id)
    WHERE m.month = DATE '${month}' AND l.listing_kind = 'Entire home' AND ${where}
  )
  WHERE bedroom_bin IS NOT NULL
`;

/** The share that netted more than the rent. */
const BEATS_SQL = 'count(*) FILTER (WHERE str_net > rent) / count(*)';

export interface RentSummary {
  listings: number;
  beatsRent: number;
  /** The same under the high estimate. */
  beatsRentHigh: number;
  /** Listings whose owner claims the parcel as their home, of those with a known owner. */
  ownerOcc: number;
  withParcel: number;
}

export const rentSummarySql = (comparison: Omit<RentComparison, 'model'>): Query<RentSummary> => `
  WITH h AS (${entireHomesSql({ ...comparison, model: 'middle' })}),
  hi AS (${entireHomesSql({ ...comparison, model: 'high' })})
  SELECT count(*)::INT AS listings,
    ${BEATS_SQL} AS "beatsRent",
    (SELECT ${BEATS_SQL} FROM hi) AS "beatsRentHigh",
    count(*) FILTER (WHERE lives_there = 'Owner lives there')::INT AS "ownerOcc",
    count(*) FILTER (WHERE lives_there <> 'Owner not known')::INT AS "withParcel"
  FROM h`;

export const rentByBedroomsSql = (comparison: RentComparison, selection: Selection): Query<{ bin: string; listings: number; p20: number; p50: number; p80: number; rent: number; beats: number }> => `
  SELECT bedroom_bin AS bin, count(*)::INT AS listings,
    quantile_cont(str_net, 0.2) AS p20, quantile_cont(str_net, 0.5) AS p50, quantile_cont(str_net, 0.8) AS p80,
    any_value(rent) AS rent, ${BEATS_SQL} AS beats
  FROM (${entireHomesSql(comparison, selectedListingsSql(selection, 'l'))})
  GROUP BY bedroom_bin ORDER BY bedroom_bin`;

export const eachHomeSql = (comparison: RentComparison, selection: Selection): Query<{ name: string; bin: string; rent: number; strNet: number }> => `
  SELECT name, bedroom_bin AS bin, rent, str_net AS "strNet"
  FROM (${entireHomesSql(comparison, selectedListingsSql(selection, 'l'))})`;

/** The comparison by whether the owner lives there. */
export const rentByOwnerSql = (comparison: RentComparison, selection: Selection): Query<{ group: string; listings: number; p50: number; beats: number }> => `
  SELECT lives_there AS "group", count(*)::INT AS listings, median(str_net) AS p50, ${BEATS_SQL} AS beats
  FROM (${entireHomesSql(comparison, selectedListingsSql(selection, 'l'))})
  GROUP BY ALL ORDER BY listings DESC`;
