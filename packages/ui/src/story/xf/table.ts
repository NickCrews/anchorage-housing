/**
 * The table each chapter cross-filters: one row per listing with calendar
 * data in the chapter's month, its attributes and its month's estimates
 * under the reader's chosen model. Columns the reader sees are named in
 * plain words.
 */
import { RECORDS, type Column } from '../../records/types';
import { BEDROOMS_SHORT, FREHM } from '../../records/values';
import { css, valueColor } from '../../workspace/palette';
import type { Source } from '../../workspace/view';
import { LIVES_THERE_SQL, REGISTRATION_SQL } from '@anchorage-housing/booking-model/listings';
import { MODEL_COLUMNS, type Model } from '@anchorage-housing/booking-model/assumptions';

/** Histograms count larger values in their last bar, so a long right tail does not flatten them. */
export const REVENUE_CAP = 8000;
export const RATE_CAP = 1000;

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
  WITH host_names AS (
    SELECT host_id, name AS host_name
    FROM hosts
    QUALIFY row_number() OVER (PARTITION BY host_id ORDER BY valid_from DESC) = 1
  ),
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
    CASE
      WHEN l.bedrooms ILIKE 'studio%' THEN 'Studio'
      WHEN l.bedroom_count IS NULL THEN 'Not listed'
      WHEN l.bedroom_count >= 5 THEN '5+'
      ELSE l.bedroom_count::VARCHAR
    END AS "bedrooms",
    l.guest_capacity AS "sleeps",
    coalesce(h.host_name, '(unknown)') AS "host",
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

/** A listing column of the explorer, for the fields both show. */
const listingColumn = (key: string, over: { key: string; label?: string; width: number }): Column => {
  const column = RECORDS.listing.columns.find((c) => c.key === key);
  if (!column) throw new Error(`Listings have no ${key} column.`);
  return { ...column, ...over };
};

/** The table's columns, as the grid, filters and map read them. */
const COLUMNS: Column[] = [
  listingColumn('label', { key: 'listing', label: 'Listing', width: 220 }),
  listingColumn('listing_kind', { key: 'type', width: 120 }),
  { key: 'area', label: 'Area', kind: 'tag', width: 130, help: 'Community councils grouped into larger areas.' },
  listingColumn('community_council', { key: 'community council', label: 'Community council', width: 180 }),
  { key: 'bedrooms', label: 'Bedrooms', kind: 'tag', width: 120, ...BEDROOMS_SHORT, help: 'As the host states on Airbnb.' },
  { key: 'sleeps', label: 'Sleeps', kind: 'int', width: 100, help: 'The most guests the host accepts.' },
  { ...listingColumn('host_id', { key: 'host_id', width: 180 }), labelKey: 'host' },
  listingColumn('host_listings', { key: "host's listings", width: 140 }),
  listingColumn('registration', { key: 'registration', width: 160 }),
  { key: 'parcel_id', label: 'Owner', kind: 'link', to: 'parcel', labelKey: 'owner', width: 220, help: "Owner of record, linked to the owner's parcel. Known only for listings with a registration on file." },
  listingColumn('owner_kind', { key: 'owner type', width: 130 }),
  listingColumn('owner_mailing', { key: "owner's mail goes to", width: 190 }),
  listingColumn('owner_lives_there', { key: 'owner lives there?', width: 180 }),
  { estimated: true, key: 'revenue', label: 'Earnings', kind: 'money', width: 120, help: "Estimated earnings in the month under the assumptions you chose, before costs and Airbnb's fees." },
  { estimated: true, key: 'occupancy %', label: 'Occupancy %', kind: 'int', width: 140, help: 'Estimated share of the nights offered in the month that were booked.' },
  { key: 'nightly price', label: 'Nightly price', kind: 'money', width: 135, help: 'Average asking price in the month, before cleaning fees and taxes.' },
  { estimated: true, key: 'nights booked', label: 'Nights booked', kind: 'int', width: 140, help: 'Estimated. Airbnb shows that a night is closed, not whether a guest booked it.' },
  { estimated: true, key: 'nights unsold', label: 'Nights unsold', kind: 'int', width: 140, help: 'Nights on offer that no guest seems to have booked. Probably nobody slept there.' },
  { estimated: true, key: 'nights closed', label: 'Nights closed', kind: 'int', width: 135, help: 'Nights estimated to have been closed by the host rather than booked. The owner, a tenant or nobody may have slept there.' },
  { ...listingColumn('status', { key: 'status', width: 150 }) },
  { estimated: true, key: 'FREHM?', label: 'FREHM?', kind: 'tag', width: 120, ...FREHM, help: 'Whether an entire home is probably used mainly as a short-term rental, from how many nights it was open and booked. Unknown with under 28 nights on record.' },
  { key: 'FREHM reason', label: 'FREHM reason', kind: 'text', width: 320, help: 'The counts behind the FREHM answer.' },
];

/** The color a chart gives a value of one of the columns, the same as its tag in the grid. */
export function valueFill(key: string, value: string): string {
  const column = COLUMNS.find((c) => c.key === key);
  if (!column) throw new Error(`The table has no ${key} column.`);
  return css(valueColor(column, value));
}

/** A built table as a workspace source. */
export const xfSource = (table: string): Source => ({
  table,
  needs: 'database',
  noun: 'listings',
  type: 'listing',
  idKey: 'listing_id',
  labelKey: 'listing',
  columns: COLUMNS,
  mapped: true,
  defaultSort: { key: 'revenue', desc: true },
});

/** Columns the grid shows, per chapter. */
export const TABLE_COLUMNS = {
  revenue: ['listing', 'type', 'area', 'bedrooms', 'revenue', 'nights booked', 'nightly price', 'host_id', 'FREHM?'],
  host: ['listing', 'host_id', "host's listings", 'type', 'area', 'revenue', 'nights booked', 'FREHM?'],
  rate: ['listing', 'type', 'area', 'bedrooms', 'nightly price', 'sleeps', 'revenue', 'FREHM?'],
  occupancy: ['listing', 'type', 'area', 'occupancy %', 'status', 'nights booked', 'nights unsold', 'nights closed', 'FREHM?', 'FREHM reason'],
  supply: ['listing', 'type', 'area', 'registration', 'bedrooms', 'host_id', 'FREHM?'],
  incentive: ['listing', 'type', 'bedrooms', 'owner lives there?', 'revenue', 'area', 'FREHM?'],
  tourism: ['listing', 'type', 'area', 'sleeps', 'nights booked', 'revenue', 'FREHM?'],
  locals: ['listing', 'type', 'community council', 'owner lives there?', 'nights closed', 'nights booked', "owner's mail goes to", 'FREHM?'],
  tax: ['listing', 'type', 'area', 'revenue', 'nights booked', 'host_id', 'FREHM?'],
  owners: ['listing', 'parcel_id', 'owner type', "owner's mail goes to", 'type', 'area', 'revenue', 'FREHM?'],
} as const;
