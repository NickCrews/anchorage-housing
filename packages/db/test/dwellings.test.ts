/** The dwelling views over license page reads, listing observations and dwelling links, all seeded directly. */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { connectTest } from '../src/testDatabase.ts';
import type { Database } from '../src/database.ts';
import {
  airbnbListingObservations,
  airbnbScrapeRuns,
  dwellingLinks,
  muniLicensePageReads,
} from '../src/schema.ts';

const SCRAPE_DATE = '2026-12-01';

const temporary: string[] = [];
const open: Database[] = [];

afterEach(async () => {
  for (const db of open.splice(0)) db.close();
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function freshDb(): Promise<Database> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-dwellings-'));
  temporary.push(dir);
  const db = await connectTest(join(dir, 't.duckdb'));
  open.push(db);
  return db;
}

/** An active registration whose license page shows `address`. */
async function register(db: Database, cityviewLicenseId: number, number: string, address: string): Promise<void> {
  await db.appendRows(muniLicensePageReads, [
    {
      cityviewLicenseId,
      scrapeDate: SCRAPE_DATE,
      licenseId: `LC${cityviewLicenseId}`,
      businessName: null,
      licenseType: 'Short-Term Rentals',
      status: 'Active',
      description: null,
      locations: [{ label: 'Address', value: address, link: null }],
      issuances: [
        {
          type: 'STR Certificate',
          issued_date: '2026-05-04',
          expires_date: '2027-04-30',
          status: 'Active',
          number,
        },
      ],
      submittals: [],
    },
  ]);
}

/** Active listings, seen on the latest completed run. */
async function list(
  db: Database,
  listings: { listingId: bigint; registrationId: string | null; listingType: 'entire_home' | 'private_room'; bedrooms?: string }[],
): Promise<void> {
  await db.appendRows(
    airbnbListingObservations,
    listings.map((l) => ({
      ...l,
      scrapeDate: SCRAPE_DATE,
      name: `Listing ${l.listingId}`,
      locationLat: 61.2,
      locationLng: -149.9,
      pageFetchOk: true,
      locationIsExact: false,
    })),
  );
  await db.appendRows(airbnbScrapeRuns, [
    { scrapeDate: SCRAPE_DATE, runStartedAt: `${SCRAPE_DATE} 12:00:00`, listingsSeen: listings.length },
  ]);
}

describe('registration_addresses view', () => {
  it('reads both address styles as one street and unit', async () => {
    const db = await freshDb();
    await register(db, 1, 'STR20261374', '7730 MAYFAIR DR, Unit:APT 1, ANCHORAGE, AK 99502');
    await register(db, 2, 'STR20261375', '7730 Mayfair Drive #01, Anchorage AK 99502');
    await register(db, 3, 'STR20262059', '400 Turpin St, Unit 8, Bedroom B, Anchorage AK 99504');
    await register(db, 4, 'STR20262058', '400 TURPIN ST, Unit:APT 8, ANCHORAGE, AK 99504');
    await register(db, 5, 'STR20262111', '118 west 10th ave, 118 west 10th ave, Anchorage AK 99501');
    await register(db, 6, 'STR20262112', '215 ALASKA PL, ANCHORAGE, AK 99504');
    await register(db, 7, 'STR20262113', '3130 LARK ST 6, ANCHORAGE, AK 99507');

    expect(await db.rows('SELECT registration_id, street, unit, room FROM registration_addresses ORDER BY 1')).toEqual([
      { registration_id: 'STR20261374', street: '7730 MAYFAIR DR', unit: '1', room: null },
      { registration_id: 'STR20261375', street: '7730 MAYFAIR DR', unit: '1', room: null },
      { registration_id: 'STR20262058', street: '400 TURPIN ST', unit: '8', room: null },
      { registration_id: 'STR20262059', street: '400 TURPIN ST', unit: '8', room: 'B' },
      { registration_id: 'STR20262111', street: '118 W 10TH AVE', unit: null, room: null },
      { registration_id: 'STR20262112', street: '215 ALASKA PL', unit: null, room: null },
      { registration_id: 'STR20262113', street: '3130 LARK ST', unit: '6', room: null },
    ]);
  });
});

const A = 'dwlparcel00100100000_8';
const B = 'dwllisting20';

type Link = Pick<typeof dwellingLinks.$inferInsert, 'source' | 'sourceId' | 'dwellingId' | 'rule'> & Partial<typeof dwellingLinks.$inferInsert>;
const BLANK = { parcelId: null, street: null, unit: null, room: null, evidence: null, decidedOn: null, decidedBy: null, note: null };
const link = (db: Database, links: Link[]) => db.appendRows(dwellingLinks, links.map((l) => ({ ...BLANK, ...l })));

describe('a listing of several dwellings', () => {
  it('is among the listings of each, and leaves their bedrooms and listing counts alone', async () => {
    const db = await freshDb();
    await list(db, [
      { listingId: 11n, registrationId: null, listingType: 'entire_home', bedrooms: '2 bedrooms' },
      { listingId: 20n, registrationId: null, listingType: 'entire_home', bedrooms: '5 bedrooms' },
    ]);
    await link(db, [
      { source: 'listing', sourceId: '11', dwellingId: A, rule: 'shown' },
      { source: 'listing', sourceId: '20', dwellingId: A, rule: 'combo' },
      { source: 'listing', sourceId: '20', dwellingId: B, rule: 'combo' },
    ]);
    expect(await db.rows('SELECT dwelling_id, listing_id, dwellings_in_listing, rule FROM dwelling_listings ORDER BY listing_id, dwelling_id DESC')).toEqual([
      { dwelling_id: A, listing_id: '11', dwellings_in_listing: 1, rule: 'shown' },
      { dwelling_id: A, listing_id: '20', dwellings_in_listing: 2, rule: 'combo' },
      { dwelling_id: B, listing_id: '20', dwellings_in_listing: 2, rule: 'combo' },
    ]);
    expect(await db.rows('SELECT dwelling_id, listing_ids, entire_home_listings, bedrooms, str_status FROM dwellings ORDER BY 1 DESC')).toEqual([
      { dwelling_id: A, listing_ids: ['11', '20'], entire_home_listings: 1, bedrooms: 2, str_status: 'listed_whole' },
      { dwelling_id: B, listing_ids: ['20'], entire_home_listings: 0, bedrooms: null, str_status: 'listed_whole' },
    ]);
  });
});

describe('dwellings view', () => {
  it('rolls up the linked records and reads the STR status', async () => {
    const db = await freshDb();
    await register(db, 1, 'STR20262058', '400 TURPIN ST, Unit:APT 8, ANCHORAGE, AK 99504');
    await register(db, 2, 'STR20262059', '400 Turpin St, Unit 8, Bedroom B, Anchorage AK 99504');
    await list(db, [
      { listingId: 11n, registrationId: 'STR20262058', listingType: 'entire_home' },
      { listingId: 12n, registrationId: 'STR20262059', listingType: 'private_room' },
    ]);
    const at = { dwellingId: A, street: '400 TURPIN ST', unit: '8' };
    await link(db, [
      { ...at, source: 'registration', sourceId: 'STR20262058', rule: 'address' },
      { ...at, source: 'registration', sourceId: 'STR20262059', rule: 'reviewed', room: 'B', decidedOn: SCRAPE_DATE, decidedBy: 'nick', note: 'a room' },
      { ...at, source: 'listing', sourceId: '11', rule: 'shown' },
      { ...at, source: 'listing', sourceId: '12', rule: 'shown', room: 'B' },
    ]);
    expect(
      await db.rows(
        `SELECT dwelling_id, address, str_status, registration_ids, room_registrations,
                listing_ids, entire_home_listings, room_listings, note, counted_only
         FROM dwellings`,
      ),
    ).toEqual([
      {
        dwelling_id: A,
        address: '400 TURPIN ST #8',
        str_status: 'listed_whole',
        registration_ids: ['STR20262058', 'STR20262059'],
        room_registrations: 1,
        listing_ids: ['11', '12'],
        entire_home_listings: 1,
        room_listings: 1,
        note: 'a room',
        counted_only: false,
      },
    ]);
    expect(await db.rows('SELECT dwelling_id, registration_id, room, rule FROM dwelling_registrations ORDER BY 2')).toEqual([
      { dwelling_id: A, registration_id: 'STR20262058', room: null, rule: 'address' },
      { dwelling_id: A, registration_id: 'STR20262059', room: 'B', rule: 'reviewed' },
    ]);
  });
});
