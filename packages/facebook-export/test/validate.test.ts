/** The export validator against synthetic bundles, each broken in one way. */

import { afterEach, describe, expect, it } from 'vitest';

import { validateBundle } from '../src/validate.ts';
import {
  cleanUpBundles,
  fetchWindow,
  group,
  manifest,
  marketplaceListing,
  post,
  writeBundle,
  type BundleContents,
} from './fixtures.ts';

afterEach(cleanUpBundles);

async function failing(contents: BundleContents): Promise<string[]> {
  const results = await validateBundle(await writeBundle(contents));
  return results.filter((r) => !r.passed).map((r) => r.name).sort();
}

describe('validateBundle', () => {
  it('passes a valid bundle with a group post and a Marketplace listing', async () => {
    const posts = [post(), marketplaceListing()];
    const fetchWindows = [fetchWindow(), fetchWindow({ group_id: null, marketplace_query: 'anchorage-rent' })];
    expect(await failing({ posts, fetchWindows })).toEqual([]);
  });

  it('stops at a missing file', async () => {
    expect(await failing({ without: ['groups.parquet'] })).toEqual(['bundle_files_present']);
  });

  it('stops at a missing column, an extra column, or a wrong type', async () => {
    expect(await failing({ columnEdits: { posts: 'EXCLUDE (url)' } })).toEqual(['bundle_columns_and_types']);
    expect(await failing({ columnEdits: { groups: ", 'x' AS extra" } })).toEqual(['bundle_columns_and_types']);
    expect(
      await failing({ columnEdits: { fetch_windows: 'REPLACE (pages_fetched::DOUBLE AS pages_fetched)' } }),
    ).toEqual(['bundle_columns_and_types']);
  });

  it('fails a manifest without a bundle id, or with another spec version', async () => {
    expect(await failing({ manifest: manifest({ bundle_id: '' }) })).toEqual(['bundle_manifest_fields']);
    expect(await failing({ manifest: manifest({ spec_version: 2 }) })).toEqual(['bundle_spec_version']);
  });

  it('fails each broken post value', async () => {
    const id = '2000000000000002';
    const cases: [Partial<Parameters<typeof post>[0]>, string][] = [
      [{ surface: 'page' as never }, 'bundle_surface_values'],
      [{ source_post_id: null }, 'bundle_surface_ids'],
      [{ author_id: 'pat.example' }, 'bundle_id_digits'],
      [{ url: 'https://example.com/post/2000000000000001' }, 'bundle_facebook_urls'],
      [{ posted_at: '2003-01-01 00:00:00' }, 'bundle_plausible_dates'],
      [{ listing_price: -1 }, 'bundle_non_negative'],
    ];
    for (const [overrides, check] of cases) {
      expect(await failing({ posts: [post(overrides)] }), check).toContain(check);
    }
    expect(await failing({ posts: [post(), post({ source_post_id: id, post_occurrence_id: 'test:2000000000000001' })] }))
      .toContain('bundle_unique_occurrences');
  });

  it('fails a post in a group the bundle does not list', async () => {
    expect(await failing({ posts: [post()], groups: [group({ group_id: '1000000000000009', url: 'https://www.facebook.com/groups/1000000000000009/' })], fetchWindows: [] }))
      .toContain('bundle_known_groups');
  });

  it('warns on an empty post, a post outside every window, and a window cut short', async () => {
    expect(await failing({ posts: [post({ body: null, photo_urls: [] })] })).toEqual(['bundle_content_present']);
    expect(await failing({ posts: [post({ posted_at: '2025-01-01 00:00:00' })] })).toEqual(['bundle_covered_by_window']);
    expect(await failing({ fetchWindows: [fetchWindow({ stop_reason: 'rate_limited' })] })).toEqual(['bundle_windows_complete']);
  });

  it('fails a window that ends before it starts', async () => {
    expect(
      await failing({ fetchWindows: [fetchWindow({ window_start: '2026-12-02 00:00:00', window_end: '2026-12-01 00:00:00' })] }),
    ).toContain('bundle_windows_valid');
  });
});
