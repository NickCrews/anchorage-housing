import { describe, expect, it } from 'vitest';

import type { AverageHouse } from '../src/queries/taxes';
import { ALL, pick, REST } from '../src/owners/figures';
import { areasOf, besideRest, MOST_GROUPS, picksOf, searchOf } from '../src/reports/areas';
import { compared, councilsOf, rankOf, share, shareRows } from '../src/reports/cells';
import { inAreas, kindsIn, narrowed } from '../src/reports/compare';
import { total } from '../src/reports/dwellings';
import { GIRDWOOD_MAX_MILLS, PLACES, totalMills } from '../src/reports/incentive/levies';
import { DISTRICTS, districtMills } from '../src/reports/taxes/districts';
import { changeOf, gapOf, homeBill, levied, mainDistrict } from '../src/reports/taxes/figures';

const COUNCILS = ['Girdwood', 'Eagle River', 'Spenard'];

/** The areas that a link's groups ask for. */
const areasIn = (groups?: string) => areasOf(picksOf({ groups }, COUNCILS));
const idsIn = (groups?: string) => {
  const { here, others } = areasIn(groups);
  return [here, ...others].map((a) => a.id);
};

describe('the groups in a link', () => {
  it('are the whole Muni when it asks for none, or what the page starts with', () => {
    expect(idsIn()).toEqual([ALL]);
    expect(picksOf({}, COUNCILS, [pick('Spenard')])).toEqual([pick('Spenard')]);
  });
  it('can be an area and everywhere else', () => {
    const { here, others } = areasIn('Girdwood,rest');
    expect(['Girdwood', 'Spenard', null].map((c) => [here.has(c), others[0]!.has(c)])).toEqual([[true, false], [false, true], [false, true]]);
  });
  it('ignore a name that is not there, a repeat, and more than a chart can show', () => {
    expect(idsIn('Narnia')).toEqual([ALL]);
    expect(idsIn('Girdwood,Spenard,Narnia,Girdwood,all')).toEqual(['Girdwood', 'Spenard', ALL]);
    expect(idsIn('Girdwood,Spenard,all,bowl,eagle-river')).toHaveLength(MOST_GROUPS);
    expect(areasOf(picksOf({ groups: 'Narnia' })).here.id).toBe('Narnia');
  });
  it('have the rest of the Muni only beside a part of it', () => {
    expect(idsIn('all,rest')).toEqual([ALL]);
    expect(idsIn('rest')).toEqual([ALL]);
    expect(idsIn('rest,Girdwood')).toEqual(['Girdwood', REST]);
    expect(besideRest('Girdwood')).toEqual([pick('Girdwood'), pick(REST)]);
    expect(besideRest(ALL)).toEqual([pick(ALL)]);
  });
  it('keep their kinds, which a page without kinds leaves out', () => {
    const picks = [pick('Girdwood', 'often'), pick('Girdwood', 'occasional'), pick(REST, 'often')];
    expect(picksOf(searchOf(picks), COUNCILS)).toEqual(picks);
    expect(idsIn(searchOf(picks).groups)).toEqual(['Girdwood', REST]);
  });
});

describe('dwellings set side by side', () => {
  const some = (council: string, type: string, n: number) => Array.from({ length: n }, () => ({ council, type }));
  const all = [...some('Girdwood', 'a', 12), ...some('Girdwood', 'b', 3), ...some('Spenard', 'b', 20), ...some('Eagle River', 'a', 9)];
  const groups = inAreas(all, (d) => d.council, areasIn('Girdwood,Spenard,Eagle River'));
  it('leave out an area with too few', () => {
    expect(groups.map((g) => g.items.length)).toEqual([15, 20, 0]);
    expect(narrowed(groups, (d) => d.type === 'a').map((g) => g.items.length)).toEqual([12, 0, 0]);
  });
  it('have a row for each kind that some area has enough of', () => {
    const rows = (order?: string[]) => kindsIn(groups, (d) => d.type, order).map((k) => [k.key, k.sets.map((s) => s.length)]);
    expect(rows()).toEqual([['a', [12, 0, 0]], ['b', [3, 20, 0]]]);
    expect(rows(['b', 'a']).map(([key]) => key)).toEqual(['b', 'a']);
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
    const rows = shareRows(cells, areasIn('Girdwood,rest,Spenard,Eagle River'), ['a', 'b', 'c', 'd'].map((key) => ({ key, name: key })), (c) => ({ [c.type]: c.n }), { of: 'things' });
    expect(rows.map((r) => [r.key, r.marks.map((m) => m && m.value)])).toEqual([['a', [0.75, 0, 0, null]], ['b', [0.25, 0.9, 1, null]], ['c', [0, 0.1, 0, null]]]);
    expect(rows[1]!.marks[0].tip).toBe('In Girdwood, this is 10 of 40 things, or 25%.');
    expect(rows[1]!.marks[1]!.tip).toBe('In the rest of the Muni, this is 9 of 10 things, or 90%.');
  });
  it('are compared in one sentence, without the areas that have none', () => {
    const { others } = areasIn('Girdwood,rest,Spenard,all');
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
