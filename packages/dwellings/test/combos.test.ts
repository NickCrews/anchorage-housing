/** Combo listings: a listing whose calendar follows smaller ones of the same host. */

import { describe, expect, it } from 'vitest';

import type { Database } from '@anchorage-housing/db/database';
import { airbnbCalendarStatus, airbnbListingObservations, airbnbScrapeRuns, curatedListingDwellings, curatedListingRegistrations } from '@anchorage-housing/db/schema';

import { resolveDwellings } from '../src/resolve.ts';
import { freshDb, parcel, register } from './seed.ts';

const TODAY = '2026-12-01';
const night = (n: number) => new Date(Date.UTC(2026, 11, n)).toISOString().slice(0, 10);

/** Listings of one host at one spot, all booked on the same two stays. */
async function sameCalendar(db: Database, listings: { id: bigint; bedrooms: number; registrationId: string | null }[]): Promise<void> {
  await db.appendRows(
    airbnbListingObservations,
    listings.map((l) => ({
      listingId: l.id,
      scrapeDate: TODAY,
      name: `Listing ${l.id}`,
      hostId: 7n,
      listingType: 'entire_home' as const,
      bedrooms: `${l.bedrooms} bedrooms`,
      registrationId: l.registrationId,
      locationLat: 61.2,
      locationLng: -149.9,
      pageFetchOk: true,
    })),
  );
  await db.appendRows(airbnbScrapeRuns, [{ scrapeDate: TODAY, runStartedAt: `${TODAY} 12:00:00`, listingsSeen: listings.length }]);
  const booked = [5, 6, 12, 13];
  await db.appendRows(
    airbnbCalendarStatus,
    listings.flatMap((l) =>
      Array.from({ length: 20 }, (_, i) => i + 1).map((n) => ({
        listingId: l.id,
        nightDate: night(n),
        available: !booked.includes(n),
        minNights: 1,
        statusHash: String(n),
        validFrom: TODAY,
        validTo: null,
        isCurrent: true,
      })),
    ),
  );
}

const placed = (db: Database, listing: string) =>
  db.rows(
    `SELECT l.rule, d.address FROM dwelling_listings l JOIN dwellings d USING (dwelling_id)
     WHERE l.listing_id = '${listing}' ORDER BY d.address`,
  );

/** A duplex whose units A and B are registered as STR1 and STR2. */
async function duplex(): Promise<Database> {
  const db = await freshDb();
  await parcel(db, '1', '1 A ST', 2);
  await register(db, 1, 'STR1', '1 A ST, Unit:APT A, ANCHORAGE, AK 99501', '1');
  await register(db, 2, 'STR2', '1 A ST, Unit:APT B, ANCHORAGE, AK 99501', '1');
  return db;
}

describe('a listing that follows smaller ones', () => {
  it('is in each of their dwellings when they are in several', async () => {
    const db = await duplex();
    await sameCalendar(db, [
      { id: 10n, bedrooms: 5, registrationId: 'STR1' },
      { id: 11n, bedrooms: 3, registrationId: 'STR1' },
      { id: 12n, bedrooms: 2, registrationId: 'STR2' },
    ]);
    await resolveDwellings(db);
    expect(await placed(db, '10')).toEqual([
      { rule: 'combo', address: '1 A ST #A' },
      { rule: 'combo', address: '1 A ST #B' },
    ]);
  });

  it('is only in the dwelling of the registration a reviewer matched it to', async () => {
    const db = await duplex();
    await sameCalendar(db, [
      { id: 10n, bedrooms: 5, registrationId: null },
      { id: 11n, bedrooms: 3, registrationId: 'STR1' },
      { id: 12n, bedrooms: 2, registrationId: 'STR2' },
    ]);
    await db.appendRows(curatedListingRegistrations, [{ listingId: 10n, registrationId: 'STR1', verdict: 'is', decidedOn: TODAY, decidedBy: 'nick', note: 'why' }]);
    await resolveDwellings(db);
    expect(await placed(db, '10')).toEqual([{ rule: 'matched', address: '1 A ST #A' }]);
  });

  it('is a listing of the one dwelling they are all in', async () => {
    const db = await freshDb();
    await parcel(db, '1', '1 A ST', 1);
    await register(db, 1, 'STR1', '1 A ST, ANCHORAGE, AK 99501', '1');
    await sameCalendar(db, [
      { id: 10n, bedrooms: 3, registrationId: 'STR1' },
      { id: 11n, bedrooms: 1, registrationId: 'STR1' },
    ]);
    await resolveDwellings(db);
    expect(await placed(db, '10')).toEqual([{ rule: 'shown', address: '1 A ST' }]);
  });

  it('is in the dwelling of its own registration when it follows only a neighbor', async () => {
    const db = await duplex();
    await sameCalendar(db, [
      { id: 10n, bedrooms: 3, registrationId: 'STR1' },
      { id: 11n, bedrooms: 2, registrationId: 'STR2' },
    ]);
    await resolveDwellings(db);
    expect(await placed(db, '10')).toEqual([{ rule: 'shown', address: '1 A ST #A' }]);
  });

  it('joins their dwelling when it shows no registration', async () => {
    const db = await freshDb();
    await sameCalendar(db, [
      { id: 10n, bedrooms: 4, registrationId: null },
      { id: 11n, bedrooms: 2, registrationId: null },
    ]);
    await resolveDwellings(db);
    expect(await placed(db, '10')).toEqual([{ rule: 'combo', address: null }]);
    expect(await db.rows('SELECT listing_ids FROM dwellings')).toEqual([{ listing_ids: ['10', '11'] }]);
  });

  it('follows its parts where a reviewer puts them', async () => {
    const db = await duplex();
    await sameCalendar(db, [
      { id: 10n, bedrooms: 5, registrationId: 'STR1' },
      { id: 11n, bedrooms: 3, registrationId: 'STR1' },
      { id: 12n, bedrooms: 2, registrationId: 'STR1' },
    ]);
    await db.appendRows(curatedListingDwellings, [{ listingId: 12n, parcelId: '1', unit: 'B', decidedOn: TODAY, decidedBy: 'nick', note: null }]);
    await resolveDwellings(db);
    expect(await placed(db, '10')).toEqual([
      { rule: 'combo', address: '1 A ST #A' },
      { rule: 'combo', address: '1 A ST #B' },
    ]);
  });
});
