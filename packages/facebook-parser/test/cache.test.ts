import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { parseWithCache } from '../src/cache.ts';
import { rulesParser } from '../src/rules.ts';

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
