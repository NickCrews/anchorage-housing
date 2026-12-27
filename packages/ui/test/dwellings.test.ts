/** What the reports on dwellings count: the queries over the made-up city and a few listings' nights, and the functions that sort their rows. */
import { beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';
import { PARCEL_COLUMNS, type ParcelRow } from '@anchorage-housing/price-model/parcel';

import type { Dwelling } from '../src/owners/figures';
import { councilMonthsSql, DWELLING_FACTS_SQL, dwellingEarningsSql, guestNightsSql, listedParcelsSql, REGISTRATIONS_SQL, TYPE_DWELLINGS_SQL, weekdaysSql } from '../src/queries/dwellings';
import { prepareNames } from '../src/queries/names';
import { prepareOwners } from '../src/queries/owners';
import { prepareRecords } from '../src/queries/records';
import { binned, hasSummer, isCovered, kindsOf, moneyBy, monthsOf, quantile, rentsOf, sizeOf, topShare, type Listed } from '../src/reports/dwellings';
import { scaleTo } from '../src/reports/scale';
import { HOME_1, HOME_2, seedCity } from './city';
import { day, openSite, type Site } from './site';

describe('the listed dwellings of the city', () => {
  let site: Site;
  beforeAll(async () => {
    site = await openSite(seedCity);
    await prepareNames(site);
    await prepareRecords(site, DEFAULT_ASSUMPTIONS);
    await prepareOwners(site);
  });

  it('have their bedrooms, place and price', async () => {
    const facts = await site.read(DWELLING_FACTS_SQL);
    expect(facts).toHaveLength(4);
    expect(facts.find((f) => f.id === HOME_1)).toMatchObject({ bedrooms: 2, price: 100, started: null });
    expect(facts.find((f) => f.id === HOME_2)).toMatchObject({ bedrooms: 3 });
  });

  it('are set against every dwelling and registration', async () => {
    const types = await site.read(TYPE_DWELLINGS_SQL);
    expect(types.reduce((n, t) => n + t.dwellings, 0)).toBe(3);
    expect(await site.one(REGISTRATIONS_SQL)).toEqual({ active: 3, elsewhere: 1 });
  });

  it('have the parcels the rent model reads', async () => {
    const parcels = await site.read(listedParcelsSql(PARCEL_COLUMNS));
    expect(parcels.map((p) => p.id).toSorted()).toEqual([HOME_1, HOME_2].toSorted());
  });
});

/**
 * Four dwellings: `twice` has two listings of the whole, `rooms` has two rooms,
 * and `east` and `west` are rented together as one listing.
 */
describe('nights and earnings', () => {
  let site: Site;
  beforeAll(async () => {
    site = await openSite(seedCity);
    await prepareNames(site);
    await prepareRecords(site, DEFAULT_ASSUMPTIONS);
    await prepareOwners(site);
    await site.run(`CREATE OR REPLACE TABLE who_listings AS SELECT * FROM (VALUES
      ('1', 'twice', NULL, 'Downtown', true), ('2', 'twice', NULL, 'Downtown', true),
      ('3', 'rooms', NULL, 'Spenard', false), ('4', 'rooms', NULL, 'Spenard', false),
      ('5', 'east', NULL, 'Spenard', true), ('5', 'west', NULL, 'Spenard', true)) t(listing_id, dwelling_id, parcel_id, community_council, is_whole)`);
    await site.run(`CREATE OR REPLACE TABLE est_listing_months AS
      SELECT id AS listing_id, month, month < DATE '2026-12-01' AS is_past, 30 AS nights, booked AS nights_booked, booked / 2 AS nights_booked_low, booked AS nights_booked_high,
        20 AS nights_offered, 20 AS nights_offered_high, 100 * booked AS revenue, 50 * booked AS revenue_low, 200 * booked AS revenue_high
      FROM (VALUES (1, 10), (2, 12), (3, 18), (4, 15), (5, 8)) l(id, booked), (VALUES (DATE '2026-11-01'), (DATE '2026-12-01'), (DATE '2027-06-01')) m(month)`);
    await site.run(`CREATE OR REPLACE TABLE est_listings AS SELECT * FROM (VALUES (1, 4), (2, 4), (3, 2), (4, 2), (5, 10)) t(listing_id, guest_capacity)`);
    await site.run(`CREATE OR REPLACE TABLE est_nights AS
      SELECT id AS listing_id, night_date, night_date < DATE '2026-12-02' AS is_past, booked, booked AS booked_low, booked AS booked_high
      FROM (VALUES (1, 1.0), (2, 0.5), (3, 0.5), (4, 1.0), (5, 0.5)) l(id, booked), (VALUES (DATE '2026-11-06'), (DATE '2026-12-05'), (DATE '2027-06-01')) n(night_date)`);
  });

  it('take the listing that earned most, add up rooms, and divide a listing of several dwellings', async () => {
    const earned = await site.read(dwellingEarningsSql('middle'));
    expect(earned.toSorted((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: 'east', revenue: 400, low: 200, high: 800, nights: 30, booked: 8, offered: 20 },
      // The two rooms' nights come to more than the month has.
      { id: 'rooms', revenue: 3300, low: 1650, high: 6600, nights: 30, booked: 30, offered: 30 },
      { id: 'twice', revenue: 1200, low: 600, high: 2400, nights: 30, booked: 12, offered: 20 },
      { id: 'west', revenue: 400, low: 200, high: 800, nights: 30, booked: 8, offered: 20 },
    ]);
  });

  it('add up by month and council, without the months far ahead', async () => {
    const months = await site.read(councilMonthsSql('middle'));
    expect(months.map((m) => [m.month, m.council, m.finished, m.dwellings, m.revenue])).toEqual([
      [day('2026-11-01'), 'Downtown', true, 1, 1200],
      [day('2026-11-01'), 'Spenard', true, 3, 4100],
      [day('2026-12-01'), 'Downtown', false, 1, 1200],
      [day('2026-12-01'), 'Spenard', false, 3, 4100],
    ]);
    expect(monthsOf(months)).toMatchObject([{ month: day('2026-11-01'), dwellings: 4, revenue: 5300 }, { month: day('2026-12-01'), dwellings: 4, revenue: 5300 }]);
  });

  it('count each dwelling once a night, with the guests it has room for', async () => {
    const nights = await site.read(guestNightsSql('middle'));
    // twice: 1 for 4 guests. rooms: 1 at most, for 1 + 2. east and west: a half each, for 2.5 each.
    expect(nights).toEqual([
      { night: day('2026-11-06'), past: true, dwellings: 3, capacity: 12 },
      { night: day('2026-12-05'), past: false, dwellings: 3, capacity: 12 },
    ]);
  });

  it('are booked by day of the week, over past nights', async () => {
    const days = await site.read(weekdaysSql('middle'));
    expect(days).toEqual([
      { council: 'Downtown', weekday: 5, nights: 2, booked: 1.5 },
      { council: 'Spenard', weekday: 5, nights: 4, booked: 2.5 },
    ]);
  });
});

const dwelling = (id: string, more: Partial<Listed> = {}): Listed => ({ ...({} as Dwelling), id, isWhole: true, revenue: 0, type: null, bedrooms: 1, lng: null, lat: null, mainly: null, price: null, started: null, monthly: null, ...more });

describe('sorting dwellings', () => {
  it('names a size, and leaves out groups too small to show', () => {
    expect([dwelling('a', { bedrooms: 0 }), dwelling('b', { bedrooms: 7 }), dwelling('c', { isWhole: false, bedrooms: null }), dwelling('d', { bedrooms: null })].map(sizeOf)).toEqual(['Studio', '5 or more bedrooms', 'Rooms only', null]);
    const many = (n: number, type: string) => Array.from({ length: n }, (_, i) => dwelling(`${type}${i}`, { type }));
    const all = [...many(12, 'Condo'), ...many(20, 'Duplex'), ...many(9, 'Triplex')];
    expect(kindsOf(all, (d) => d.type).map((k) => k.key)).toEqual(['Duplex', 'Condo']);
    expect(kindsOf(all, (d) => d.type, ['Condo', 'Duplex']).map((k) => k.key)).toEqual(['Condo', 'Duplex']);
  });

  it('finds quantiles, top shares and shares of the money', () => {
    expect(quantile([4, 1, 3, 2], 0.5)).toBe(2.5);
    expect(quantile([], 0.5)).toBe(0);
    expect(topShare([10, 60, 20, 10], 0.25)).toBe(0.6);
    expect(topShare([0, 0], 0.5)).toBe(0);
    expect(moneyBy([dwelling('a', { revenue: 30 }), dwelling('b', { revenue: 10, isWhole: false })], (d) => String(d.isWhole)).map((m) => [m.key, m.share])).toEqual([['true', 0.75], ['false', 0.25]]);
  });

  it('puts what is past the last bin in it', () => {
    expect(binned([0, 499, 500, 9000], (n) => n, { from: 0, step: 500, bins: 3 }).map((b) => b.items)).toEqual([[0, 499], [500], [9000]]);
  });

  it('knows a month with few nights on record, and the summer', () => {
    const month = { month: day('2026-09-01'), finished: true, dwellings: 10, revenue: 0, low: 0, high: 0, nights: 60, booked: 0, offered: 0 };
    expect(isCovered(month)).toBe(false);
    expect(isCovered({ ...month, nights: 300 })).toBe(true);
    expect(hasSummer([month])).toBe(false);
    expect(hasSummer([month, { ...month, month: day('2027-06-01') }])).toBe(true);
  });

  it('asks for a rent only for whole dwellings with known bedrooms and parcel', () => {
    const parcels = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as unknown as (ParcelRow & { id: string })[];
    const rents = rentsOf({ predict: (query) => ({ estimate: 1000 * (query.bedrooms ?? 0) }) as never }, [dwelling('a', { bedrooms: 2 }), dwelling('b', { bedrooms: null }), dwelling('c', { isWhole: false }), dwelling('d')], parcels);
    expect([...rents]).toEqual([['a', 2000]]);
  });

  it('marks an axis at round steps', () => {
    expect(scaleTo(879)).toEqual({ top: 1000, ticks: [0, 250, 500, 750, 1000] });
    expect(scaleTo(1).top).toBe(1);
  });
});
