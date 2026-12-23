/** Combo listings: a listing whose calendar follows smaller ones of the same host. */

import { describe, expect, it } from 'vitest';

import type { Database } from '@anchorage-housing/db/database';
import { airbnbCalendarStatus, airbnbListingObservations, airbnbScrapeRuns, curatedDwellingDecisions } from '@anchorage-housing/db/schema';

import { assignDwellings } from '../src/assign.ts';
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
    `SELECT m.relation, m.rule, d.address FROM dwelling_members m JOIN dwellings d USING (dwelling_id)
     WHERE m.source = 'listing' AND m.source_id = '${listing}' ORDER BY d.address`,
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
  it('covers their dwellings when they are in several', async () => {
    const db = await duplex();
    await sameCalendar(db, [
      { id: 10n, bedrooms: 5, registrationId: 'STR1' },
      { id: 11n, bedrooms: 3, registrationId: 'STR1' },
      { id: 12n, bedrooms: 2, registrationId: 'STR2' },
    ]);
    await assignDwellings(db, TODAY);
    expect(await placed(db, '10')).toEqual([
      { relation: 'covers', rule: 'combo@2', address: '1 A ST #A' },
      { relation: 'covers', rule: 'combo@2', address: '1 A ST #B' },
    ]);
  });

  it('is a listing of the one dwelling they are all in', async () => {
    const db = await freshDb();
    await parcel(db, '1', '1 A ST', 1);
    await register(db, 1, 'STR1', '1 A ST, ANCHORAGE, AK 99501', '1');
    await sameCalendar(db, [
      { id: 10n, bedrooms: 3, registrationId: 'STR1' },
      { id: 11n, bedrooms: 1, registrationId: 'STR1' },
    ]);
    await assignDwellings(db, TODAY);
    expect(await placed(db, '10')).toEqual([{ relation: 'is', rule: 'printed_id@1', address: '1 A ST' }]);
  });

  it('is in the dwelling of its own registration when it follows only a neighbor', async () => {
    const db = await duplex();
    await sameCalendar(db, [
      { id: 10n, bedrooms: 3, registrationId: 'STR1' },
      { id: 11n, bedrooms: 2, registrationId: 'STR2' },
    ]);
    await assignDwellings(db, TODAY);
    expect(await placed(db, '10')).toEqual([{ relation: 'is', rule: 'printed_id@1', address: '1 A ST #A' }]);
  });

  it('joins their dwelling when it shows no registration', async () => {
    const db = await freshDb();
    await sameCalendar(db, [
      { id: 10n, bedrooms: 4, registrationId: null },
      { id: 11n, bedrooms: 2, registrationId: null },
    ]);
    await assignDwellings(db, TODAY);
    expect(await placed(db, '10')).toEqual([{ relation: 'is', rule: 'combo@2', address: null }]);
    expect(await db.rows('SELECT listing_ids FROM dwellings')).toEqual([{ listing_ids: ['10', '11'] }]);
    expect(await assignDwellings(db, '2026-12-02')).toEqual({ minted: 0, assigned: 0, ended: 0 });
  });

  it('covers the dwellings decisions put them in', async () => {
    const db = await duplex();
    await sameCalendar(db, [
      { id: 10n, bedrooms: 5, registrationId: 'STR1' },
      { id: 11n, bedrooms: 3, registrationId: 'STR1' },
      { id: 12n, bedrooms: 2, registrationId: 'STR1' },
    ]);
    await assignDwellings(db, TODAY);
    const [b] = await db.rows<{ dwelling_id: string }>("SELECT dwelling_id FROM dwellings WHERE unit = 'B'");
    await db.appendRows(curatedDwellingDecisions, [
      { seq: 1, decidedOn: TODAY, decidedBy: 'nick', source: 'listing', sourceId: '12', verdict: 'is', dwellingId: b!.dwelling_id, room: null, note: null },
    ]);
    await assignDwellings(db, '2026-12-02');
    expect((await placed(db, '10')).map((p) => [p.relation, p.address])).toEqual([
      ['covers', '1 A ST #A'],
      ['covers', '1 A ST #B'],
    ]);
  });
});
