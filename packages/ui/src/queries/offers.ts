/** The Facebook offers the price model learns from. */
import type { Query } from './database';

/** Whether the database has a table or view, 1 or 0: one can predate the offers. */
export const presentSql = (name: string): Query<{ n: number }> =>
  `SELECT count(*)::INT AS n FROM (SELECT view_name AS name FROM duckdb_views() UNION ALL SELECT table_name FROM duckdb_tables())
   WHERE name = '${name}'`;

/** One row per place advertised in a post, with its asking price, as a table to select from. */
export const OFFERS_SQL = `(SELECT o.post_occurrence_id || '-' || o.offer_index AS id,
      coalesce(o.address, o.place_hint, o.group_place_hint, 'No address given') AS label,
      CASE o.offer_kind WHEN 'for_rent' THEN 'For rent' ELSE 'For sale' END AS offer,
      o.building_kind, o.bedrooms, o.bathrooms, o.sqft, o.community_council, o.parcel_id,
      p.rent, p.sale, coalesce(o.posted_at, o.fetched_at)::DATE AS posted_on, o.url,
      o.geocoded_lng AS lng, o.geocoded_lat AS lat
    FROM facebook_offers_located o
    LEFT JOIN (SELECT post_occurrence_id, offer_index,
                 max(amount) FILTER (WHERE role = 'rent' AND period = 'month') AS rent,
                 max(amount) FILTER (WHERE role = 'sale') AS sale
               FROM facebook_offer_prices GROUP BY ALL) p USING (post_occurrence_id, offer_index)
    WHERE o.offer_kind IN ('for_rent', 'for_sale')) AS offers`;
