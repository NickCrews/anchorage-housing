/**
 * The HUD scrape against HUD's recorded FY2026 answer for Alaska. No network:
 * the request is replaced with `fetchYear`.
 */

import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { connect } from '@anchorage-housing/db/connect';

import { checkRows, fiscalYear, metroRents, parseStateResponse, scrapeHud } from '../src/scrape.ts';

/** HUD's answer for fmr/statedata/AK?year=2026, recorded 2026-12-18. */
const ANSWER = JSON.parse(readFileSync(new URL('fixtures/statedata-AK-2026.json', import.meta.url), 'utf8')) as {
  data: { year: string; counties: Record<string, unknown>[]; metroareas: Record<string, unknown>[] };
};

/** The recorded answer as HUD's answer for another year. */
function answerFor(year: number): unknown {
  return { data: { ...ANSWER.data, year: String(year) } };
}

const temporary: string[] = [];

afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function dbPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-hud-'));
  temporary.push(dir);
  return join(dir, 't.duckdb');
}

describe('fiscalYear', () => {
  it('starts a fiscal year in October', () => {
    expect(fiscalYear('2026-09-30')).toBe(2026);
    expect(fiscalYear('2026-10-01')).toBe(2027);
  });
});

describe('parseStateResponse', () => {
  const rows = parseStateResponse(ANSWER, 2026, '2026-12-18');

  it('reads five rows for each of the 30 boroughs and census areas', () => {
    expect(rows).toHaveLength(150);
    expect(new Set(rows.map((r) => r.countyFips)).size).toBe(30);
  });

  it('gives a borough in a metro area that area', () => {
    expect(rows.filter((r) => r.countyFips === '02020')).toEqual(
      [1152, 1243, 1631, 2268, 2736].map((fairMarketRent, bedrooms) => ({
        fiscalYear: 2026,
        countyFips: '02020',
        countyName: 'Anchorage Municipality',
        fmrAreaCode: 'METRO11260M11260',
        fmrAreaName: 'Anchorage, AK HUD Metro FMR Area',
        bedrooms,
        fairMarketRent,
        scrapeDate: '2026-12-18',
      })),
    );
    expect(rows.find((r) => r.countyFips === '02170')!.fmrAreaCode).toBe('METRO11260N02170');
    expect(rows.find((r) => r.countyFips === '02090')!.fmrAreaCode).toBe('METRO21820M21820');
  });

  it('codes a borough outside a metro area by its HUD entity id', () => {
    expect(rows.find((r) => r.countyFips === '02050' && r.bedrooms === 2)).toMatchObject({
      countyName: 'Bethel Census Area',
      fmrAreaCode: '0205099999',
      fmrAreaName: 'Bethel Census Area, AK',
      fairMarketRent: 1938,
    });
  });

  it('rejects an answer for another year', () => {
    expect(() => parseStateResponse(ANSWER, 2025, '2026-12-18')).toThrow(/year 2026/);
  });

  it('rejects an answer with no counties', () => {
    expect(() => parseStateResponse({ data: { year: '2026' } }, 2026, '2026-12-18')).toThrow(/counties/);
  });
});

describe('checkRows', () => {
  const rows = parseStateResponse(ANSWER, 2026, '2026-12-18');
  const metros = new Map([[2026, metroRents(ANSWER)]]);
  const check = (name: string, r = rows) => checkRows(r, [2026], metros).find((c) => c.name === name)!;

  it('passes the recorded answer', () => {
    expect(checkRows(rows, [2026], metros).every((c) => c.passed)).toBe(true);
  });

  it('fails a rent outside the plausible range', () => {
    expect(check('hud_rents_plausible', rows.map((r) => ({ ...r, fairMarketRent: 50 }))).passed).toBe(false);
  });

  it('fails when no year answered', () => {
    expect(checkRows([], [2026, 2027]).find((c) => c.name === 'hud_any_year_answered')!.passed).toBe(false);
  });

  it('fails a year missing boroughs', () => {
    expect(check('hud_counties_present', rows.filter((r) => r.countyFips !== '02020' && r.countyFips !== '02050')).passed).toBe(false);
  });

  it("warns on a borough whose rent differs from its metro area's", () => {
    const changed = rows.map((r) => (r.countyFips === '02020' && r.bedrooms === 1 ? { ...r, fairMarketRent: 1300 } : r));
    expect(check('hud_metro_rents_match', changed).passed).toBe(false);
  });
});

describe('scrapeHud', () => {
  it('writes every year read and logs the run', async () => {
    const path = await dbPath();
    const asked: number[] = [];
    const ok = await scrapeHud({
      dbPath: path,
      scrapeDate: '2026-12-18',
      fetchYear: async (year) => {
        asked.push(year);
        return answerFor(year);
      },
    });
    expect(ok).toBe(true);
    expect(asked).toEqual([2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027]);

    const db = await connect(path);
    try {
      expect(await db.count('SELECT count(*) FROM hud_fair_market_rents')).toBe(11 * 150);
      expect(await db.rows('SELECT source, rows_written, error_summary FROM hud_scrape_runs')).toEqual([
        { source: 'fmr/statedata/AK', rows_written: 1650, error_summary: null },
      ]);
    } finally {
      db.close();
    }
  });

  it('keeps the table as it was when a year fails a check', async () => {
    const path = await dbPath();
    expect(await scrapeHud({ dbPath: path, scrapeDate: '2026-12-18', fetchYear: async (y) => answerFor(y) })).toBe(true);

    const short = { data: { ...ANSWER.data, counties: ANSWER.data.counties.slice(0, 10) } };
    const ok = await scrapeHud({
      dbPath: path,
      scrapeDate: '2026-12-19',
      fetchYear: async (y) => (y === 2026 ? short : answerFor(y)),
    });
    expect(ok).toBe(false);

    const db = await connect(path);
    try {
      expect(await db.count("SELECT count(*) FROM hud_fair_market_rents WHERE scrape_date = '2026-12-18'")).toBe(1650);
      expect(await db.count('SELECT count(*) FROM hud_scrape_runs WHERE error_summary IS NOT NULL')).toBe(1);
    } finally {
      db.close();
    }
  });

  it('fails without a token', async () => {
    const saved = process.env.HUD_API_TOKEN;
    delete process.env.HUD_API_TOKEN;
    try {
      expect(await scrapeHud({ dbPath: await dbPath(), scrapeDate: '2026-12-18' })).toBe(false);
    } finally {
      if (saved !== undefined) process.env.HUD_API_TOKEN = saved;
    }
  });
});
