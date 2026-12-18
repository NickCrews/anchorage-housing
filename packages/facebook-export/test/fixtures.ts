/**
 * Small synthetic export bundles for tests. Every post, name and id here is
 * made up; no real Facebook data goes into the repo.
 */

import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SPEC_PATH } from '../src/validate.ts';
import type { BundleFetchWindow, BundleGroup, BundlePostOccurrence, Manifest } from '../src/bundle.ts';

export const GROUP_ID = '1000000000000001';
export const WINDOW_ID = 'test:window:1';
export const MARKETPLACE_WINDOW_ID = 'test:window:marketplace';

export function post(overrides: Partial<BundlePostOccurrence> = {}): BundlePostOccurrence {
  const id = overrides.source_post_id ?? '2000000000000001';
  return {
    post_occurrence_id: `test:${id}`,
    recovers_occurrence_id: null,
    fetch_window_id: WINDOW_ID,
    surface: 'group',
    group_id: GROUP_ID,
    marketplace_query: null,
    source_post_id: id,
    source_listing_id: null,
    url: `https://www.facebook.com/groups/${GROUP_ID}/posts/${id}/`,
    media_type: 'text',
    posted_at: '2026-11-01 18:00:00',
    posted_at_text: 'November 1',
    fetched_at: '2026-12-01 12:00:00',
    author_id: '3000000000000001',
    author_name: 'Pat Example',
    title: null,
    body: '2 bed 1 bath apartment in Spenard, $1,650/mo plus $1,650 deposit. Call 907-555-0100',
    body_source: 'api',
    price_text: null,
    beds_text: null,
    lease_text: null,
    location_text: null,
    other_details: null,
    mls_number: null,
    listing_price: null,
    listing_bedrooms: null,
    listing_bathrooms: null,
    listing_sqft: null,
    listing_address: null,
    photo_urls: [],
    ...overrides,
  };
}

export function marketplaceListing(overrides: Partial<BundlePostOccurrence> = {}): BundlePostOccurrence {
  const id = overrides.source_listing_id ?? '4000000000000001';
  return post({
    post_occurrence_id: `test:${id}`,
    fetch_window_id: MARKETPLACE_WINDOW_ID,
    surface: 'marketplace',
    group_id: null,
    marketplace_query: 'anchorage-rent',
    source_post_id: null,
    source_listing_id: id,
    url: `https://www.facebook.com/marketplace/item/${id}/`,
    media_type: 'photo',
    title: '3 Beds 2 Baths House',
    body: 'House near Kincaid Park. Pets negotiable.',
    price_text: '$2,400/mo',
    beds_text: '3 beds 2 baths',
    lease_text: '12 months',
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
    fetch_window_id: WINDOW_ID,
    group_id: GROUP_ID,
    marketplace_query: null,
    keyword: null,
    window_start: '2025-12-01 00:00:00',
    window_end: '2026-12-01 12:00:00',
    pages_fetched: 3,
    posts_returned: 1,
    occurrences_kept: 1,
    stop_reason: 'complete',
    ...overrides,
  };
}

export function manifest(overrides: Partial<Manifest> = {}): Manifest {
  return {
    spec_version: 1,
    bundle_id: 'test-bundle',
    exported_at: '2026-12-01T13:00:00Z',
    scraper_name: 'test',
    scraper_version: '0',
    notes: null,
    ...overrides,
  };
}

/** A Marketplace fetch window, for `marketplaceListing()`. */
export function marketplaceWindow(overrides: Partial<BundleFetchWindow> = {}): BundleFetchWindow {
  return fetchWindow({ fetch_window_id: MARKETPLACE_WINDOW_ID, group_id: null, marketplace_query: 'anchorage-rent', ...overrides });
}

type TableName = 'post_occurrences' | 'groups' | 'fetch_windows';

export interface BundleContents {
  manifest?: Manifest;
  postOccurrences?: BundlePostOccurrence[];
  groups?: BundleGroup[];
  fetchWindows?: BundleFetchWindow[];
  /** Columns to leave out of a table, or to add with one value in every row. */
  columnEdits?: Partial<Record<TableName, { drop?: string[]; add?: Record<string, string> }>>;
  /** A table's raw CSV text, written in place of its rows. */
  raw?: Partial<Record<TableName, string>>;
  /** Text fields as written, by table and row index, past the conversion of values. */
  fields?: Partial<Record<TableName, Record<number, Record<string, string>>>>;
  /** Files to leave out. */
  without?: string[];
}

interface SpecColumn {
  name: string;
  type: string;
}

async function specColumns(table: TableName): Promise<SpecColumn[]> {
  const spec = JSON.parse(await readFile(SPEC_PATH, 'utf8')) as {
    tables: Record<TableName, { columns: SpecColumn[] }>;
  };
  return spec.tables[table].columns;
}

/** A value as the spec writes it in CSV: '' for NULL. */
function csvText(value: unknown, type: string): string {
  if (value === null || value === undefined) return '';
  if (type === 'TIMESTAMP') return `${String(value).replace(' ', 'T')}Z`;
  if (type === 'VARCHAR[]') return JSON.stringify(value);
  return String(value);
}

function csvField(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

async function csv(
  table: TableName,
  rows: readonly object[],
  edit: { drop?: string[]; add?: Record<string, string> } = {},
  fields: Record<number, Record<string, string>> = {},
): Promise<string> {
  const columns = (await specColumns(table)).filter((c) => !edit.drop?.includes(c.name));
  const added = Object.entries(edit.add ?? {});
  const header = [...columns.map((c) => c.name), ...added.map(([name]) => name)];
  const lines = rows.map((row, index) => {
    const values = columns.map((c) => fields[index]?.[c.name] ?? csvText((row as Record<string, unknown>)[c.name], c.type));
    return [...values, ...added.map(([, value]) => value)].map(csvField).join(',');
  });
  return [header.join(','), ...lines].join('\r\n') + '\r\n';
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
  const without = new Set(contents.without ?? []);
  const tables: [TableName, readonly object[]][] = [
    ['post_occurrences', contents.postOccurrences ?? [post()]],
    ['groups', contents.groups ?? [group()]],
    ['fetch_windows', contents.fetchWindows ?? [fetchWindow()]],
  ];
  for (const [table, rows] of tables) {
    if (without.has(`${table}.csv`)) continue;
    const text = contents.raw?.[table] ?? (await csv(table, rows, contents.columnEdits?.[table], contents.fields?.[table]));
    await writeFile(join(dir, `${table}.csv`), text);
  }
  if (!without.has('manifest.json')) {
    await writeFile(join(dir, 'manifest.json'), JSON.stringify(contents.manifest ?? manifest()));
  }
  return dir;
}
