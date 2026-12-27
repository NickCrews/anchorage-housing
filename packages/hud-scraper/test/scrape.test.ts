/** The parts of the HUD scrape that need no answer from HUD. No network. */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '@anchorage-housing/db/testDatabase';

import { checkRows, fiscalYear, scrapeHud } from '../src/scrape.ts';

const temporary: string[] = [];

afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('fiscalYear', () => {
  it('starts a fiscal year in October', () => {
    expect(fiscalYear('2026-09-30')).toBe(2026);
    expect(fiscalYear('2026-10-01')).toBe(2027);
  });
});

describe('checkRows', () => {
  it('fails when no year answered', () => {
    expect(checkRows([], [2026, 2027]).find((c) => c.name === 'hud_any_year_answered')!.passed).toBe(false);
  });
});

describe('scrapeHud', () => {
  it('fails without a token', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-hud-'));
    temporary.push(dir);
    const dbPath = join(dir, 't.duckdb');
    await createTestDatabase(dbPath);
    const saved = process.env.HUD_API_TOKEN;
    delete process.env.HUD_API_TOKEN;
    try {
      expect(await scrapeHud({ dbPath, scrapeDate: '2026-12-18' })).toBe(false);
    } finally {
      if (saved !== undefined) process.env.HUD_API_TOKEN = saved;
    }
  });
});
