/** The export validator against synthetic bundles, each broken in one way. */

import { afterEach, describe, expect, it } from 'vitest';

import { Database } from '@anchorage-housing/db/database';

import { readBundle } from '../src/bundle.ts';
import { validateBundle } from '../src/validate.ts';
import {
  cleanUpBundles,
  fetchWindow,
  group,
  manifest,
  marketplaceListing,
  marketplaceWindow,
  post,
  writeBundle,
  type BundleContents,
} from './fixtures.ts';

afterEach(cleanUpBundles);

async function failing(contents: BundleContents): Promise<string[]> {
  const results = await validateBundle(await writeBundle(contents));
  return results.filter((r) => !r.passed).map((r) => r.name).sort();
}

const valid: BundleContents = {
  postOccurrences: [
    post({ body: 'Room for rent, "quiet", $900\nCall, text, or comment', photo_count: 1, photo_urls: ['https://example.com/a.jpg'] }),
    marketplaceListing(),
  ],
  fetchWindows: [fetchWindow(), marketplaceWindow()],
};

describe('validateBundle', () => {
  it('passes a valid bundle with a group post and a Marketplace listing', async () => {
    expect(await failing(valid)).toEqual([]);
  });

  it('passes keyword passes over a group, each attributed its own occurrences', async () => {
    const second = post({ facebook_id: '2000000000000002', fetch_window_id: 'test:window:2' });
    const fetchWindows = [
      fetchWindow({ keyword: 'rent', posts_returned: 3 }),
      fetchWindow({ fetch_window_id: 'test:window:2', keyword: 'cabin', posts_returned: 2 }),
    ];
    expect(await failing({ postOccurrences: [post(), second], fetchWindows })).toEqual([]);
  });

  it('stops at a missing file', async () => {
    expect(await failing({ without: ['groups.csv'] })).toEqual(['bundle_files_present']);
  });

  it('stops at a file that is not CSV', async () => {
    expect(await failing({ raw: { groups: 'group_id,name\n1,"unclosed\n' } })).toEqual(['bundle_readable']);
    expect(await failing({ raw: { groups: 'group_id,name\n1,a,b\n' } })).toEqual(['bundle_readable']);
  });

  it('stops at a missing or extra column', async () => {
    expect(await failing({ columnEdits: { post_occurrences: { drop: ['url'] } } })).toContain('bundle_columns_match');
    expect(await failing({ columnEdits: { groups: { add: { extra: 'x' } } } })).toEqual(['bundle_columns_match']);
  });

  it('stops at a value not written as its type', async () => {
    const cases: BundleContents[] = [
      { fields: { fetch_windows: { 0: { posts_returned: '1.5' } } } },
      { fields: { post_occurrences: { 0: { photo_count: 'two' } } } },
      { fields: { post_occurrences: { 0: { fetched_at: '2026-12-01 12:00:00' } } } },
      { fields: { post_occurrences: { 0: { posted_at: '2026-11-01T18:00:00-09:00' } } } },
      { fields: { post_occurrences: { 0: { photo_urls: 'https://example.com/a.jpg' } } } },
      { fields: { post_occurrences: { 0: { photo_urls: '[1, 2]' } } } },
    ];
    for (const contents of cases) {
      expect(await failing(contents), JSON.stringify(contents.fields)).toEqual(['bundle_value_types']);
    }
  });

  it('stops at an empty required value', async () => {
    expect(await failing({ fields: { post_occurrences: { 0: { url: '' } } } })).toEqual(['bundle_required_values']);
  });

  it('fails a manifest without a bundle id, with a time not in UTC, or with another spec version', async () => {
    expect(await failing({ manifest: manifest({ bundle_id: '' }) })).toEqual(['bundle_manifest_fields']);
    expect(await failing({ manifest: manifest({ exported_at: '2026-12-01T13:00:00' }) })).toEqual(['bundle_manifest_fields']);
    expect(await failing({ manifest: manifest({ spec_version: 2 }) })).toEqual(['bundle_spec_version']);
  });

  it('fails each broken post value', async () => {
    const id = '2000000000000002';
    const cases: [Partial<Parameters<typeof post>[0]>, string][] = [
      [{ surface: 'page' as never }, 'bundle_surface_values'],
      [{ marketplace_query: 'anchorage-rent' }, 'bundle_surface_fields'],
      [{ listing_bedrooms: 2 }, 'bundle_surface_fields'],
      [{ photo_count: 2, photo_urls: ['https://example.com/a.jpg'] }, 'bundle_photo_urls_counted'],
      [{ author_id: 'pat.example' }, 'bundle_id_digits'],
      [{ url: 'https://example.com/post/2000000000000001' }, 'bundle_facebook_urls'],
      [{ posted_at: '2003-01-01 00:00:00' }, 'bundle_plausible_dates'],
      [{ photo_count: -1, photo_urls: null }, 'bundle_non_negative'],
      [{ fetch_window_id: 'test:window:none' }, 'bundle_known_windows'],
    ];
    for (const [overrides, check] of cases) {
      expect(await failing({ postOccurrences: [post(overrides)] }), check).toContain(check);
    }
    expect(await failing({ postOccurrences: [post(), post({ facebook_id: id, post_occurrence_id: 'test:2000000000000001' })] }))
      .toContain('bundle_unique_occurrences');
  });

  it('fails a bad media_type, and a body_source without a body', async () => {
    expect(await failing({ postOccurrences: [post({ media_type: 'album' as never })] })).toContain('bundle_media_and_body_source');
    expect(await failing({ postOccurrences: [post({ body: null })] })).toContain('bundle_media_and_body_source');
  });

  it('passes a recovery row, and stops warning about the empty occurrence it recovers', async () => {
    const empty = post({ body: null, body_source: null, media_type: 'share' });
    const recovery = post({
      post_occurrence_id: 'test:2000000000000001:recovered',
      recovers_occurrence_id: empty.post_occurrence_id,
      fetch_window_id: null,
      body: '2 bed in Spenard, $1,650',
      body_source: 'browser',
      fetched_at: '2026-12-02 12:00:00',
    });
    expect(await failing({ postOccurrences: [empty, recovery] })).toEqual([]);
  });

  it('fails a recovery row with a window, or for another post', async () => {
    const original = post();
    const recovery = (overrides: Parameters<typeof post>[0]) =>
      post({ post_occurrence_id: 'test:recovered', recovers_occurrence_id: original.post_occurrence_id, fetch_window_id: null, ...overrides });
    expect(await failing({ postOccurrences: [original, recovery({ fetch_window_id: 'test:window:1' })] })).toContain('bundle_recovery_rows');
    expect(await failing({ postOccurrences: [original, recovery({ facebook_id: '2000000000000009', url: 'https://www.facebook.com/groups/1000000000000001/posts/2000000000000009/' })] }))
      .toEqual(['bundle_recovery_rows']);
  });

  it('fails a keyword on a Marketplace window', async () => {
    const postOccurrences = [post(), marketplaceListing()];
    expect(await failing({ postOccurrences, fetchWindows: [fetchWindow(), marketplaceWindow({ keyword: 'cabin' })] }))
      .toEqual(['bundle_windows_valid']);
  });

  it('fails a post whose window is for another group', async () => {
    const posts = [post({ fetch_window_id: 'test:window:marketplace' })];
    expect(await failing({ postOccurrences: posts, fetchWindows: [fetchWindow({ occurrences_kept: 0 }), marketplaceWindow()] }))
      .toEqual(['bundle_known_windows']);
  });

  it('fails a post in a group the bundle does not list', async () => {
    expect(await failing({ groups: [group({ group_id: '1000000000000009' })] }))
      .toContain('bundle_known_groups');
  });

  it('warns on an empty post, a post outside its window, a window cut short, and a wrong kept count', async () => {
    expect(await failing({ postOccurrences: [post({ body: null, body_source: null, media_type: 'share', photo_urls: [] })] })).toEqual(['bundle_content_present']);
    expect(await failing({ postOccurrences: [post({ posted_at: '2025-01-01 00:00:00' })] })).toEqual(['bundle_covered_by_window']);
    expect(await failing({ fetchWindows: [fetchWindow({ stop_reason: 'rate_limited' })] })).toEqual(['bundle_windows_complete']);
    expect(await failing({ fetchWindows: [fetchWindow({ posts_returned: 9, occurrences_kept: 2 })] })).toEqual(['bundle_occurrences_kept_match']);
  });

  it('fails a window that ends before it starts, keeps more than it returned, or repeats an id', async () => {
    expect(
      await failing({ fetchWindows: [fetchWindow({ window_start: '2026-12-02 00:00:00', window_end: '2026-12-01 00:00:00' })] }),
    ).toContain('bundle_windows_valid');
    expect(await failing({ fetchWindows: [fetchWindow({ posts_returned: 0 })] })).toContain('bundle_windows_valid');
    expect(await failing({ fetchWindows: [fetchWindow(), fetchWindow({ occurrences_kept: 0 })] })).toContain('bundle_unique_windows');
  });
});

describe('readBundle', () => {
  it('reads every value back as the fixtures wrote it', async () => {
    const dir = await writeBundle(valid);
    const db = await Database.open(':memory:');
    try {
      const bundle = await readBundle(db, dir);
      expect(bundle.postOccurrences).toEqual(valid.postOccurrences);
      expect(bundle.groups).toEqual([group()]);
      expect(bundle.fetchWindows).toEqual(valid.fetchWindows);
      expect(bundle.manifest).toEqual(manifest());
    } finally {
      db.close();
    }
  });
});
