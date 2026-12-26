/**
 * The HUD scrape against the live HUD User API: one scrape of every fiscal
 * year into a scratch database, then the shape of what HUD answered. Stricter
 * than the scrape's checks: a failure here means HUD's answers changed in a
 * way the table, its docs or its readers may not expect.
 *
 * Tagged `network` and `hud-api-key`. Without `HUD_API_TOKEN` it fails rather
 * than skipping; skip it with `vitest run --tags-filter='!network'`.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { connectTest } from '@anchorage-housing/db/testDatabase';
import type { Database } from '@anchorage-housing/db/database';
import { todayUtc } from '@anchorage-housing/utils/dates';

import {
  checkRows,
  FIRST_FISCAL_YEAR,
  fetchStateYear,
  fiscalYear,
  metroRents,
  parseStateResponse,
  scrapeHud,
  type FmrRow,
} from '../src/scrape.ts';

/** Changed boroughs and census areas: the fiscal years HUD lists each. */
const CHANGED_COUNTIES: Record<string, [first: number, last: number | null]> = {
  '02270': [FIRST_FISCAL_YEAR, 2019], // Wade Hampton Census Area, renamed Kusilvak
  '02158': [2020, null], // Kusilvak Census Area
  '02261': [FIRST_FISCAL_YEAR, 2022], // Valdez-Cordova Census Area, split
  '02063': [2023, null], // Chugach Census Area
  '02066': [2023, null], // Copper River Census Area
};

const METRO_CODES: Record<string, string> = {
  '02020': 'METRO11260M11260', // Anchorage
  '02170': 'METRO11260N02170', // Matanuska-Susitna
  '02090': 'METRO21820M21820', // Fairbanks North Star
};

describe('the live HUD User API', { tags: ['network', 'hud-api-key'] }, () => {
  const token = process.env.HUD_API_TOKEN;
  const scrapeDate = todayUtc();
  const latest = fiscalYear(scrapeDate);
  const years = Array.from({ length: latest - FIRST_FISCAL_YEAR + 1 }, (_, i) => FIRST_FISCAL_YEAR + i);
  let dir: string;
  let db: Database;
  let passed: boolean;

  beforeAll(async () => {
    if (!token) {
      throw new Error(
        "HUD_API_TOKEN is not set. Register at https://www.huduser.gov/hudapi/public/register and put it in the repo's .env, or skip this test with --tags-filter='!network'.",
      );
    }
    dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-hud-live-'));
    const dbPath = join(dir, 'db.duckdb');
    passed = await scrapeHud({ dbPath, scrapeDate, token });
    db = await connectTest(dbPath);
  });

  afterAll(async () => {
    db?.close();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('passes its checks and logs the run', async () => {
    expect(passed).toBe(true);
    const runs = await db.rows<{ source: string; rows_written: number; error_summary: string | null }>(
      'SELECT source, rows_written, error_summary FROM hud_scrape_runs',
    );
    expect(runs).toEqual([{ source: 'fmr/statedata/AK', rows_written: expect.any(Number), error_summary: null }]);
    expect(runs[0]!.rows_written).toBe(await db.count('SELECT count(*) FROM hud_fair_market_rents'));
  });

  it('has five bedroom counts for 29 boroughs and census areas through FY2022, 30 after', async () => {
    const counts = await db.rows<{ fiscal_year: number; counties: number; rows: number }>(`
      SELECT fiscal_year, count(DISTINCT county_fips)::INTEGER AS counties, count(*)::INTEGER AS rows
      FROM hud_fair_market_rents GROUP BY fiscal_year ORDER BY fiscal_year`);
    expect(counts).toEqual(
      years.map((y) => {
        const counties = y <= 2022 ? 29 : 30;
        return { fiscal_year: y, counties, rows: counties * 5 };
      }),
    );
  });

  it('lists each changed borough or census area only in its years', async () => {
    for (const [fips, [first, last]] of Object.entries(CHANGED_COUNTIES)) {
      const span = await db.rows<{ first: number; last: number }>(
        `SELECT min(fiscal_year) AS first, max(fiscal_year) AS last FROM hud_fair_market_rents WHERE county_fips = '${fips}'`,
      );
      expect(span, fips).toEqual([{ first, last: last ?? latest }]);
    }
  });

  it('puts the three metro boroughs in their metro areas every year', async () => {
    for (const [fips, code] of Object.entries(METRO_CODES)) {
      const codes = await db.rows<{ fmr_area_code: string }>(
        `SELECT DISTINCT fmr_area_code FROM hud_fair_market_rents WHERE county_fips = '${fips}'`,
      );
      expect(codes, fips).toEqual([{ fmr_area_code: code }]);
    }
  });

  it('makes every other borough or census area its own FMR area', async () => {
    const others = await db.count(`
      SELECT count(*) FROM hud_fair_market_rents
      WHERE county_fips NOT IN ('02020', '02170', '02090') AND fmr_area_code <> county_fips || '99999'`);
    expect(others).toBe(0);
  });

  describe('one year, parsed and checked', () => {
    const year = latest - 1;
    let body: unknown;
    let rows: FmrRow[];

    beforeAll(async () => {
      body = await fetchStateYear(token!, year);
      rows = parseStateResponse(body, year, scrapeDate);
    });

    const check = (name: string, r: readonly FmrRow[]) =>
      checkRows(r, [year], new Map([[year, metroRents(body)]])).find((c) => c.name === name)!;

    it('passes every check', () => {
      expect(checkRows(rows, [year], new Map([[year, metroRents(body)]])).filter((c) => !c.passed)).toEqual([]);
    });

    it('rejects the answer as another year', () => {
      expect(() => parseStateResponse(body, year + 1, scrapeDate)).toThrow(new RegExp(`year ${year}`));
    });

    it('fails a rent outside the plausible range', () => {
      expect(check('hud_rents_plausible', rows.map((r) => ({ ...r, fairMarketRent: 50 }))).passed).toBe(false);
    });

    it('fails a year missing boroughs', () => {
      expect(check('hud_counties_present', rows.filter((r) => r.countyFips !== '02020' && r.countyFips !== '02050')).passed).toBe(false);
    });

    it("warns on a borough whose rent differs from its metro area's", () => {
      const changed = rows.map((r) => (r.countyFips === '02020' && r.bedrooms === 1 ? { ...r, fairMarketRent: r.fairMarketRent + 50 } : r));
      expect(check('hud_metro_rents_match', changed).passed).toBe(false);
    });
  });
});
