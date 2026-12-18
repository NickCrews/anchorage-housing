/**
 * An export bundle as typed records: the rows of `spec/v1.json`, read with
 * DuckDB. Read only a bundle that `validateBundle` passed.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Database } from '@anchorage-housing/db/database';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

import { sqlFile } from './validate.ts';

export type Surface = 'group' | 'marketplace';
export type StopReason = 'complete' | 'page_cap' | 'result_cap' | 'rate_limited' | 'error' | 'unknown';

export interface Manifest {
  spec_version: number;
  bundle_id: string;
  /** As written: ISO 8601 UTC, '2026-12-07T13:00:00Z'. */
  exported_at: string;
  scraper_name: string;
  scraper_version: string;
  notes?: string | null;
}

/** One row of posts.csv. Timestamps are naive UTC, `YYYY-MM-DD HH:MM:SS`. */
export interface BundlePost {
  post_occurrence_id: string;
  fetch_window_id: string;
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
  beds_text: string | null;
  lease_text: string | null;
  location_text: string | null;
  other_details: string | null;
  mls_number: string | null;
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
  fetch_window_id: string;
  group_id: string | null;
  marketplace_query: string | null;
  window_start: string;
  window_end: string;
  pages_fetched: number | null;
  posts_returned: number | null;
  posts_kept: number | null;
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

/** Every column of a typed view from `sql/tables.sql`, timestamps as naive UTC strings. */
async function readTable<T>(db: Database, view: string, timestamps: readonly string[]): Promise<T[]> {
  const replace = timestamps.map((column) => `strftime(${column}, ${TIMESTAMP_FORMAT}) AS ${column}`);
  const select = replace.length ? `* REPLACE (${replace.join(', ')})` : '*';
  return db.rows<T>(`SELECT ${select} FROM ${view}`);
}

export async function readBundle(db: Database, dir: string): Promise<Bundle> {
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as Manifest;
  await db.run(`SET VARIABLE bundle = ${sqlLiteral(dir.replace(/\/+$/, ''))}`);
  await db.run(await sqlFile('read'));
  await db.run(await sqlFile('tables'));
  const posts = await readTable<BundlePost>(db, 'bundle_posts', ['posted_at', 'fetched_at']);
  const groups = await readTable<BundleGroup>(db, 'bundle_groups', ['checked_at']);
  const fetchWindows = await readTable<BundleFetchWindow>(db, 'bundle_fetch_windows', ['window_start', 'window_end']);
  return { dir, manifest, posts, groups, fetchWindows };
}
