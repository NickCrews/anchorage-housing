/**
 * The dwelling views over license page reads, listing observations, rule
 * assignments and curated decisions, all seeded directly.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { connect } from '../src/connect.ts';
import type { Database } from '../src/database.ts';
import {
  airbnbListingObservations,
  airbnbScrapeRuns,
  curatedDwellingCorrections,
  curatedDwellingDecisions,
  curatedDwellingMerges,
  dwellingAssignments,
  dwellingIds,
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

const A = 'dwlAAAAAAAAAAAAAAAAAAAAAA';
const B = 'dwlBBBBBBBBBBBBBBBBBBBBBB';
const C = 'dwlCCCCCCCCCCCCCCCCCCCCCC';

/** Dwellings A, B and C minted by address@1 on SCRAPE_DATE. */
async function mint(db: Database): Promise<void> {
  await db.appendRows(
    dwellingIds,
    [
      [A, '400 TURPIN ST', '8'],
      [B, '7730 MAYFAIR DR', '1'],
      [C, null, null],
    ].map(([dwellingId, street, unit]) => ({ dwellingId: dwellingId!, mintedOn: SCRAPE_DATE, mintedBy: 'address@1', street, unit, parcelId: null })),
  );
}

type Row = { source: string; sourceId: string; dwellingId: string; rule: string; room?: string; endedOn?: string };

async function assign(db: Database, rows: Row[]): Promise<void> {
  await db.appendRows(
    dwellingAssignments,
    rows.map((r) => ({
      assignedOn: SCRAPE_DATE,
      source: r.source,
      sourceId: r.sourceId,
      dwellingId: r.dwellingId,
      room: r.room ?? null,
      rule: r.rule,
      evidence: null,
      endedOn: r.endedOn ?? null,
    })),
  );
}

async function members(db: Database): Promise<unknown[]> {
  return db.rows('SELECT source, source_id, dwelling_id, record_dwellings, rule FROM dwelling_members ORDER BY ALL');
}

describe('dwelling_members view', () => {
  it('keeps open rule rows and prefers another rule over unlinked@1', async () => {
    const db = await freshDb();
    await mint(db);
    await assign(db, [
      { source: 'registration', sourceId: 'STR1', dwellingId: A, rule: 'address@1' },
      { source: 'listing', sourceId: '11', dwellingId: A, rule: 'printed_id@1' },
      { source: 'listing', sourceId: '11', dwellingId: C, rule: 'unlinked@1' },
      { source: 'listing', sourceId: '12', dwellingId: B, rule: 'printed_id@1', endedOn: '2026-12-02' },
    ]);
    expect(await members(db)).toEqual([
      { source: 'listing', source_id: '11', dwelling_id: A, record_dwellings: 1, rule: 'printed_id@1' },
      { source: 'registration', source_id: 'STR1', dwelling_id: A, record_dwellings: 1, rule: 'address@1' },
    ]);
  });

  it('lets the latest decision outrank the rules', async () => {
    const db = await freshDb();
    await mint(db);
    await assign(db, [
      { source: 'listing', sourceId: '11', dwellingId: A, rule: 'printed_id@1' },
      { source: 'listing', sourceId: '12', dwellingId: A, rule: 'printed_id@1' },
    ]);
    const decide = (seq: number, sourceId: string, verdict: string, dwellingId: string) => ({
      seq,
      decidedOn: '2026-12-03',
      decidedBy: 'nick',
      source: 'listing',
      sourceId,
      verdict,
      dwellingId,
      room: null,
      note: null,
    });
    await db.appendRows(curatedDwellingDecisions, [
      decide(1, '11', 'is', B),
      decide(2, '12', 'is_not', A),
      decide(3, '12', 'is', C),
      decide(4, '12', 'is_not', C),
    ]);
    expect(await members(db)).toEqual([{ source: 'listing', source_id: '11', dwelling_id: B, record_dwellings: 1, rule: 'decision' }]);
  });

  it('puts a listing where its components are, over a dwelling of its own, and follows merges', async () => {
    const db = await freshDb();
    await mint(db);
    await assign(db, [
      { source: 'listing', sourceId: '11', dwellingId: A, rule: 'printed_id@1' },
      { source: 'listing', sourceId: '12', dwellingId: B, rule: 'unlinked@1' },
      { source: 'listing', sourceId: '20', dwellingId: C, rule: 'unlinked@1' },
      { source: 'listing', sourceId: '20', dwellingId: A, rule: 'combo@1' },
      { source: 'listing', sourceId: '20', dwellingId: B, rule: 'combo@1' },
    ]);
    await db.appendRows(curatedDwellingMerges, [
      { seq: 1, decidedOn: '2026-12-03', decidedBy: 'nick', dwellingId: B, mergedInto: A, note: null },
    ]);
    expect(await members(db)).toEqual([
      { source: 'listing', source_id: '11', dwelling_id: A, record_dwellings: 1, rule: 'printed_id@1' },
      { source: 'listing', source_id: '12', dwelling_id: A, record_dwellings: 1, rule: 'unlinked@1' },
      { source: 'listing', source_id: '20', dwelling_id: A, record_dwellings: 1, rule: 'combo@1' },
    ]);
    expect(await db.rows('SELECT dwelling_id, redirect_to, reason FROM dwelling_redirects ORDER BY 1')).toEqual([
      { dwelling_id: B, redirect_to: A, reason: 'merged' },
      { dwelling_id: C, redirect_to: null, reason: 'emptied' },
    ]);
  });
});

describe('a listing of several dwellings', () => {
  it('is in each, and only those its decisions say', async () => {
    const db = await freshDb();
    await mint(db);
    await assign(db, [
      { source: 'listing', sourceId: '20', dwellingId: A, rule: 'printed_id@1' },
      { source: 'listing', sourceId: '20', dwellingId: B, rule: 'combo@2' },
      { source: 'listing', sourceId: '20', dwellingId: C, rule: 'combo@2' },
      { source: 'listing', sourceId: '21', dwellingId: B, rule: 'combo@2' },
      { source: 'listing', sourceId: '21', dwellingId: C, rule: 'combo@2' },
    ]);
    const decision = { decidedOn: '2026-12-03', decidedBy: 'nick', source: 'listing', sourceId: '21', verdict: 'is', room: null, note: null };
    await db.appendRows(curatedDwellingDecisions, [
      { ...decision, seq: 1, dwellingId: A },
      { ...decision, seq: 2, dwellingId: B },
    ]);
    expect(await members(db)).toEqual([
      { source: 'listing', source_id: '20', dwelling_id: B, record_dwellings: 2, rule: 'combo@2' },
      { source: 'listing', source_id: '20', dwelling_id: C, record_dwellings: 2, rule: 'combo@2' },
      { source: 'listing', source_id: '21', dwelling_id: A, record_dwellings: 2, rule: 'decision' },
      { source: 'listing', source_id: '21', dwelling_id: B, record_dwellings: 2, rule: 'decision' },
    ]);
  });

  it('is among the listings of each, and leaves their bedrooms and listing counts alone', async () => {
    const db = await freshDb();
    await mint(db);
    await list(db, [
      { listingId: 11n, registrationId: null, listingType: 'entire_home', bedrooms: '2 bedrooms' },
      { listingId: 20n, registrationId: null, listingType: 'entire_home', bedrooms: '5 bedrooms' },
    ]);
    await assign(db, [
      { source: 'listing', sourceId: '11', dwellingId: A, rule: 'printed_id@1' },
      { source: 'listing', sourceId: '20', dwellingId: A, rule: 'combo@2' },
      { source: 'listing', sourceId: '20', dwellingId: B, rule: 'combo@2' },
    ]);
    expect(await db.rows('SELECT dwelling_id, listing_id, dwellings_in_listing, rule FROM dwelling_listings ORDER BY 1, 2')).toEqual([
      { dwelling_id: A, listing_id: '11', dwellings_in_listing: 1, rule: 'printed_id@1' },
      { dwelling_id: A, listing_id: '20', dwellings_in_listing: 2, rule: 'combo@2' },
      { dwelling_id: B, listing_id: '20', dwellings_in_listing: 2, rule: 'combo@2' },
    ]);
    expect(await db.rows('SELECT dwelling_id, listing_ids, entire_home_listings, bedrooms, str_status FROM dwellings ORDER BY 1')).toEqual([
      { dwelling_id: A, listing_ids: ['11', '20'], entire_home_listings: 1, bedrooms: 2, str_status: 'listed_whole' },
      { dwelling_id: B, listing_ids: ['20'], entire_home_listings: 0, bedrooms: null, str_status: 'listed_whole' },
    ]);
  });
});

describe('dwellings view', () => {
  it('rolls up members, applies corrections and reads the STR status', async () => {
    const db = await freshDb();
    await mint(db);
    await register(db, 1, 'STR20262058', '400 TURPIN ST, Unit:APT 8, ANCHORAGE, AK 99504');
    await register(db, 2, 'STR20262059', '400 Turpin St, Unit 8, Bedroom B, Anchorage AK 99504');
    await list(db, [
      { listingId: 11n, registrationId: 'STR20262058', listingType: 'entire_home' },
      { listingId: 12n, registrationId: 'STR20262059', listingType: 'private_room' },
    ]);
    await assign(db, [
      { source: 'registration', sourceId: 'STR20262058', dwellingId: A, rule: 'address@1' },
      { source: 'registration', sourceId: 'STR20262059', dwellingId: A, rule: 'address@1', room: 'B' },
      { source: 'listing', sourceId: '11', dwellingId: A, rule: 'printed_id@1' },
      { source: 'listing', sourceId: '12', dwellingId: A, rule: 'printed_id@1', room: 'B' },
    ]);
    await db.appendRows(curatedDwellingCorrections, [
      { seq: 1, decidedOn: '2026-12-03', decidedBy: 'nick', dwellingId: A, field: 'bedrooms', value: '3', note: null },
    ]);
    expect(
      await db.rows(
        `SELECT dwelling_id, address, str_status, bedrooms, registration_ids, room_registrations,
                listing_ids, entire_home_listings, room_listings, corrected_fields
         FROM dwellings`,
      ),
    ).toEqual([
      {
        dwelling_id: A,
        address: '400 TURPIN ST #8',
        str_status: 'listed_whole',
        bedrooms: 3,
        registration_ids: ['STR20262058', 'STR20262059'],
        room_registrations: 1,
        listing_ids: ['11', '12'],
        entire_home_listings: 1,
        room_listings: 1,
        corrected_fields: ['bedrooms'],
      },
    ]);
    expect(await db.rows('SELECT dwelling_id, registration_id, room, rule FROM dwelling_registrations ORDER BY 2')).toEqual([
      { dwelling_id: A, registration_id: 'STR20262058', room: null, rule: 'address@1' },
      { dwelling_id: A, registration_id: 'STR20262059', room: 'B', rule: 'address@1' },
    ]);
  });
});
