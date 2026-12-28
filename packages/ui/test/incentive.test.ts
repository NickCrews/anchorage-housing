import { beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';

import { MUNI_TAXABLE, PLACES, totalMills } from '../src/reports/incentive/levies';
import { benefitOf, calculus, describeDwellings, movedBy, outcome, profileOf, type Dwelling } from '../src/reports/incentive/model';
import { DEFAULTS, formatSettings, parseSettings, type Settings } from '../src/reports/incentive/settings';
import { INCENTIVE_DWELLINGS_SQL, type IncentiveDwelling } from '../src/queries/incentive';
import { prepareNames } from '../src/queries/names';
import { prepareOwners } from '../src/queries/owners';
import { prepareRecords } from '../src/queries/records';
import { HOME_1, HOME_2, PARCEL_1, seedCity } from './city';
import { openSite, type Site } from './site';

const row = (changes: Partial<IncentiveDwelling> = {}): IncentiveDwelling => ({
  id: 'a', parcel_id: 'p', council: 'Girdwood', bedrooms: 2, owner_id: 'o', sort: 'person', place: 'muni', operated_by: 'owner', fleet: 1, closed: 0, earnings: 40_000,
  living_units: 1, parcel_type: 'CONDO', year_built: 1985, land: 0, building: 400_000, taxable: 400_000, ...changes,
});
const dwelling = (changes?: Partial<IncentiveDwelling>, rent = 2000): Dwelling => describeDwellings([row(changes)], () => rent)[0]!;
const settings = (changes: Partial<Settings> = {}): Settings => ({ ...DEFAULTS, ...changes });

describe('the dwellings query', () => {
  let site: Site;
  let rows: IncentiveDwelling[];
  beforeAll(async () => {
    site = await openSite(seedCity);
    await prepareNames(site);
    await prepareRecords(site, DEFAULT_ASSUMPTIONS);
    await prepareOwners(site);
    rows = await site.read(INCENTIVE_DWELLINGS_SQL);
  });

  it('has each dwelling listed whole once, with its owner', () => {
    expect(rows.filter((r) => r.parcel_id !== null).map((r) => r.id).toSorted()).toEqual([HOME_1, HOME_2]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect(rows.find((r) => r.id === HOME_1)).toMatchObject({ parcel_id: PARCEL_1, council: 'Downtown', place: 'property' });
    // Ann also holds Acme's dwelling, so both are in a fleet of two.
    expect(rows.filter((r) => r.parcel_id !== null).map((r) => r.fleet)).toEqual([2, 2]);
  });

  it('splits a value with no split on file, and takes off the homeowner exemption', () => {
    // $400,000, of which 74% is usual for a house; an owner’s home is exempt for up to $75,000.
    expect(rows.find((r) => r.id === HOME_1)).toMatchObject({ building: 296_000, land: 104_000, taxable: 325_000 });
    expect(rows.find((r) => r.id === HOME_2)).toMatchObject({ taxable: 400_000 });
  });

  it('divides what the finished nights earned by the part of a year’s earnings that falls in them', async () => {
    const months = await site.rows<{ month: number; nights: number; days: number; revenue: number }>(
      'SELECT month(month)::INTEGER AS month, nights::INTEGER AS nights, day(last_day(month))::INTEGER AS days, revenue FROM est_listing_months WHERE listing_id = 10 AND is_past',
    );
    // AirROI's averages for Anchorage, of 40,810 in a year.
    const usual: Record<number, number> = { 10: 2750, 11: 2140, 12: 2630 };
    const seen = months.reduce((sum, m) => sum + ((usual[m.month]! / 40_810) * m.nights) / m.days, 0);
    const revenue = months.reduce((sum, m) => sum + m.revenue, 0);
    expect(revenue).toBeGreaterThan(0);
    expect(rows.find((r) => r.id === HOME_1)!.earnings).toBeCloseTo(revenue / seen, 2);
  });
});

describe('profiles', () => {
  const of = (changes: Partial<IncentiveDwelling>) => profileOf(row(changes));
  it('sorts by where the owner lives, how many they list, and nights held back', () => {
    expect(of({ place: 'property', closed: 40 })).toBe('home');
    expect(of({ place: 'property', closed: 40, living_units: 2 })).toBe('spare');
    expect(of({ place: 'property', closed: 2 })).toBe('spare');
    expect(of({ closed: 40 })).toBe('getaway');
    expect(of({ closed: 2, fleet: 2 })).toBe('single');
    expect(of({ closed: 40, fleet: 3 })).toBe('fleet');
    expect(of({ owner_id: null, place: 'unknown' })).toBe('unknown');
  });
});

describe('the tax rates', () => {
  it('add up to the totals in the Muni’s table for the main district of each place', () => {
    expect(totalMills('girdwood')).toBeCloseTo(12.08);
    expect(totalMills('bowl')).toBeCloseTo(15.57);
    expect(totalMills('north')).toBeCloseTo(15.76);
    expect(totalMills('turnagain')).toBeCloseTo(6.9);
  });
});

describe('the benefit', () => {
  it('is the building at every rate, or only the service area’s', () => {
    expect(benefitOf(dwelling(), settings())).toBeCloseTo((400_000 * totalMills('girdwood')) / 1000);
    expect(benefitOf(dwelling(), settings({ levies: 'local', percent: 50 }))).toBeCloseTo((200_000 * PLACES.girdwood.localMills) / 1000);
  });
  it('covers the converted dwelling’s part of a shared building, or all of it', () => {
    const spare = dwelling({ place: 'property', living_units: 4 });
    expect(benefitOf(spare, settings({ covers: 'structure' }))).toBeCloseTo(4 * benefitOf(spare, settings()));
  });
  it('can’t pass the tax on the building unless it is cash', () => {
    const cheap = dwelling({ building: 100_000 });
    expect(benefitOf(cheap, settings({ formula: 'credit', amount: 5000 }))).toBeCloseTo((100_000 * totalMills('girdwood')) / 1000);
    expect(benefitOf(cheap, settings({ formula: 'cash', amount: 5000 }))).toBe(5000);
  });
  it('covers no more than what the owner pays tax on', () => {
    expect(benefitOf(dwelling({ taxable: 0 }), settings())).toBe(0);
  });
});

describe('the owner’s year', () => {
  it('sets guests against a tenant, after costs', () => {
    const year = calculus(dwelling(), settings({ earnings: 100, strCosts: 35, ltrCosts: 10 }))!;
    expect(year).toMatchObject({ short: 26_000, long: 21_600, ownUse: 0, gap: 4400 });
    expect(calculus(dwelling({ closed: 40 }), settings({ earnings: 100, ownUse: 10_000 }))!.gap).toBe(14_400);
    expect(calculus(dwelling({ earnings: null }), settings())).toBeNull();
  });
});

describe('the outcome', () => {
  const many = (n: number, changes?: Partial<IncentiveDwelling>) => describeDwellings(Array.from({ length: n }, (_, i) => row({ id: `${i}`, parcel_id: `${i}`, ...changes })), () => 2000);
  it('moves no one with no benefit, and more with a larger one', () => {
    expect(movedBy(5000, 0)).toBe(0);
    expect(movedBy(5000, 10_000)).toBeGreaterThan(movedBy(5000, 5000));
    expect(movedBy(0, 5000)).toBeGreaterThan(movedBy(30_000, 5000));
    expect(outcome(many(10), settings({ formula: 'cash', amount: 0 }))).toMatchObject({ added: 0, anyway: 0, cost: 0, costPerAdded: null });
  });
  it('leaves out other places, owners who don’t qualify, and an owner’s own home', () => {
    const mixed = [...many(3), ...many(4, { council: 'Downtown', fleet: 5 }), ...many(2, { place: 'property', closed: 50 })];
    expect(outcome(mixed, settings()).qualify).toBe(3);
    expect(outcome(mixed, settings({ scope: 'muni' })).qualify).toBe(7);
    expect(outcome(mixed, settings({ scope: 'muni', who: 'small' })).qualify).toBe(3);
  });
  it('stops at the most dwellings allowed', () => {
    const o = outcome(many(500), settings({ max: 5 }), 'high');
    expect(o.added + o.anyway).toBeCloseTo(5);
  });
  it('spreads all of the cost over those who pay each levy', () => {
    const o = outcome([...many(100), ...many(100, { council: 'Downtown' })], settings({ scope: 'muni' }));
    const paid = (o.sharedMills * MUNI_TAXABLE + Object.entries(o.localMills).reduce((sum, [place, mills]) => sum + mills * PLACES[place as keyof typeof PLACES].taxable, 0)) / 1000;
    expect(paid).toBeCloseTo(o.cost, 4);
    expect(o.localMills.north).toBe(0);
  });
  it('charges a cash payment to whoever runs the program', () => {
    expect(outcome(many(100), settings({ formula: 'cash' }))).toMatchObject({ sharedMills: 0 });
    expect(outcome(many(100), settings({ formula: 'cash', scope: 'muni' })).localMills.girdwood).toBe(0);
  });
});

describe('settings in a link', () => {
  it('keeps only what differs, and reads it back', () => {
    expect(formatSettings(DEFAULTS)).toBeUndefined();
    const changed = settings({ scope: 'muni', formula: 'cash', amount: 12_000 });
    expect(formatSettings(changed)).toBe('scope:muni,formula:cash,amount:12000');
    expect(parseSettings(formatSettings(changed))).toEqual(changed);
  });
  it('ignores what it can’t read', () => {
    expect(parseSettings('scope:mars,years:99,toString:1,amount:,junk')).toEqual(settings({ years: 10 }));
  });
});
