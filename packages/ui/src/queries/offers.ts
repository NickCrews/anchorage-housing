/** The Facebook offers the price model learns from. */
import type { OfferKind } from '@anchorage-housing/price-model/rows';

import { ATTACHED_SCHEMA, type Query, type SiteDatabase } from './database.ts';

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

/** What was read of one Facebook group with at least one post, or of Marketplace, whose `name` is null. */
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
  /** When its latest posts were read. */
  until: number;
  /** A post shared to several groups counts in each. */
  posts: number;
  /** Posts with nothing to read, such as a photo. */
  wordless: number;
  /** Places offered for rent in its posts, reposts and all. */
  offered: number;
}
export const GROUPS_READ_SQL: Query<GroupRead> = 'SELECT * FROM facebook_groups_read ORDER BY name IS NULL, posts DESC, name';

/** Counts the posts of each group, so that the pages need not load every post. */
export async function prepareGroupsRead(db: SiteDatabase): Promise<void> {
  await db.run(`CREATE OR REPLACE TABLE facebook_groups_read AS
    WITH asked AS (
      SELECT group_id, min(window_start) AS since FROM ${ATTACHED_SCHEMA}.facebook_fetch_windows WHERE group_id IS NOT NULL GROUP BY group_id
    ), offered AS (
      SELECT post_occurrence_id, count(*) AS n FROM facebook_offers_located WHERE offer_kind IN ('for_rent', 'room_for_rent') GROUP BY post_occurrence_id
    ), posts AS (
      SELECT p.group_id, count(*)::INT AS posts, (count(*) FILTER (coalesce(p.text_length, 0) = 0))::INT AS wordless, coalesce(sum(o.n), 0)::INT AS offered,
        (min(p.posted_at) FILTER (p.posted_at >= (SELECT min(since) FROM asked)))::DATE AS first, max(p.posted_at)::DATE AS latest, max(p.fetched_at)::DATE AS until
      FROM ${ATTACHED_SCHEMA}.facebook_post_occurrences p LEFT JOIN offered o USING (post_occurrence_id)
      GROUP BY p.group_id
    )
    SELECT g.name, g.url, g.place_hint AS area, a.since::DATE AS since,
      CASE WHEN p.group_id IS NOT NULL THEN p.first END AS first, CASE WHEN p.group_id IS NOT NULL THEN p.latest END AS latest,
      p.until, p.posts, p.wordless, p.offered
    FROM posts p LEFT JOIN ${ATTACHED_SCHEMA}.facebook_groups g USING (group_id) LEFT JOIN asked a USING (group_id)`);
}
