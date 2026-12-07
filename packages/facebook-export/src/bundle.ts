/**
 * An export bundle as typed records: the rows of `spec/v1.json`, read with
 * DuckDB. Read only a bundle that `validateBundle` passed.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Database } from '@anchorage-housing/db/database';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

export type Surface = 'group' | 'marketplace';
export type StopReason = 'complete' | 'page_cap' | 'result_cap' | 'rate_limited' | 'error' | 'unknown';

export interface Manifest {
  spec_version: number;
  bundle_id: string;
  exported_at: string;
  scraper_name: string;
  scraper_version: string;
  notes?: string | null;
}

/** One row of posts.parquet. Timestamps are naive UTC, `YYYY-MM-DD HH:MM:SS`. */
export interface BundlePost {
  post_occurrence_id: string;
  surface: Surface;
  group_id: string | null;
  marketplace_query: string | null;
  source_post_id: string | null;
  source_listing_id: string | null;
  url: string;
  posted_at: string | null;
  posted_at_text: string | null;
  fetched_at: string;
  author_id: string | null;
  author_name: string | null;
  title: string | null;
  body: string | null;
  price_text: string | null;
  location_text: string | null;
  listing_price: number | null;
  listing_bedrooms: number | null;
  listing_bathrooms: number | null;
  listing_sqft: number | null;
  listing_address: string | null;
  photo_urls: string[] | null;
}

export interface BundleGroup {
  group_id: string;
  name: string;
  url: string;
  visibility: 'public' | 'private' | null;
  member_count: number | null;
  place_hint: string | null;
  checked_at: string | null;
}

export interface BundleFetchWindow {
  group_id: string | null;
  marketplace_query: string | null;
  window_start: string;
  window_end: string;
  pages_fetched: number | null;
  posts_returned: number | null;
  stop_reason: StopReason;
}

export interface Bundle {
  dir: string;
  manifest: Manifest;
  posts: BundlePost[];
  groups: BundleGroup[];
  fetchWindows: BundleFetchWindow[];
}

const TIMESTAMP_FORMAT = "'%Y-%m-%d %H:%M:%S'";

/** Every column of `file`, timestamps as naive UTC strings. */
async function readTable<T>(db: Database, dir: string, file: string, timestamps: readonly string[]): Promise<T[]> {
  const path = sqlLiteral(join(dir, file));
  const replace = timestamps.map((column) => `strftime(${column}, ${TIMESTAMP_FORMAT}) AS ${column}`);
  const select = replace.length ? `* REPLACE (${replace.join(', ')})` : '*';
  return db.rows<T>(`SELECT ${select} FROM read_parquet(${path})`);
}

export async function readBundle(db: Database, dir: string): Promise<Bundle> {
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as Manifest;
  const posts = await readTable<BundlePost>(db, dir, 'posts.parquet', ['posted_at', 'fetched_at']);
  const groups = await readTable<BundleGroup>(db, dir, 'groups.parquet', ['checked_at']);
  const fetchWindows = await readTable<BundleFetchWindow>(db, dir, 'fetch_windows.parquet', [
    'window_start',
    'window_end',
  ]);
  return { dir, manifest, posts, groups, fetchWindows };
}
