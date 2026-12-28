/** The pages that explain the estimates, the price model's offers, and databases from before some of the tables. */
import { beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';
import { facebookOfferPrices, facebookOffers, facebookPostOccurrences } from '@anchorage-housing/db/schema';

import { DWELLING_USE_SQL, lastMonthOfSql, STATUSES_SQL, TIMELINE_RUNS_SQL, timelineNightsSql, timelineOpenSql, typicalSql } from '../src/queries/estimates';
import { prepareNames } from '../src/queries/names';
import { offersSql, presentSql } from '../src/queries/offers';
import { prepareRecords } from '../src/queries/records';
import { HOME_1, RUNS, seedCity } from './city';
import { day, openSite, type Site } from './site';

let site: Site;
beforeAll(async () => {
  site = await openSite(seedCity);
});

describe("one listing's numbers", () => {
  it('are for the last full month, and add up', async () => {
    const row = await site.one(lastMonthOfSql('10', 'middle'));
    expect(row).toMatchObject({ name: 'Listing 10', month: day('2026-11-01'), nights: 30, open: 27, price: 100, rate_from_month: true });
    expect(Number(row.occupancy)).toBeCloseTo(Number(row.booked) / Number(row.offered));
    expect(Number(row.revenue)).toBeCloseTo(Number(row.booked) * 100);
    // It is the only listing with a calendar.
    const typical = await site.one(typicalSql('middle'));
    expect(typical).toEqual({ month: row.month, occupancy: row.occupancy, revenue: row.revenue, total: row.revenue });
  });

  it('are none for a listing that is not there', async () => {
    expect(await site.read(lastMonthOfSql('99', 'middle'))).toEqual([]);
    expect(await site.read(lastMonthOfSql("x'", 'middle'))).toEqual([]);
  });

  it('come from a timeline of what each run saw', async () => {
    const nights = await site.read(timelineNightsSql('10'));
    expect(nights[0]!.night).toBe(day('2026-10-29'));
    expect(nights.at(-1)!.night).toBe(day('2026-12-17'));
    const booked = nights.filter((n) => n.state === 'booked_observed');
    expect(booked.map((n) => n.night)).toEqual([day('2026-11-10'), day('2026-11-11'), day('2026-11-12')]);
    expect(booked[0]).toMatchObject({ closed: day('2026-11-05'), first_read: day(RUNS[0]!), checkout: false });
    const open = (await site.read(timelineOpenSql('10'))).find((o) => o.night === day('2026-11-10'));
    expect(open).toEqual({ night: day('2026-11-10'), from: day(RUNS[0]!), until: day('2026-11-05') });
    expect((await site.read(TIMELINE_RUNS_SQL)).map((r) => r.run)).toEqual(RUNS.map(day));
  });
});

describe('all of them', () => {
  it('leave out listings too new to have a status', async () => {
    expect(await site.read(STATUSES_SQL)).toEqual([{ status: 'Has guests', n: 1, ahead: 0 }]);
  });

  it('spend every night on guests, unsold or closed', async () => {
    await prepareNames(site);
    await prepareRecords(site, DEFAULT_ASSUMPTIONS);
    const use = await site.one(DWELLING_USE_SQL);
    expect(use).toMatchObject({ n: 1, closed: 0 });
    expect(use.guests + use.unsold + use.closed).toBeCloseTo(1, 1);
    expect(await site.rows(`SELECT id FROM records_dwellings WHERE use_nights >= 28`)).toEqual([{ id: HOME_1 }]);
  });
});

describe('a database from before', () => {
  it('the offers says so', async () => {
    expect(await site.one(presentSql('est_listings'))).toEqual({ n: 1 });
    expect(await site.one(presentSql('no_such_table'))).toEqual({ n: 0 });
  });

  it('the parcel outlines has none to draw', async () => {
    const old = await openSite((db) => db.run('ALTER TABLE property_parcels DROP COLUMN geom_wkb'));
    expect(await old.rows('SELECT parcel_id, geom FROM parcel_shapes')).toEqual([]);
  });
});

describe('the offers', () => {
  it('are one row for each place to rent or buy, with what it asks', async () => {
    const offers = await openSite(async (db) => {
      await db.appendRows(facebookPostOccurrences, [
        { postOccurrenceId: 'a', fetchWindowId: 'w', surface: 'group', facebookId: '1', url: 'https://example.com/a', postedAt: '2026-11-03 09:00:00', fetchedAt: '2026-11-05 00:00:00', bundleId: 'b' },
        { postOccurrenceId: 'b', fetchWindowId: 'w', surface: 'group', facebookId: '2', url: 'https://example.com/b', fetchedAt: '2026-11-06 00:00:00', bundleId: 'b' },
      ]);
      await db.appendRows(facebookOffers, [
        { postOccurrenceId: 'a', offerIndex: 0, offerKind: 'for_rent', bedrooms: 2, address: '1 MAIN ST' },
        { postOccurrenceId: 'a', offerIndex: 1, offerKind: 'for_sale', placeHint: 'Midtown' },
        { postOccurrenceId: 'b', offerIndex: 0, offerKind: 'wanted_to_rent' },
        { postOccurrenceId: 'b', offerIndex: 1, offerKind: 'for_rent' },
      ]);
      const price = (offerIndex: number, priceIndex: number, amount: number, role: string, period: string | null) => ({ postOccurrenceId: 'a', offerIndex, priceIndex, amount, role, period });
      await db.appendRows(facebookOfferPrices, [price(0, 0, 1800, 'rent', 'month'), price(0, 1, 1800, 'deposit', null), price(0, 2, 90, 'rent', 'night'), price(1, 0, 300_000, 'sale', null)]);
    });
    expect(await offers.rows(`SELECT id, label, offer, bedrooms, rent, sale, posted_on FROM ${offersSql(['for_rent', 'for_sale'])} ORDER BY id`)).toEqual([
      { id: 'a-0', label: '1 MAIN ST', offer: 'For rent', bedrooms: 2, rent: 1800, sale: null, posted_on: day('2026-11-03') },
      { id: 'a-1', label: 'Midtown', offer: 'For sale', bedrooms: null, rent: null, sale: 300_000, posted_on: day('2026-11-03') },
      { id: 'b-1', label: 'No address given', offer: 'For rent', bedrooms: null, rent: null, sale: null, posted_on: day('2026-11-06') },
    ]);
  });
});
