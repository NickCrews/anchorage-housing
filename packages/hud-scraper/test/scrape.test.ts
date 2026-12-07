import { describe, expect, it } from 'vitest';
import { checkRows, fiscalYear, parseFmrResponse } from '../src/scrape.ts';

/** The shape HUD's API documents for a county in a metro area. Synthetic rents. */
const ANSWER = {
  data: {
    county_name: 'Anchorage Municipality',
    area_name: 'Anchorage, AK MSA',
    area_code: 'METRO11260M11260',
    basicdata: { 'Efficiency': 1100, 'One-Bedroom': 1250, 'Two-Bedroom': 1600, 'Three-Bedroom': 2250, 'Four-Bedroom': 2600, year: '2026' },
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
      areaCode: 'METRO11260M11260',
      areaName: 'Anchorage, AK MSA',
      bedrooms: 0,
      fairMarketRent: 1100,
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
