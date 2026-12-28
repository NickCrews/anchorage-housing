/** A database per test, closed after it, and parcels, license page reads and listing observations to put in it. */

import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach } from 'vitest';

import { connectTest } from '@anchorage-housing/db/testDatabase';
import { Database } from '@anchorage-housing/db/database';
import type { BuildingType } from '@anchorage-housing/utils/airbnbValues';
import { airbnbListingObservations, airbnbScrapeRuns, muniLicensePageReads, propertyParcels } from '@anchorage-housing/db/schema';

const temporary: string[] = [];
const open: Database[] = [];

const tempDir = () => mkdtemp(join(tmpdir(), 'anchorage-housing-resolve-'));
const remove = (dir: string) => rm(dir, { recursive: true, force: true });

afterEach(async () => {
  for (const db of open.splice(0)) db.close();
  for (const dir of temporary.splice(0)) await remove(dir);
});

/** An empty database with every migration applied, copied for each test: applying them takes seconds. */
let empty: Promise<string> | undefined;
async function createEmpty(): Promise<string> {
  const path = join(await tempDir(), 'empty.duckdb');
  (await connectTest(path)).close();
  return path;
}
afterAll(async () => {
  if (empty) await remove(join(await empty, '..'));
});

export async function freshDb(): Promise<Database> {
  const dir = await tempDir();
  temporary.push(dir);
  const path = join(dir, 't.duckdb');
  await copyFile(await (empty ??= createEmpty()), path);
  const db = await Database.open(path);
  open.push(db);
  return db;
}

export async function parcel(
  db: Database,
  parcelId: string,
  parcelAddress: string,
  totalLivingUnits: number,
  kind: { parcelType?: string; landUse?: string; exemptions?: string; buildingValue?: number } = {},
): Promise<void> {
  await db.appendRows(propertyParcels, [
    {
      parcelId,
      parcelAddress,
      parcelType: kind.parcelType ?? 'RESIDENTIAL',
      totalLivingUnits,
      landUse: kind.landUse ?? null,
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
      exemptionTypesAll: kind.exemptions ?? null,
      appraisedBuildingValue: kind.buildingValue ?? 300000,
      appraisedTotalValue: 400000,
      communityCouncil: 'Downtown',
    },
  ]);
}

export async function register(db: Database, cityviewLicenseId: number, number: string, address: string, parcelId: string | null): Promise<void> {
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
export async function list(db: Database, scrapeDate: string, listings: { listingId: bigint; registrationId: string | null; buildingType?: BuildingType }[]): Promise<void> {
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
