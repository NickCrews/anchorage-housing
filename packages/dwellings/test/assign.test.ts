/**
 * The assign step over parcels, license page reads and listing observations
 * seeded directly.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import { airbnbListingObservations, airbnbScrapeRuns, muniLicensePageReads, propertyParcels } from '@anchorage-housing/db/schema';

import { assignDwellings } from '../src/assign.ts';
import { isDwellingId, newDwellingId } from '../src/ids.ts';

const temporary: string[] = [];
const open: Database[] = [];

afterEach(async () => {
  for (const db of open.splice(0)) db.close();
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function freshDb(): Promise<Database> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-assign-'));
  temporary.push(dir);
  const db = await connect(join(dir, 't.duckdb'));
  open.push(db);
  return db;
}

async function parcel(db: Database, parcelId: string, parcelAddress: string, totalLivingUnits: number): Promise<void> {
  await db.appendRows(propertyParcels, [
    {
      parcelId,
      parcelAddress,
      parcelType: 'RESIDENTIAL',
      totalLivingUnits,
      landUse: null,
      zoningDistrict: null,
      centroidLat: 61.2,
      centroidLon: -149.9,
      validFrom: '2026-12-01 00:00:00',
      scrapeDate: '2026-12-01',
      ownerName: 'SMITH JOHN',
      ownerAddress: '1 MAIN ST',
      ownerCity: 'ANCHORAGE',
      ownerState: 'AK',
      ownerZip: '99501',
      exemptionTypesAll: null,
      appraisedTotalValue: 400000,
      communityCouncil: 'Downtown',
    },
  ]);
}

async function register(db: Database, cityviewLicenseId: number, number: string, address: string, parcelId: string | null): Promise<void> {
  await db.appendRows(muniLicensePageReads, [
    {
      cityviewLicenseId,
      scrapeDate: '2026-12-01',
      licenseId: `LC${cityviewLicenseId}`,
      businessName: null,
      licenseType: 'Short-Term Rentals',
      status: 'Active',
      description: null,
      locations: [
        { label: 'Address', value: address, link: null },
        ...(parcelId ? [{ label: 'Property', value: parcelId, link: null }] : []),
      ],
      issuances: [{ type: 'STR Certificate', issued_date: '2026-05-04', expires_date: '2027-04-30', status: 'Active', number }],
      submittals: [],
    },
  ]);
}

/** Active listings on `scrapeDate`'s completed run. */
async function list(db: Database, scrapeDate: string, listings: { listingId: bigint; registrationId: string | null }[]): Promise<void> {
  await db.appendRows(
    airbnbListingObservations,
    listings.map((l) => ({
      ...l,
      scrapeDate,
      listingType: 'entire_home',
      name: `Listing ${l.listingId}`,
      locationLat: 61.2,
      locationLng: -149.9,
      pageFetchOk: true,
      locationIsExact: false,
    })),
  );
  await db.appendRows(airbnbScrapeRuns, [{ scrapeDate, runStartedAt: `${scrapeDate} 12:00:00`, listingsSeen: listings.length }]);
}

const placements = (db: Database) =>
  db.rows<{ source: string; source_id: string; rule: string; via: string | null; ended_on: string | null }>(
    `SELECT source, source_id, rule, json_extract_string(evidence, 'via') AS via, ended_on
     FROM dwelling_assignments ORDER BY source, source_id, assigned_on`,
  );

describe('newDwellingId', () => {
  it('is dwl and 22 base64url characters', () => {
    const ids = new Set(Array.from({ length: 1000 }, newDwellingId));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(isDwellingId(id)).toBe(true);
  });
});

describe('assignDwellings', () => {
  it('mints a dwelling per single-unit parcel and places registrations and listings', async () => {
    const db = await freshDb();
    await parcel(db, '00100100000', '100 A ST', 1);
    await parcel(db, '00200200000', '200 B ST', 4);
    await register(db, 1, 'STR1', '100 A Street, Anchorage AK 99501', '00100100000');
    await register(db, 2, 'STR2', '200 B ST, Unit:APT 1, ANCHORAGE, AK 99501', '00200200000');
    await register(db, 3, 'STR3', '200 B St #1, Bedroom 2, Anchorage AK 99501', '00200200000');
    await register(db, 4, 'STR4', '200 B ST, Unit:APT 2, ANCHORAGE, AK 99501', '00200200000');
    await list(db, '2026-12-01', [
      { listingId: 11n, registrationId: 'STR1' },
      { listingId: 12n, registrationId: 'STR3' },
      { listingId: 13n, registrationId: null },
    ]);

    expect(await assignDwellings(db, '2026-12-01')).toEqual({ minted: 4, assigned: 8, ended: 0 });
    expect(await assignDwellings(db, '2026-12-02')).toEqual({ minted: 0, assigned: 0, ended: 0 });

    expect(
      await db.rows(
        `SELECT address, parcel_id, str_status, registration_ids, room_registrations, listing_ids
         FROM dwellings ORDER BY address NULLS LAST`,
      ),
    ).toEqual([
      {
        address: '100 A ST',
        parcel_id: '00100100000',
        str_status: 'listed_whole',
        registration_ids: ['STR1'],
        room_registrations: 0,
        listing_ids: ['11'],
      },
      {
        address: '200 B ST #1',
        parcel_id: '00200200000',
        str_status: 'listed_whole',
        registration_ids: ['STR2', 'STR3'],
        room_registrations: 1,
        listing_ids: ['12'],
      },
      { address: '200 B ST #2', parcel_id: '00200200000', str_status: 'registered', registration_ids: ['STR4'], room_registrations: 0, listing_ids: [] },
      { address: null, parcel_id: null, str_status: 'listed_whole', registration_ids: [], room_registrations: 0, listing_ids: ['13'] },
    ]);
    expect(await db.rows('SELECT parcel_id, living_units, dwellings, dwellings_unidentified FROM parcel_dwellings ORDER BY 1')).toEqual([
      { parcel_id: '00100100000', living_units: 1, dwellings: 1, dwellings_unidentified: 0 },
      { parcel_id: '00200200000', living_units: 4, dwellings: 2, dwellings_unidentified: 2 },
    ]);
    expect((await placements(db)).filter((p) => p.source === 'registration').map((p) => p.via)).toEqual(['parcel', 'new', 'new', 'new']);
  });

  it('ends the unlinked dwelling when the listing prints a registration, and redirects it', async () => {
    const db = await freshDb();
    await parcel(db, '00100100000', '100 A ST', 1);
    await register(db, 1, 'STR1', '100 A ST, ANCHORAGE, AK 99501', '00100100000');
    await list(db, '2026-12-01', [{ listingId: 11n, registrationId: null }]);
    await assignDwellings(db, '2026-12-01');
    const [unlinked] = await db.rows<{ dwelling_id: string }>("SELECT dwelling_id FROM dwellings WHERE address IS NULL");

    await list(db, '2026-12-02', [{ listingId: 11n, registrationId: 'STR1' }]);
    expect(await assignDwellings(db, '2026-12-02')).toEqual({ minted: 0, assigned: 1, ended: 1 });

    expect((await placements(db)).filter((p) => p.source === 'listing')).toEqual([
      { source: 'listing', source_id: '11', rule: 'unlinked@1', via: null, ended_on: '2026-12-02' },
      { source: 'listing', source_id: '11', rule: 'printed_id@1', via: null, ended_on: null },
    ]);
    const [home] = await db.rows<{ dwelling_id: string }>("SELECT dwelling_id FROM dwellings WHERE address = '100 A ST'");
    expect(await db.rows('SELECT dwelling_id, redirect_to, reason FROM dwelling_redirects')).toEqual([
      { dwelling_id: unlinked!.dwelling_id, redirect_to: home!.dwelling_id, reason: 'emptied' },
    ]);
  });

  it('keeps a registration in its dwelling after its address changes, and reports it', async () => {
    const db = await freshDb();
    await parcel(db, '00100100000', '100 A ST', 1);
    await parcel(db, '00300300000', '300 C ST', 1);
    await register(db, 1, 'STR1', '100 A ST, ANCHORAGE, AK 99501', '00100100000');
    await assignDwellings(db, '2026-12-01');
    await db.run("UPDATE muni_license_page_reads SET locations = [{'label': 'Address', 'value': '300 C ST, ANCHORAGE, AK 99501', 'link': NULL}, {'label': 'Property', 'value': '00300300000', 'link': NULL}]");
    await assignDwellings(db, '2026-12-02');
    expect(await db.rows("SELECT d.address, c.kind FROM dwelling_conflicts c JOIN dwellings d USING (dwelling_id)")).toEqual([
      { address: '100 A ST', kind: 'registration_elsewhere' },
    ]);
  });
});
