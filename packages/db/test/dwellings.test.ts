/**
 * The `registration_addresses`, `dwelling_members` and `dwellings` views over
 * license page reads and listing observations, seeded directly.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { connect } from '../src/connect.ts';
import type { Database } from '../src/database.ts';
import { airbnbListingObservations, airbnbScrapeRuns, muniLicensePageReads } from '../src/schema.ts';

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
  const db = await connect(join(dir, 't.duckdb'));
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
  listings: { listingId: bigint; registrationId: string | null; listingType: 'entire_home' | 'private_room' }[],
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

describe('dwellings view', () => {
  it('groups registrations by address and listings by the registration they print', async () => {
    const db = await freshDb();
    await register(db, 1, 'STR20262058', '400 TURPIN ST, Unit:APT 8, ANCHORAGE, AK 99504');
    await register(db, 2, 'STR20262059', '400 Turpin St, Unit 8, Bedroom B, Anchorage AK 99504');
    await register(db, 3, 'STR20262179', '4011 TURNAGAIN BLVD E, Unit:3A, ANCHORAGE, AK 99517');
    await register(db, 4, 'STR20262180', '4011 TURNAGAIN BLVD E, Unit:4A, ANCHORAGE, AK 99517');
    await list(db, [
      { listingId: 11n, registrationId: 'STR20262059', listingType: 'private_room' },
      // Listed twice, by a property manager and by the owner.
      { listingId: 21n, registrationId: 'STR20262179', listingType: 'entire_home' },
      { listingId: 22n, registrationId: 'STR20262179', listingType: 'entire_home' },
      { listingId: 31n, registrationId: null, listingType: 'entire_home' },
    ]);

    expect(
      await db.rows(
        'SELECT dwelling_key, registration_id, listing_id, room, rule FROM dwelling_members ORDER BY 1, 2, 3',
      ),
    ).toEqual([
      { dwelling_key: '400 TURPIN ST #8', registration_id: 'STR20262058', listing_id: null, room: null, rule: 'address' },
      { dwelling_key: '400 TURPIN ST #8', registration_id: 'STR20262059', listing_id: null, room: 'B', rule: 'address' },
      { dwelling_key: '400 TURPIN ST #8', registration_id: null, listing_id: '11', room: null, rule: 'printed_id' },
      { dwelling_key: '4011 TURNAGAIN BLVD E #3A', registration_id: 'STR20262179', listing_id: null, room: null, rule: 'address' },
      { dwelling_key: '4011 TURNAGAIN BLVD E #3A', registration_id: null, listing_id: '21', room: null, rule: 'printed_id' },
      { dwelling_key: '4011 TURNAGAIN BLVD E #3A', registration_id: null, listing_id: '22', room: null, rule: 'printed_id' },
      { dwelling_key: '4011 TURNAGAIN BLVD E #4A', registration_id: 'STR20262180', listing_id: null, room: null, rule: 'address' },
      { dwelling_key: 'airbnb:31', registration_id: null, listing_id: '31', room: null, rule: 'unlinked' },
    ]);

    expect(
      await db.rows(
        'SELECT dwelling_key, street, unit, registration_ids, room_registrations, listing_ids, ' +
          'entire_home_listings, room_listings FROM dwellings ORDER BY 1',
      ),
    ).toEqual([
      {
        dwelling_key: '400 TURPIN ST #8',
        street: '400 TURPIN ST',
        unit: '8',
        registration_ids: ['STR20262058', 'STR20262059'],
        room_registrations: 1,
        listing_ids: ['11'],
        entire_home_listings: 0,
        room_listings: 1,
      },
      {
        dwelling_key: '4011 TURNAGAIN BLVD E #3A',
        street: '4011 TURNAGAIN BLVD E',
        unit: '3A',
        registration_ids: ['STR20262179'],
        room_registrations: 0,
        listing_ids: ['21', '22'],
        entire_home_listings: 2,
        room_listings: 0,
      },
      {
        dwelling_key: '4011 TURNAGAIN BLVD E #4A',
        street: '4011 TURNAGAIN BLVD E',
        unit: '4A',
        registration_ids: ['STR20262180'],
        room_registrations: 0,
        listing_ids: [],
        entire_home_listings: 0,
        room_listings: 0,
      },
      {
        dwelling_key: 'airbnb:31',
        street: null,
        unit: null,
        registration_ids: [],
        room_registrations: 0,
        listing_ids: ['31'],
        entire_home_listings: 1,
        room_listings: 0,
      },
    ]);
  });
});
