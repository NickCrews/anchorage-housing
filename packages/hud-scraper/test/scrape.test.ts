import { describe, expect, it } from 'vitest';
import { checkRows, fiscalYear, parseFmrResponse } from '../src/scrape.ts';

/** HUD's answer for fmr/data/0202099999?year=2026, recorded 2026-12-07. */
const ANSWER = {
  data: {
    county_name: 'Anchorage Municipality, AK',
    counties_msa: '',
    town_name: '',
    metro_status: '1.0',
    metro_name: 'Anchorage, AK',
    area_name: 'Anchorage, AK HUD Metro FMR Area',
    basicdata: { 'Efficiency': 1152, 'One-Bedroom': 1243, 'Two-Bedroom': 1631, 'Three-Bedroom': 2268, 'Four-Bedroom': 2736, year: '2026' },
  },
};

describe('HUD scrape', () => {
  it('starts a fiscal year in October', () => {
    expect(fiscalYear('2026-09-30')).toBe(2026);
    expect(fiscalYear('2026-10-01')).toBe(2027);
  });

  it('reads one row per bedroom count', () => {
    const rows = parseFmrResponse(ANSWER, 2026, '2026-12-06');
    expect(rows).toHaveLength(5);
    expect(rows[0]).toEqual({
      fiscalYear: 2026,
      areaCode: '0202099999',
      areaName: 'Anchorage, AK HUD Metro FMR Area',
      bedrooms: 0,
      fairMarketRent: 1152,
      scrapeDate: '2026-12-06',
    });
  });

  it('rejects an answer with no rents', () => {
    expect(() => parseFmrResponse({ data: {} }, 2026, '2026-12-06')).toThrow(/basicdata/);
  });

  it('fails a rent outside the plausible range', () => {
    const rows = parseFmrResponse(ANSWER, 2026, '2026-12-06').map((r) => ({ ...r, fairMarketRent: 50 }));
    expect(checkRows(rows, [2026]).find((c) => c.name === 'hud_rents_plausible')!.passed).toBe(false);
  });
});
