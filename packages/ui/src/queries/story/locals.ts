import { LIVES_THERE_SQL } from '@anchorage-housing/booking-model/listings';

import type { Query } from '../database';
import { selectedListingsSql, type Selection } from './listings';

/** Active entire-home listings, with whether their owner lives there. */
const ENTIRE_HOMES_SQL = `SELECT l.*, ${LIVES_THERE_SQL} AS lives_there FROM est_listings l WHERE l.is_active AND l.listing_kind = 'Entire home'`;

/**
 * Entire-home listings with no residence exemption whose calendar was open or
 * booked for at least half the month: run as rentals, with no sign of a
 * resident owner.
 */
const noResidentSql = (month: string, where = 'true') => `
  SELECT l.*
  FROM est_listing_months m JOIN est_listings l USING (listing_id)
  WHERE m.month = DATE '${month}' AND l.listing_kind = 'Entire home'
    AND ${where}
    AND ${LIVES_THERE_SQL} = 'Owner may live elsewhere'
    AND m.nights_offered >= m.nights / 2
`;

export interface LocalsSummary {
  entire: number;
  /** Those with a known owner, and those whose owner claims the parcel as their home. */
  matched: number;
  exempt: number;
  /** Run as rentals, with no sign of a resident owner. */
  noResident: number;
  topCouncil: string;
  topCouncilListings: number;
}

export const localsSummarySql = (month: string): Query<LocalsSummary> => `
  WITH e AS (${ENTIRE_HOMES_SQL}),
  nr AS (${noResidentSql(month)}),
  c AS (SELECT community_council, count(*) AS n FROM e WHERE community_council IS NOT NULL GROUP BY ALL)
  SELECT (SELECT count(*) FROM e)::INT AS entire,
    (SELECT count(*) FROM e WHERE lives_there <> 'Owner not known')::INT AS matched,
    (SELECT count(*) FROM e WHERE lives_there = 'Owner lives there')::INT AS exempt,
    (SELECT count(*) FROM nr)::INT AS "noResident",
    (SELECT arg_max(community_council, n) FROM c) AS "topCouncil",
    (SELECT max(n) FROM c)::INT AS "topCouncilListings"`;

/** The selected entire-home listings by council and whether their owner lives there. */
export const councilsSql = (selection: Selection): Query<{ council: string; exempt: number; notExempt: number; noParcel: number }> => `
  SELECT l.community_council AS council,
    count(*) FILTER (WHERE ${LIVES_THERE_SQL} = 'Owner lives there')::INT AS exempt,
    count(*) FILTER (WHERE ${LIVES_THERE_SQL} = 'Owner may live elsewhere')::INT AS "notExempt",
    count(*) FILTER (WHERE ${LIVES_THERE_SQL} = 'Owner not known')::INT AS "noParcel"
  FROM est_listings l
  WHERE l.listing_kind = 'Entire home' AND l.community_council IS NOT NULL AND ${selectedListingsSql(selection, 'l')}
  GROUP BY ALL ORDER BY count(*) DESC LIMIT 25`;

/** The selected listings run as rentals with no sign of a resident owner, by council, and their share of its active entire-home listings. */
export const noResidentByCouncilSql = (month: string, selection: Selection): Query<{ council: string; listings: number; share: number }> => `
  WITH nr AS (${noResidentSql(month, selectedListingsSql(selection, 'l'))}),
  e AS (SELECT community_council, count(*) AS n FROM (${ENTIRE_HOMES_SQL}) GROUP BY ALL)
  SELECT coalesce(nr.community_council, 'Unknown') AS council, count(*)::INT AS listings, count(*) / any_value(e.n) AS share
  FROM nr LEFT JOIN e USING (community_council)
  GROUP BY ALL ORDER BY listings DESC LIMIT 25`;
