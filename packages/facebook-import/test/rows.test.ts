import { describe, expect, it } from 'vitest';
import { parseText } from '@anchorage-housing/facebook-parser/rules';
import type { ParsedPost } from '@anchorage-housing/facebook-parser/types';
import type { Bundle } from '@anchorage-housing/facebook-export/bundle';

import { group, manifest, post } from '../../facebook-export/test/fixtures.ts';
import { hasher, maskDigitRuns, normalizeText, excerpt } from '../src/anonymize.ts';
import { runChecks } from '../src/checks.ts';
import { buildRows, mergeBundles } from '../src/rows.ts';

const hash = hasher('test-key');

function bundle(posts = [post()], id = 'b1', exportedAt = '2026-12-01T13:00:00Z'): Bundle {
  return { dir: id, manifest: manifest({ bundle_id: id, exported_at: exportedAt }), postOccurrences: posts, groups: [group()], fetchWindows: [] };
}

function rowsFor(bundles: Bundle[]) {
  const merged = mergeBundles(bundles);
  const parsed = new Map<string, ParsedPost>();
  for (const p of merged.posts) {
    const key = hash(p.text);
    parsed.set(key, parseText({ textKey: key, text: p.text, postedOn: null }));
  }
  return { merged, rows: buildRows(merged, parsed, hash, 'rules@2') };
}

describe('anonymize', () => {
  it('masks phone-length digit runs and keeps shorter numbers', () => {
    expect(maskDigitRuns('Call 907-555-0100 about the $1,650 unit at 12345 Main')).toBe('Call # about the $1,650 unit at 12345 Main');
  });

  it('cuts an excerpt to 40 characters', () => {
    const text = 'x'.repeat(100);
    expect(excerpt(text, [0, 100])).toHaveLength(40);
  });

  it('matches a repost with a new price', () => {
    expect(normalizeText('2BR, $1,500/mo!')).toBe(normalizeText('2br $1,450 / mo'));
  });
});

describe('buildRows', () => {
  it('publishes no text, name or author id', () => {
    const { rows } = rowsFor([bundle()]);
    const published = JSON.stringify(rows);
    expect(published).not.toContain('Pat Example');
    expect(published).not.toContain('3000000000000001');
    expect(published).not.toContain('907-555-0100');
    expect(published).not.toContain('Spenard, $1,650/mo plus');
    expect(rows.postOccurrences[0]).toMatchObject({ authorKey: hash('author:3000000000000001'), textLength: 83, parser: 'rules@2' });
  });

  it('reads the offer with excerpts as evidence', () => {
    const { rows } = rowsFor([bundle()]);
    expect(rows.offers[0]).toMatchObject({ offerKind: 'for_rent', bedrooms: 2, bathrooms: 1, placeHint: 'Spenard' });
    expect(rows.prices).toMatchObject([
      { priceIndex: 0, amount: 1650, role: 'rent', period: 'month' },
      { priceIndex: 1, amount: 1650, role: 'deposit', period: null },
    ]);
    expect(rows.excerpts).toContainEqual({ postOccurrenceId: 'test:2000000000000001', offerIndex: 0, field: 'bedrooms', excerpt: '2 bed' });
  });

  it('drops the address of a poster looking for a place', () => {
    const wanted = post({ body: 'Looking for a 2 bedroom to rent, we live at 1234 W 32nd Ave now' });
    const { rows } = rowsFor([bundle([wanted])]);
    expect(rows.offers[0]!.offerKind).toBe('wanted_to_rent');
    expect(rows.offers[0]!.address).toBeNull();
    expect(rows.excerpts.filter((q) => q.field === 'address')).toEqual([]);
  });

  it("keeps the later bundle's copy of a post", () => {
    const older = bundle([post({ body: '2 bed for rent $1,500/mo' })], 'old', '2026-11-01T00:00:00Z');
    const newer = bundle([post({ body: '2 bed for rent $1,400/mo' })], 'new', '2026-12-01T00:00:00Z');
    const { rows, merged } = rowsFor([newer, older]);
    expect(merged.bundleIds).toEqual(['old', 'new']);
    expect(rows.postOccurrences).toHaveLength(1);
    expect(rows.postOccurrences[0]!.bundleId).toBe('new');
    expect(rows.prices[0]!.amount).toBe(1400);
  });

  it('reads a recovery row as the text of the occurrence it names, in a later bundle', () => {
    const empty = post({ body: null, body_source: null, media_type: 'share' });
    const recovery = post({
      post_occurrence_id: 'test:recovered',
      recovers_occurrence_id: empty.post_occurrence_id,
      fetch_window_id: null,
      body: '2 bed for rent $1,300/mo',
      body_source: 'browser',
    });
    const { rows, merged } = rowsFor([bundle([empty], 'old', '2026-11-01T00:00:00Z'), bundle([recovery], 'new')]);
    expect(rows.postOccurrences).toHaveLength(1);
    expect(rows.postOccurrences[0]).toMatchObject({
      postOccurrenceId: empty.post_occurrence_id,
      mediaType: 'share',
      bodySource: 'browser',
      recoveredBy: 'test:recovered',
      bundleId: 'old',
    });
    expect(rows.prices[0]!.amount).toBe(1300);
    expect(merged.unmatchedRecoveries).toEqual([]);
  });

  it('counts a recovery row whose occurrence no bundle has', () => {
    const recovery = post({ post_occurrence_id: 'test:recovered', recovers_occurrence_id: 'test:missing', fetch_window_id: null });
    const { rows, merged } = rowsFor([bundle([recovery])]);
    expect(rows.postOccurrences).toEqual([]);
    expect(merged.unmatchedRecoveries).toEqual(['test:recovered']);
  });

  it('gives a photo-only post a row and no offer', () => {
    const { rows } = rowsFor([bundle([post({ body: null, body_source: null, photo_count: 1, photo_urls: ['https://scontent.example/1.jpg'] })])]);
    expect(rows.postOccurrences[0]).toMatchObject({ textKey: null, photoCount: 1, parser: null });
    expect(rows.offers).toEqual([]);
  });
});

describe('runChecks', () => {
  it('passes the fixture post', () => {
    const { rows, merged } = rowsFor([bundle()]);
    expect(runChecks(rows, merged).filter((c) => !c.passed && c.severity === 'error')).toEqual([]);
  });

  it("fails an excerpt that names the post's author", () => {
    const { rows, merged } = rowsFor([bundle()]);
    rows.excerpts.push({ postOccurrenceId: 'test:2000000000000001', offerIndex: 0, field: 'place_hint', excerpt: 'ask for Pat Example' });
    expect(runChecks(rows, merged).find((c) => c.name === 'facebook_no_author_names')!.passed).toBe(false);
  });

  it('fails an unmasked phone number', () => {
    const { rows, merged } = rowsFor([bundle()]);
    rows.excerpts.push({ postOccurrenceId: 'test:2000000000000001', offerIndex: 0, field: 'x', excerpt: 'text 907 555 0100' });
    expect(runChecks(rows, merged).find((c) => c.name === 'facebook_no_contact_details')!.passed).toBe(false);
  });
});
