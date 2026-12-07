/**
 * Small synthetic export bundles for tests. Every post, name and id here is
 * made up; no real Facebook data goes into the repo.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Database } from '@anchorage-housing/db/database';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

import type { BundleFetchWindow, BundleGroup, BundlePost, Manifest } from '../src/bundle.ts';

export const GROUP_ID = '1000000000000001';

export function post(overrides: Partial<BundlePost> = {}): BundlePost {
  const id = overrides.source_post_id ?? '2000000000000001';
  return {
    post_occurrence_id: `test:${id}`,
    surface: 'group',
    group_id: GROUP_ID,
    marketplace_query: null,
    source_post_id: id,
    source_listing_id: null,
    url: `https://www.facebook.com/groups/${GROUP_ID}/posts/${id}/`,
    posted_at: '2026-11-01 18:00:00',
    posted_at_text: 'November 1',
    fetched_at: '2026-12-01 12:00:00',
    author_id: '3000000000000001',
    author_name: 'Pat Example',
    title: null,
    body: '2 bed 1 bath apartment in Spenard, $1,650/mo plus $1,650 deposit. Call 907-555-0100',
    price_text: null,
    location_text: null,
    listing_price: null,
    listing_bedrooms: null,
    listing_bathrooms: null,
    listing_sqft: null,
    listing_address: null,
    photo_urls: [],
    ...overrides,
  };
}

export function marketplaceListing(overrides: Partial<BundlePost> = {}): BundlePost {
  const id = overrides.source_listing_id ?? '4000000000000001';
  return post({
    post_occurrence_id: `test:${id}`,
    surface: 'marketplace',
    group_id: null,
    marketplace_query: 'anchorage-rent',
    source_post_id: null,
    source_listing_id: id,
    url: `https://www.facebook.com/marketplace/item/${id}/`,
    title: '3 Beds 2 Baths House',
    body: 'House near Kincaid Park. Pets negotiable.',
    price_text: '$2,400/mo',
    location_text: 'Anchorage, AK',
    listing_price: 2400,
    listing_bedrooms: 3,
    listing_bathrooms: 2,
    listing_sqft: 1400,
    listing_address: '1234 Example Loop',
    ...overrides,
  });
}

export function group(overrides: Partial<BundleGroup> = {}): BundleGroup {
  return {
    group_id: GROUP_ID,
    name: 'Example Housing Group',
    url: `https://www.facebook.com/groups/${GROUP_ID}/`,
    visibility: 'public',
    member_count: 1200,
    place_hint: 'anchorage',
    checked_at: '2026-12-01 12:00:00',
    ...overrides,
  };
}

export function fetchWindow(overrides: Partial<BundleFetchWindow> = {}): BundleFetchWindow {
  return {
    group_id: GROUP_ID,
    marketplace_query: null,
    window_start: '2025-12-01 00:00:00',
    window_end: '2026-12-01 12:00:00',
    pages_fetched: 3,
    posts_returned: 1,
    stop_reason: 'complete',
    ...overrides,
  };
}

export function manifest(overrides: Partial<Manifest> = {}): Manifest {
  return {
    spec_version: 1,
    bundle_id: 'test-bundle',
    exported_at: '2026-12-01T13:00:00',
    scraper_name: 'test',
    scraper_version: '0',
    notes: null,
    ...overrides,
  };
}

export interface BundleContents {
  manifest?: Manifest;
  posts?: BundlePost[];
  groups?: BundleGroup[];
  fetchWindows?: BundleFetchWindow[];
  /** SQL appended to a table's SELECT, to break its columns: `posts: 'EXCLUDE (url)'`. */
  columnEdits?: Partial<Record<'posts' | 'groups' | 'fetch_windows', string>>;
  /** Files to leave out. */
  without?: string[];
}

const POST_TYPES: Record<keyof BundlePost, string> = {
  post_occurrence_id: 'VARCHAR', surface: 'VARCHAR', group_id: 'VARCHAR', marketplace_query: 'VARCHAR',
  source_post_id: 'VARCHAR', source_listing_id: 'VARCHAR', url: 'VARCHAR', posted_at: 'TIMESTAMP',
  posted_at_text: 'VARCHAR', fetched_at: 'TIMESTAMP', author_id: 'VARCHAR', author_name: 'VARCHAR',
  title: 'VARCHAR', body: 'VARCHAR', price_text: 'VARCHAR', location_text: 'VARCHAR',
  listing_price: 'DOUBLE', listing_bedrooms: 'DOUBLE', listing_bathrooms: 'DOUBLE', listing_sqft: 'DOUBLE',
  listing_address: 'VARCHAR', photo_urls: 'VARCHAR[]',
};
const GROUP_TYPES: Record<keyof BundleGroup, string> = {
  group_id: 'VARCHAR', name: 'VARCHAR', url: 'VARCHAR', visibility: 'VARCHAR', member_count: 'INTEGER',
  place_hint: 'VARCHAR', checked_at: 'TIMESTAMP',
};
const WINDOW_TYPES: Record<keyof BundleFetchWindow, string> = {
  group_id: 'VARCHAR', marketplace_query: 'VARCHAR', window_start: 'TIMESTAMP', window_end: 'TIMESTAMP',
  pages_fetched: 'INTEGER', posts_returned: 'INTEGER', stop_reason: 'VARCHAR',
};

/** Write rows to a Parquet file with the given column types, through a JSON file. */
async function writeParquet(
  db: Database,
  dir: string,
  name: string,
  rows: readonly object[],
  types: Record<string, string>,
  edit = '',
): Promise<void> {
  const json = join(dir, `${name}.json`);
  await writeFile(json, JSON.stringify(rows));
  const columns = Object.entries(types)
    .map(([column, type]) => `${sqlLiteral(column)}: ${sqlLiteral(type)}`)
    .join(', ');
  const select = rows.length
    ? `SELECT * ${edit} FROM read_json(${sqlLiteral(json)}, columns = {${columns}}, format = 'array')`
    : `SELECT * ${edit} FROM (SELECT ${Object.entries(types).map(([c, t]) => `NULL::${t} AS ${c}`).join(', ')}) WHERE false`;
  await db.run(`COPY (${select}) TO ${sqlLiteral(join(dir, `${name}.parquet`))} (FORMAT parquet)`);
  await rm(json);
}

const temporary: string[] = [];

export async function cleanUpBundles(): Promise<void> {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
}

/** A bundle folder with the given contents; one valid group post by default. */
export async function writeBundle(contents: BundleContents = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'anchorage-housing-fb-bundle-'));
  temporary.push(root);
  const dir = join(root, 'bundle');
  await mkdir(dir);
  const db = await Database.open(':memory:');
  try {
    const without = new Set(contents.without ?? []);
    if (!without.has('posts.parquet')) {
      await writeParquet(db, dir, 'posts', contents.posts ?? [post()], POST_TYPES, contents.columnEdits?.posts);
    }
    if (!without.has('groups.parquet')) {
      await writeParquet(db, dir, 'groups', contents.groups ?? [group()], GROUP_TYPES, contents.columnEdits?.groups);
    }
    if (!without.has('fetch_windows.parquet')) {
      await writeParquet(
        db, dir, 'fetch_windows', contents.fetchWindows ?? [fetchWindow()], WINDOW_TYPES,
        contents.columnEdits?.fetch_windows,
      );
    }
    if (!without.has('manifest.json')) {
      await writeFile(join(dir, 'manifest.json'), JSON.stringify(contents.manifest ?? manifest()));
    }
  } finally {
    db.close();
  }
  return dir;
}
