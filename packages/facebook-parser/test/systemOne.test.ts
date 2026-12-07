import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseWithCache } from '../src/cache.ts';
import { rulesParser } from '../src/rules.ts';
import { clefHttpClient, systemOneParser, type ClairicClient, type ClefClient } from '../src/systemOne.ts';

const TEXT = 'Nice place on 1890 Glacier Ave, two bedroom, rent is $2,600. Deposit $2,000.';

/** A Clef answer in the shape llama-server's /v1/systemone returned for a room post. */
const clef = (choice: string, housing = 0.9): ClefClient => ({
  name: 'fake-clef',
  decide: async () => ({
    answers: {
      is_housing: { type: 'noul', noul: housing },
      offer_kind: { type: 'choice', choice, probabilities: { [choice]: 0.9, for_sale: 0.1 }, confidence: 0.88 },
    },
  }),
});

/** A Clairic answer in the shape @mlx-node/lm returned for the Glacier Ave post. */
const clairic: ClairicClient = {
  name: 'fake-clairic',
  extract: async () => ({
    answers: {
      building_kind: { value: 'apartment', confidence: 0.99, span: [0, 4] },
      bedrooms: { value: 2, confidence: 0.99, span: [38, 49] },
      bathrooms: { value: 1, confidence: 0.4, span: null },
      rent: { value: 2600, confidence: 0.99, span: [59, 65] },
      rent_period: { value: 'month', confidence: 0.82, span: null },
      deposit: { value: 2000, confidence: 0.99, span: [75, 81] },
      address: { value: '1890 Glacier Ave', confidence: 0.45, span: [14, 30] },
    },
  }),
};

describe('systemOneParser', () => {
  it('takes the offer kind from Clef and confident fields from Clairic', async () => {
    const parser = systemOneParser({ clef: clef('for_rent'), clairic });
    const [post] = await parser.parse([{ textKey: 'k', text: TEXT, postedOn: null }]);
    const offer = post!.offers[0]!;
    expect(post!.housingProbability).toBe(0.9);
    expect(offer.offerKind).toBe('for_rent');
    expect(offer.offerKindConfidence).toBe(0.88);
    expect(offer.buildingKind).toEqual({ value: 'apartment', span: [0, 4], confidence: 0.99 });
    expect(offer.bathrooms).toBeNull();
    // Clairic's address confidence is below 0.6, so the rules address stands.
    expect(offer.address?.value).toBe('1890 Glacier Ave');
    expect(offer.address?.confidence).toBe(0.6);
    expect(offer.prices).toEqual([
      { amount: 2600, role: 'rent', period: 'month', span: [59, 65] },
      { amount: 2000, role: 'deposit', period: null, span: [75, 81] },
    ]);
    expect(post!.classifications).toContainEqual({ question: 'offer_kind', option: 'for_rent', probability: 0.9 });
  });

  it('drops the offer when Clef says the post is not housing', async () => {
    const parser = systemOneParser({ clef: clef('for_rent', 0.1), clairic });
    const [post] = await parser.parse([{ textKey: 'k', text: TEXT, postedOn: null }]);
    expect(post!.offers).toEqual([]);
  });

  it('relabels rules prices as a budget when Clef says the poster is looking', async () => {
    const parser = systemOneParser({ clef: clef('wanted_to_rent') });
    const [post] = await parser.parse([{ textKey: 'k', text: '2 bedroom, $1,500 a month', postedOn: null }]);
    expect(post!.offers[0]!.prices).toMatchObject([{ amount: 1500, role: 'budget' }]);
  });

  it('keeps the rules result for a post a model fails on', async () => {
    const failing: ClefClient = { name: 'down', decide: async () => Promise.reject(new Error('connection refused')) };
    const parser = systemOneParser({ clef: failing });
    const [post] = await parser.parse([{ textKey: 'k', text: TEXT, postedOn: null }]);
    expect(parser.failures.clef).toBe(1);
    expect(post!.offers[0]!.offerKind).toBe('for_rent');
  });

  it('posts the questions to a /v1/systemone endpoint', async () => {
    let seen: { url: string; body: unknown } | null = null;
    const fakeFetch = (async (url: string, init: RequestInit) => {
      seen = { url, body: JSON.parse(init.body as string) };
      return new Response(JSON.stringify({ answers: {} }));
    }) as unknown as typeof fetch;
    await clefHttpClient('http://127.0.0.1:8931/', { fetch: fakeFetch }).decide({ state: 's', questions: {} });
    expect(seen).toEqual({ url: 'http://127.0.0.1:8931/v1/systemone', body: { state: 's', questions: {} } });
  });
});

describe('parseWithCache', () => {
  const dir = mkdtempSync(join(tmpdir(), 'parse-cache-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('parses each text once and reads it back from the cache after', async () => {
    const posts = [
      { textKey: 'a', text: '2 bed for rent $1,200/mo', postedOn: null },
      { textKey: 'a', text: '2 bed for rent $1,200/mo', postedOn: null },
      { textKey: 'b', text: 'house for sale $300,000', postedOn: null },
    ];
    const first = await parseWithCache(rulesParser, posts, dir);
    expect(first.parsedNow).toBe(2);
    expect(readFileSync(first.path, 'utf8').trim().split('\n')).toHaveLength(2);
    const second = await parseWithCache(rulesParser, posts, dir);
    expect(second.parsedNow).toBe(0);
    expect(second.fromCache).toBe(2);
    expect(second.parsed.get('b')!.offers[0]!.offerKind).toBe('for_sale');
  });
});
