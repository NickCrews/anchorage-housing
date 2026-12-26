/**
 * The table each chapter cross-filters: one row per listing with calendar
 * data in the chapter's month, its attributes and its month's estimates
 * under the reader's chosen model. Columns the reader sees are named in
 * plain words.
 */
import { MODEL_COLUMNS, type Model } from '@anchorage-housing/booking-model/assumptions';
import { LIVES_THERE_SQL, REGISTRATION_SQL } from '@anchorage-housing/booking-model/listings';

import { HOST_NAMES_SQL } from '../managers';
import { BEDROOMS_SQL } from './listings';

/**
 * One table per chapter, version of the estimates and month, so a query's
 * text names the rows it reads and results can be cached by it.
 */
export const xfTableName = (chapterId: string, version: number, month: string) =>
  `xf_${chapterId}_${version}_${month.replaceAll('-', '')}`;

/** FREHM values, in the order charts list them. */
export const FREHM_VALUES = ['Yes', 'No', 'Unknown'] as const;

/** Whether a listing is FREHM, as `est_listing_frehm f` SQL. */
const FREHM_SQL = `CASE WHEN f.is_frehm THEN 'Yes' WHEN NOT f.is_frehm THEN 'No' ELSE 'Unknown' END`;

/** Airbnb listing and host ids exceed 2^53, which JS numbers cannot hold, so the table keeps them as text. */
export const buildXfTableSql = (table: string, month: string, model: Model) => {
  const c = MODEL_COLUMNS[model];
  return `
  CREATE OR REPLACE TABLE ${table} AS
  WITH host_names AS (${HOST_NAMES_SQL}),
  managed AS (
    SELECT listing_id, count(*) OVER (PARTITION BY manager) AS listings
    FROM est_listing_managers SEMI JOIN (SELECT listing_id FROM est_listing_months WHERE month = DATE '${month}') USING (listing_id)
  ),
  largest AS (SELECT listing_id, max(listings) AS listings FROM managed GROUP BY 1)
  SELECT
    l.listing_id::VARCHAR AS listing_id,
    l.name AS "listing",
    l.listing_kind AS "type",
    l.area AS "area",
    l.community_council AS "community council",
    ${BEDROOMS_SQL} AS "bedrooms",
    l.guest_capacity AS "sleeps",
    coalesce(h.name, '(unknown)') AS "host",
    g.listings AS "host's listings",
    ${REGISTRATION_SQL} AS "registration",
    l.owner_name AS "owner",
    l.owner_kind AS "owner type",
    l.owner_mailing AS "owner's mail goes to",
    ${LIVES_THERE_SQL} AS "owner lives there?",
    round(m.${c.revenue}) AS "revenue",
    round(100 * m.${c.occupancy}) AS "occupancy %",
    round(m.nightly_rate) AS "nightly price",
    round(m.${c.booked}) AS "nights booked",
    round(m.${c.offered} - m.${c.booked}) AS "nights unsold",
    m.nights - m.${c.offered} AS "nights closed",
    coalesce(u.status, 'Too new to say') AS "status",
    ${FREHM_SQL} AS "FREHM?",
    f.frehm_reason AS "FREHM reason",
    l.host_id::VARCHAR AS host_id,
    l.url,
    l.registration_id,
    l.parcel_id,
    l.lng,
    l.lat
  FROM est_listing_months m
  JOIN est_listings l USING (listing_id)
  JOIN est_listing_frehm f ON f.listing_id = l.listing_id AND f.model = '${model}'
  LEFT JOIN est_listing_use u ON u.listing_id = l.listing_id
  LEFT JOIN host_names h USING (host_id)
  LEFT JOIN largest g ON g.listing_id = l.listing_id
  WHERE m.month = DATE '${month}'
`;
};
