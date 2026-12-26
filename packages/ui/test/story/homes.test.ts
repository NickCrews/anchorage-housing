/** The chapters on how many listings there are, how full they are, what they ask, who stays and who lives there. */
import { beforeAll, describe, expect, it } from 'vitest';

import { councilsSql, localsSummarySql, noResidentByCouncilSql } from '../../src/queries/story/locals';
import { coverage, MONTHS_SQL, RUN_DATES_SQL } from '../../src/queries/story/months';
import { rateByAreaSql, rateByBedroomsSql, rateGroupsSql, rateSummarySql } from '../../src/queries/story/nightlyRates';
import { frehmCountsSql, FREHM_SUMMARY_SQL, nightsSql, NO_GUESTS_LATELY_SQL, occupancyByMonthSql, occupancySummarySql } from '../../src/queries/story/occupancy';
import { listingsByAreaSql, registrationCountsSql, SUPPLY_SUMMARY_SQL } from '../../src/queries/story/supply';
import { guestsByNightSql, visitorSummarySql } from '../../src/queries/story/tourism';
import { day, type Site } from '../site';
import { ALL, AUGUST, OCTOBER, only, openMonths, SEPTEMBER } from './month';

let site: Site;
beforeAll(async () => {
  site = await openMonths();
  const quote = (listing_id: number, quoted_nightly: number, month = OCTOBER) => ({ listing_id, month, quotes: 1, quoted_nightly });
  await site.add('est_quotes', [quote(1, 100), quote(2, 200), quote(3, 400), quote(4, 50), quote(2, 300, SEPTEMBER)]);
  const night = (listing_id: number, night_date: string, state: string, booked_low: number, booked: number, offered: number) => ({
    listing_id, night_date, month: OCTOBER, is_past: true, state, booked_low, booked, booked_high: Math.max(booked, 0.5), offered, offered_high: 1,
  });
  await site.add('est_nights', [
    night(1, '2026-10-30', 'booked_observed', 1, 1, 1),
    night(2, '2026-10-30', 'booked_inferred', 0, 1, 1),
    night(3, '2026-10-30', 'blocked', 0, 0, 0),
    night(1, '2026-10-31', 'available', 0, 0, 1),
    night(2, '2026-10-31', 'booked_observed', 1, 1, 1),
    night(3, '2026-10-31', 'unsold', 0, 0, 1),
  ]);
  const use = (listing_id: number, status: string) => ({ listing_id, status, nights_booked_ahead: 0 });
  await site.add('est_listing_use', [use(1, 'Has guests'), use(2, 'Closed by host'), use(3, 'Open, no bookings'), use(4, 'Open, no bookings'), use(11, 'Closed by host')]);
});

describe('the months', () => {
  it('quotes the latest one that is over', async () => {
    expect(await site.one(RUN_DATES_SQL)).toEqual({ firstRunDate: day('2026-07-15'), latestRunDate: day('2026-11-10'), focusMonth: day(OCTOBER) });
    expect((await site.read(MONTHS_SQL)).map((m) => m.monthSql)).toEqual([AUGUST, SEPTEMBER, OCTOBER]);
  });

  it('has a month complete when runs came before and after it', () => {
    const runs = { firstRunDate: day('2026-07-15'), latestRunDate: day('2026-11-01') };
    expect(coverage(day('2026-07-01'), runs)).toEqual({ started: true, complete: false });
    expect(coverage(day('2026-10-01'), runs)).toEqual({ started: true, complete: true });
    expect(coverage(day('2026-10-01'), { ...runs, latestRunDate: day('2026-10-31') })).toEqual({ started: true, complete: false });
    expect(coverage(day('2026-12-01'), runs)).toEqual({ started: false, complete: false });
  });
});

describe('the supply', () => {
  it('counts active listings by what they show', async () => {
    // One matched to a registration shows none itself, so it is in both counts.
    expect(await site.one(SUPPLY_SUMMARY_SQL)).toEqual({ active: 6, entire: 4, registered: 1, noId: 2, exempt: 1, lodging: 1, matched: 1, registrations: 0, regsNotOnAirbnb: 0 });
  });

  it('puts each listing in one registration status', async () => {
    const counts = await site.read(registrationCountsSql(ALL));
    expect(Object.fromEntries(counts.map((c) => [c.status, c.n]))).toEqual({
      Registered: 1, 'Registered, not shown': 1, Lapsed: 1, 'Claims exempt': 1, 'Hotel or hostel': 1, 'None shown': 1,
    });
  });

  it('counts listings by area and type', async () => {
    expect((await site.read(listingsByAreaSql(ALL)))[0]).toEqual({ area: 'Anchorage Bowl', entire: 2, room: 2, other: 0 });
  });
});

describe('how full they are', () => {
  it('summarizes the month', async () => {
    // Occupancy: 0.02, 0.25, 0.5, 0.75, 0.75, 0.8.
    const s = await site.one(occupancySummarySql(OCTOBER));
    expect(s).toMatchObject({ listings: 6, p20: 0.25, p50: 0.625, p80: 0.75, p50Low: 0.3125, mostlyBlocked: 1 });
    expect(s.blockedShare).toBeCloseTo(64 / 180);
  });

  it('follows the model and the filters by month', async () => {
    expect(await site.read(occupancyByMonthSql('low', only(`listing_id = '3'`)))).toMatchObject([{ month: day(OCTOBER), p50: 0.375, isPast: true }]);
  });

  it('counts FREHM among active entire homes, under each model', async () => {
    expect(await site.one(FREHM_SUMMARY_SQL)).toEqual({ entireHomes: 4, nights: 90, low: 1, middle: 2, high: 3 });
    expect(Object.fromEntries((await site.read(frehmCountsSql(ALL))).map((r) => [r.value, r.n]))).toEqual({ Yes: 2, No: 3, Unknown: 1 });
  });

  it('counts active listings without guests by why', async () => {
    expect(await site.one(NO_GUESTS_LATELY_SQL)).toEqual({ closed: 1, open: 2 });
  });

  it('puts every listing-night in one group', async () => {
    expect(await site.read(nightsSql(ALL))).toEqual([
      { night: day('2026-10-30'), booked: 1, inferred: 1, blocked: 1, unsold: 0, available: 0 },
      { night: day('2026-10-31'), booked: 1, inferred: 0, blocked: 0, unsold: 1, available: 1 },
    ]);
  });
});

describe('what they ask', () => {
  it('counts each listing once', async () => {
    expect(await site.one(rateSummarySql(OCTOBER))).toMatchObject({ p50: 150, mean: 187.5 });
  });

  it('compares entire homes by bedrooms, and all listings by area', async () => {
    expect(await site.one(rateByBedroomsSql(OCTOBER))).toEqual({ studio: 100, two: 200, four: 400 });
    expect(await site.one(rateByAreaSql(OCTOBER))).toEqual({ girdwood: 100, bowl: 125, eagle: 400 });
  });

  it('groups by bedrooms, smallest first, within the month, or by month', async () => {
    expect((await site.read(rateGroupsSql('bedrooms', OCTOBER, ALL))).map((g) => [g.key, g.p50])).toEqual([['Studio', 100], ['1', 50], ['2', 200], ['5+', 400]]);
    expect((await site.read(rateGroupsSql('month', OCTOBER, only(`listing_id = '2'`)))).map((g) => [g.key, g.p50])).toEqual([[SEPTEMBER, 300], [OCTOBER, 200]]);
  });
});

describe('who stays', () => {
  it('counts the guests booked homes sleep', async () => {
    // Homes for 2 and 4 on one night, and the one for 4 on the next.
    expect(await site.one(visitorSummarySql(OCTOBER))).toEqual({ listingNights: 3, guestCapacityNights: 10, peakNight: day('2026-10-30'), peakListings: 2 });
    expect(await site.read(guestsByNightSql('low', ALL))).toEqual([
      { night: day('2026-10-30'), listings: 1, capacity: 2 },
      { night: day('2026-10-31'), listings: 1, capacity: 4 },
    ]);
  });
});

describe('who lives there', () => {
  it('counts entire homes with no sign of a resident owner, open or booked half the month', async () => {
    expect(await site.one(localsSummarySql(OCTOBER))).toEqual({ entire: 4, matched: 3, exempt: 1, noResident: 2, topCouncil: 'Downtown', topCouncilListings: 2 });
    const byCouncil = await site.read(noResidentByCouncilSql(OCTOBER, ALL));
    expect(byCouncil.toSorted((a, b) => a.share - b.share)).toEqual([
      { council: 'Downtown', listings: 1, share: 0.5 },
      { council: 'Eagle River', listings: 1, share: 1 },
    ]);
  });

  it('counts each council by whether the owner lives there', async () => {
    expect((await site.read(councilsSql(ALL)))[0]).toEqual({ council: 'Downtown', exempt: 0, notExempt: 1, noParcel: 1 });
  });
});
