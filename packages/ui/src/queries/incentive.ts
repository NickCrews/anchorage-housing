/** Every dwelling listed whole on Airbnb, with what a tax incentive to rent it long-term would turn on. */
import type { Query } from './database';

/**
 * Each month's revenue per listing, January first: AirROI's averages for Girdwood and for
 * Anchorage. Only how the months compare is used.
 */
const SEASON = {
  girdwood: [4140, 4860, 6410, 3510, 3690, 6340, 8130, 6780, 3710, 2860, 2670, 4890],
  elsewhere: [2030, 2120, 2650, 2320, 3520, 5610, 6060, 5510, 3470, 2750, 2140, 2630],
};
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const SEASON_VALUES = [true, false]
  .flatMap((girdwood) => {
    const months = girdwood ? SEASON.girdwood : SEASON.elsewhere;
    return months.map((v, i) => `(${girdwood}, ${i + 1}, ${v / sum(months)})`);
  })
  .join(', ');

/** Part of a parcel's value that is its buildings, for a parcel whose split is not on file: about the median of the listed dwellings of each type. */
const BUILDING_SHARE = `CASE WHEN p.parcel_type = 'CONDO' THEN 1 WHEN coalesce(p.total_living_units, 0) >= 3 THEN 0.8 ELSE 0.74 END`;

export interface IncentiveDwelling {
  id: string;
  parcel_id: string | null;
  council: string | null;
  bedrooms: number;
  /** Null when we can't tell who owns it. */
  owner_id: string | null;
  sort: string | null;
  place: string;
  operated_by: string;
  /** The owner's dwellings listed whole, this one included. */
  fleet: number;
  /** Percent of nights that guests could not have, and that no guest seems to have booked. */
  closed: number | null;
  /** What its Airbnb listings take in over a year, before any costs. Null with nothing to estimate from. */
  earnings: number | null;
  living_units: number;
  parcel_type: string | null;
  year_built: number | null;
  land: number | null;
  building: number | null;
  /** What the owner now pays tax on, after the exemptions on file. */
  taxable: number | null;
}

/**
 * Yearly earnings come from the finished nights of the last twelve months and from reviews.
 *
 * - Nights: what they earned, divided by the part of a year's earnings that usually falls in them.
 * - Reviews: the last year's, divided by the part of the year the listing was open, times the
 *   nightly price, scaled so that the average matches the first estimate's. This is what finds
 *   a listing that is let only in months we have not seen.
 *
 * The two count equally until the nights cover more than half of a year's earnings, and then the nights count for more.
 */
export const INCENTIVE_DWELLINGS_SQL: Query<IncentiveDwelling> = `
WITH season(girdwood, month, share) AS (VALUES ${SEASON_VALUES}),
listing AS (SELECT listing_id, area = 'Girdwood' AS girdwood FROM est_listings),
last_night AS (SELECT max(month) AS month FROM est_listing_months WHERE is_past),
seen AS (
  SELECT l.listing_id, l.girdwood, sum(m.revenue) AS revenue, sum(s.share * m.nights / date_diff('day', m.month, m.month + INTERVAL 1 MONTH)) AS seen,
    median(m.nightly_rate) AS rate
  FROM est_listing_months m JOIN listing l USING (listing_id) JOIN season s ON s.girdwood = l.girdwood AND s.month = month(m.month)
  WHERE m.is_past AND m.month > (SELECT month FROM last_night) - INTERVAL 12 MONTH
  GROUP BY ALL
),
-- How much of a year's earnings usually falls before each day, to find what falls between two of them.
review_end AS (SELECT max(created_at)::DATE AS day FROM airbnb_reviews),
days AS (
  SELECT girdwood, day, sum(share / date_diff('day', date_trunc('month', day), date_trunc('month', day) + INTERVAL 1 MONTH)) OVER (PARTITION BY girdwood ORDER BY day) AS before
  FROM (SELECT unnest(generate_series(day - INTERVAL 365 DAY, day, INTERVAL 1 DAY))::DATE AS day FROM review_end) JOIN season ON season.month = month(day)
),
reads AS (SELECT listing_id, arg_max(review_count, scrape_date) AS review_count FROM airbnb_review_reads GROUP BY 1),
-- Only a listing's newest reviews are kept, so its year starts at the oldest kept unless that is all of them.
reviewed AS (
  SELECT r.listing_id, greatest(e.day - INTERVAL 365 DAY, CASE WHEN count(*) >= any_value(c.review_count) THEN coalesce(any_value(f.first_review_date), min(r.created_at)) ELSE min(r.created_at) END)::DATE AS since,
    list(r.created_at::DATE) AS days
  FROM airbnb_reviews r CROSS JOIN review_end e LEFT JOIN reads c USING (listing_id) LEFT JOIN airbnb_listing_first_reviews f USING (listing_id)
  GROUP BY r.listing_id, e.day
),
review_rate AS (
  SELECT r.listing_id, len(list_filter(r.days, lambda d: d > r.since)) / greatest(1 - d.before, 0.08) AS reviews
  FROM reviewed r JOIN listing l USING (listing_id) JOIN days d ON d.girdwood = l.girdwood AND d.day = r.since
),
both_ways AS (
  SELECT s.*, s.revenue / nullif(s.seen, 0) AS by_nights, r.reviews * s.rate AS by_reviews FROM seen s LEFT JOIN review_rate r USING (listing_id)
),
scaled AS (SELECT *, by_reviews * avg(by_nights) FILTER (WHERE by_reviews IS NOT NULL) OVER (PARTITION BY girdwood) / nullif(avg(by_reviews) OVER (PARTITION BY girdwood), 0) AS from_reviews FROM both_ways),
yearly AS (
  SELECT listing_id::VARCHAR AS listing_id,
    CASE WHEN from_reviews IS NULL THEN by_nights ELSE greatest(0.5, least(seen, 1)) * by_nights + (1 - greatest(0.5, least(seen, 1))) * from_reviews END AS earnings
  FROM scaled
),
earned AS (
  -- The listing of the whole dwelling that earns most, or its rooms together if they earn more.
  SELECT w.dwelling_id, greatest(max(y.earnings / w.shared) FILTER (WHERE w.is_whole), sum(y.earnings / w.shared) FILTER (WHERE NOT w.is_whole)) AS earnings
  FROM (SELECT dwelling_id, listing_id, is_whole, count(*) OVER (PARTITION BY listing_id) AS shared FROM who_listings) w JOIN yearly y USING (listing_id) GROUP BY 1
),
valued AS (
  SELECT p.*, coalesce(p.appraised_building_value, p.appraised_total_value * ${BUILDING_SHARE}) AS building,
    CASE WHEN p.exemption_types_all LIKE '%OWNERS PRIMARY%' THEN least(75000, 0.4 * p.appraised_total_value) ELSE 0 END
      + CASE WHEN p.exemption_types_all LIKE '%SENIOR%' OR p.exemption_types_all LIKE '%DISABLED%' THEN 150000 ELSE 0 END AS exempted
  FROM property_parcels p
)
SELECT d.dwelling_id AS id, d.parcel_id, d.community_council AS council, greatest(coalesce(r.bedrooms, 1), 1)::INTEGER AS bedrooms, d.owner_id, d.sort, d.place, d.operated_by,
  CASE WHEN d.owner_id IS NULL THEN 1 ELSE count(*) OVER (PARTITION BY d.owner_id) END::INTEGER AS fleet, r.closed_share AS closed, e.earnings,
  greatest(coalesce(p.total_living_units, 1), 1)::INTEGER AS living_units, p.parcel_type, p.year_built::INTEGER AS year_built,
  p.appraised_total_value - p.building AS land, p.building,
  CASE WHEN p.exemption_types_all LIKE '%STATE OWNED%' THEN 0 ELSE greatest(p.appraised_total_value - p.exempted, 0) END AS taxable
FROM who_dwellings d LEFT JOIN records_dwellings r ON r.id = d.dwelling_id LEFT JOIN earned e USING (dwelling_id) LEFT JOIN valued p ON p.parcel_id = d.parcel_id
WHERE d.is_whole
ORDER BY id`;
