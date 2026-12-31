/** The Facebook offers the price model learns from. */
import type { OfferKind } from '@anchorage-housing/price-model/rows';

import type { Query } from './database';

/** Whether the database has a table or view, 1 or 0: one can predate the offers. */
export const presentSql = (name: string): Query<{ n: number }> =>
  `SELECT count(*)::INT AS n FROM (SELECT view_name AS name FROM duckdb_views() UNION ALL SELECT table_name FROM duckdb_tables())
   WHERE name = '${name}'`;

/** One row per place advertised in a post, of these kinds, with its asking price, as a table to select from. */
export const offersSql = (kinds: readonly OfferKind[]) => `(SELECT o.post_occurrence_id || '-' || o.offer_index AS id,
      coalesce(o.address, o.place_hint, o.group_place_hint, 'No address given') AS label,
      CASE o.offer_kind WHEN 'for_rent' THEN 'For rent' WHEN 'room_for_rent' THEN 'Room for rent' ELSE 'For sale' END AS offer,
      o.building_kind, o.bedrooms, o.bathrooms, o.sqft, o.community_council, o.parcel_id,
      o.asking_monthly_rent AS rent, o.asking_sale_price AS sale, coalesce(o.posted_at, o.fetched_at)::DATE AS posted_on, o.url,
      o.geocoded_lng AS lng, o.geocoded_lat AS lat
    FROM facebook_offers_located o
    WHERE o.offer_kind IN (${kinds.map((kind) => `'${kind}'`).join(', ')})) AS offers`;

/** Where each advertisement to rent is, and its post. */
export interface AdPost {
  id: string;
  lng: number | null;
  lat: number | null;
  url: string | null;
}
export const AD_POSTS_SQL: Query<AdPost> = `SELECT id, lng, lat, url FROM ${offersSql(['for_rent', 'room_for_rent'])}`;

/** What was read on Facebook. */
export interface PostsRead {
  group_count: number;
  /** A post shared to several groups counts in each. */
  posts: number;
  marketplace: number;
  /** Posts with nothing to read, such as a photo. */
  wordless: number;
  /** The earliest posts asked for, and the latest read. */
  since: number | null;
  until: number | null;
}
export const POSTS_READ_SQL: Query<PostsRead> = `SELECT (SELECT count(*) FROM facebook_groups)::INT AS group_count,
    count(*)::INT AS posts,
    (count(*) FILTER (surface = 'marketplace'))::INT AS marketplace,
    (count(*) FILTER (coalesce(text_length, 0) = 0))::INT AS wordless,
    (SELECT min(window_start)::DATE FROM facebook_fetch_windows) AS since,
    max(fetched_at)::DATE AS until
  FROM facebook_post_occurrences`;

/** What was read of one Facebook group, or of Marketplace, whose `name` is null. */
export interface GroupRead {
  name: string | null;
  url: string | null;
  /** The place the group is for, as the scraper writes it: `mat_su`. */
  area: string | null;
  /** The earliest posts asked for. */
  since: number | null;
  /** Of the posts with a date, and null for Marketplace, where few have one. The few from before the earliest that any group was asked for are left out of `first`. */
  first: number | null;
  latest: number | null;
  posts: number;
  /** Places offered for rent in its posts, reposts and all. */
  offered: number;
}
export const GROUPS_READ_SQL: Query<GroupRead> = `WITH asked AS (
    SELECT group_id, min(window_start) AS since FROM facebook_fetch_windows WHERE group_id IS NOT NULL GROUP BY group_id
  ), offered AS (
    SELECT post_occurrence_id, count(*) AS n FROM facebook_offers_located WHERE offer_kind IN ('for_rent', 'room_for_rent') GROUP BY post_occurrence_id
  ), read AS (
    SELECT p.group_id, count(*)::INT AS posts, coalesce(sum(o.n), 0)::INT AS offered,
      (min(p.posted_at) FILTER (p.posted_at >= (SELECT min(since) FROM asked)))::DATE AS first, max(p.posted_at)::DATE AS latest
    FROM facebook_post_occurrences p LEFT JOIN offered o USING (post_occurrence_id)
    GROUP BY p.group_id
  )
  SELECT g.name, g.url, g.place_hint AS area, a.since::DATE AS since,
    CASE WHEN g.group_id IS NOT NULL THEN r.first END AS first, CASE WHEN g.group_id IS NOT NULL THEN r.latest END AS latest,
    coalesce(r.posts, 0) AS posts, coalesce(r.offered, 0) AS offered
  FROM facebook_groups g LEFT JOIN asked a USING (group_id) FULL JOIN read r ON r.group_id = g.group_id
  ORDER BY g.name IS NULL, posts DESC, g.name`;
