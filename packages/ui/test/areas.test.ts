import { describe, expect, it } from 'vitest';

import type { AverageHouse } from '../src/queries/taxes';
import { areasOf, MOST_OTHERS, NONE, REST, searchOf } from '../src/reports/areas';
import { compared, councilsOf, rankOf, share, shareRows } from '../src/reports/cells';
import { total } from '../src/reports/dwellings';
import { GIRDWOOD_MAX_MILLS, PLACES, totalMills } from '../src/reports/incentive/levies';
import { DISTRICTS, districtMills } from '../src/reports/taxes/districts';
import { changeOf, gapOf, homeBill, levied, mainDistrict } from '../src/reports/taxes/figures';

const COUNCILS = ['Girdwood', 'Eagle River', 'Spenard'];

describe('the areas in a link', () => {
  it('are the whole Muni, or an area and the rest', () => {
    expect(areasOf({}, COUNCILS)).toMatchObject({ here: { id: 'all' }, others: [] });
    const { here, others } = areasOf({ area: 'Girdwood' }, COUNCILS);
    expect([here.id, others.map((a) => a.id)]).toEqual(['Girdwood', [REST]]);
    expect(['Girdwood', 'Spenard', null].map((c) => [here.has(c), others[0]!.has(c)])).toEqual([[true, false], [false, true], [false, true]]);
  });
  it('ignore a name that is not there, a repeat, and more than a chart can show', () => {
    expect(areasOf({ area: 'Narnia', vs: 'Narnia' }, COUNCILS)).toMatchObject({ here: { id: 'all' }, others: [] });
    expect(areasOf({ area: 'Girdwood', vs: 'Spenard,Narnia,Girdwood,Spenard,all' }, COUNCILS).others.map((a) => a.id)).toEqual(['Spenard', 'all']);
    expect(areasOf({ area: 'Girdwood', vs: 'Spenard,all,bowl,eagle-river' }, COUNCILS).others).toHaveLength(MOST_OTHERS);
    expect(areasOf({ vs: 'rest' }, COUNCILS).others).toEqual([]);
  });
  it.each([
    ['all', []],
    ['all', ['Girdwood']],
    ['Girdwood', [REST]],
    ['Girdwood', []],
    ['Girdwood', ['all']],
    ['Spenard', ['Girdwood', 'all', 'eagle-river']],
  ])('come back from their link: %s against %s', (area, vs) => {
    const areas = areasOf(searchOf(area, vs), COUNCILS);
    expect([areas.here.id, areas.others.map((a) => a.id)]).toEqual([area, vs]);
  });
  it('leave out of the link what goes without saying', () => {
    expect(searchOf('all', [])).toEqual({});
    expect(searchOf('Girdwood', [REST])).toEqual({ area: 'Girdwood' });
    expect(searchOf('Girdwood', [])).toEqual({ area: 'Girdwood', vs: NONE });
  });
});

describe('shares of an area', () => {
  const cells = [
    { council: 'Girdwood', type: 'a', n: 30 },
    { council: 'Girdwood', type: 'b', n: 10 },
    { council: 'Spenard', type: 'b', n: 9 },
    { council: null, type: 'c', n: 1 },
  ];
  it('have a mark for every area, and none for one without any', () => {
    const rows = shareRows(cells, areasOf({ area: 'Girdwood', vs: 'rest,Spenard,Eagle River' }, COUNCILS), ['a', 'b', 'c', 'd'].map((key) => ({ key, name: key })), (c) => ({ [c.type]: c.n }), { of: 'things' });
    expect(rows.map((r) => [r.key, r.marks.map((m) => m && m.value)])).toEqual([['a', [0.75, 0, 0, null]], ['b', [0.25, 0.9, 1, null]], ['c', [0, 0.1, 0, null]]]);
    expect(rows[1]!.marks[0].tip).toBe('In Girdwood, this is 10 of 40 things, or 25%.');
    expect(rows[1]!.marks[1]!.tip).toBe('In the rest of the Muni, this is 9 of 10 things, or 90%.');
  });
  it('are compared in one sentence, without the areas that have none', () => {
    const { others } = areasOf({ area: 'Girdwood', vs: 'rest,Spenard,all' }, COUNCILS);
    expect(compared(others, ['90%', null, '33%'])).toBe(' In the rest of the Muni, it is 90%; in the whole Muni, 33%.');
    expect(compared(others, [])).toBe('');
  });
  it('are offered only for councils with enough', () => {
    expect(councilsOf(cells, (c) => c.n)).toEqual(['Girdwood']);
  });
  it('keep a decimal when small', () => {
    expect([0, 0.021, 0.0949, 0.0951, 1].map(share)).toEqual(['0%', '2.1%', '9.5%', '10%', '100%']);
  });
});

describe('the tax rates', () => {
  it('agree with the ones the tax incentive uses', () => {
    expect(districtMills(DISTRICTS[4]!)).toBeCloseTo(totalMills('girdwood'));
    expect(districtMills(DISTRICTS[3]!)).toBeCloseTo(totalMills('bowl'));
    expect(districtMills(DISTRICTS[10]!)).toBeCloseTo(totalMills('north'));
    expect(districtMills(DISTRICTS[15]!)).toBeCloseTo(totalMills('turnagain'));
    expect(PLACES.girdwood.localMills).toBeLessThanOrEqual(GIRDWOOD_MAX_MILLS);
  });
  it('take the homeowner exemption off a home, up to its limit', () => {
    expect(homeBill(500_000, 10)).toBe(4250);
    expect(homeBill(100_000, 10)).toBe(600);
  });
  it('add up what property in several districts pays', () => {
    const levies = levied([{ district: '4', taxable: 1_000_000 }, { district: '3', taxable: 1_000_000 }, { district: 'none', taxable: 5 }]);
    expect(total(levies, (l) => l.dollars)).toBeCloseTo(1000 * (12.08 + 15.57));
    expect(total(levies, (l) => l.mills)).toBeCloseTo((12.08 + 15.57) / 2);
    expect(levies.find((l) => l.key === 'girdwood')).toMatchObject({ mills: 2.67 });
  });
});

describe('what makes values differ', () => {
  it('splits the gap between two areas into parts that add up to it', () => {
    const house = (land: number, usual_land: number, building: number, usual_building: number): AverageHouse => ({ houses: 20, value: land + building, land, usual_land, building, usual_building, lot: 1, year: 1 });
    const [here, there] = [house(200, 140, 500, 390), house(120, 122, 340, 360)];
    const gap = gapOf(here, there);
    expect(gap).toEqual({ lot: 18, place: 62, age: 30, building: 130 });
    expect(total(Object.values(gap), (n) => n)).toBe(here.value - there.value);
  });
  it('tells growth from new appraisals', () => {
    const { all, built, reappraised } = changeOf([{ now: 130, before_2: 100, built: 10 }]);
    expect(all).toBeCloseTo(0.3);
    expect(built).toBeCloseTo(0.1);
    expect(reappraised).toBeCloseTo(0.2);
  });
});

it('says the place of a row in words', () => {
  expect([0, 1, 2, 10, 20, 27].map((i) => rankOf(i, 35))).toEqual(['highest of 35', '2nd highest of 35', '3rd highest of 35', '11th highest of 35', '21st highest of 35', '28th highest of 35']);
});

it("gives a neighborhood its own district's rates only when nearly all of it is there", () => {
  expect(mainDistrict([{ district: '4', taxable: 95 }, { district: '15', taxable: 5 }])?.girdwood).toBeGreaterThan(0);
  expect(mainDistrict([{ district: '1', taxable: 60 }, { district: '2', taxable: 40 }])).toBeNull();
});
