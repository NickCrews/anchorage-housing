/**
 * A made-up city, in the tables the scrapers write, linked by the same runs
 * that link the published database.
 *
 * - Parcel 1 is Ann Smith's home. Its dwelling is registered (`STR1`) and
 *   listed (10) by Ann, whose calendar has one three-night booking.
 * - Parcel 2 is Acme LLC's, with mail to Bird Creek. Its dwelling is
 *   registered (`STR2`) and listed twice: 20 shows the registration, 21 does not.
 * - Parcel 3 is a senior's home, registered (`STR3`) but not listed.
 * - Listing 30 shows an id that is not on file, and leads to no parcel. Host 2 co-hosts it,
 *   and so does Pat, who hosts nothing and is matched to Acme LLC.
 */
import { airbnbCalendarStatus, airbnbHostObservations, airbnbListingObservations, airbnbScrapeRuns, muniAddressGeocodes, muniLicensePageReads, propertyParcels } from '@anchorage-housing/db/schema';
import type { Database } from '@anchorage-housing/db/database';
import { resolveDwellings } from '@anchorage-housing/dwellings/resolve';
import { initFiles, readFiles, writeFiles } from '@anchorage-housing/names/files';
import { loadNames } from '@anchorage-housing/names/load';

export const [PARCEL_1, PARCEL_2, PARCEL_3] = ['00100101000', '00100102000', '00100103000'] as const;
export const [HOME_1, HOME_2] = [`dwlparcel${PARCEL_1}`, `dwlparcel${PARCEL_2}`];
export const ANN = 'psnmanual00000000-0000-4000-8000-000000000001';
export const ACME = 'orgmanual00000000-0000-4000-8000-000000000002';

const DAY = 86_400_000;
const dates = (from: string, to: string) =>
  Array.from({ length: (Date.parse(to) - Date.parse(from)) / DAY + 1 }, (_, i) => new Date(Date.parse(from) + i * DAY).toISOString().slice(0, 10));
/** The site is read every day; the last run is the second one. */
export const RUNS = dates('2026-10-28', '2026-12-02');
const FIRST = RUNS[0]!;
const LATEST = RUNS.at(-1)!;

export const parcel = (parcelId: string, parcelAddress: string, owner: { ownerName: string; ownerCity: string; exemptionTypesAll: string | null; ownerAddress?: string; ownerState?: string }) => ({
  parcelId, parcelAddress, parcelType: 'RESIDENTIAL', totalLivingUnits: 1, centroidLat: 61.2, centroidLon: -149.9, validFrom: '2026-10-28 00:00:00', scrapeDate: LATEST,
  ownerAddress: `PO BOX ${parcelId.slice(-4)}`, ownerState: 'AK', ownerZip: '99501', appraisedTotalValue: 400_000, communityCouncil: 'Downtown', ...owner,
});

export const license = (n: number, parcelId: string, address: string) => ({
  cityviewLicenseId: n, scrapeDate: LATEST, licenseId: `LC${n}`, businessName: null, licenseType: 'Short-Term Rentals', status: 'Active', description: null,
  locations: [{ label: 'Address', value: address, link: null }, { label: 'Property', value: parcelId, link: null }],
  issuances: [{ type: 'STR Certificate', issued_date: '2026-05-04', expires_date: '2027-04-30', status: 'Active', number: `STR${n}` }],
  submittals: [],
});

export const listing = (scrapeDate: string, listingId: bigint, hostId: bigint, registrationId: string | null, bedrooms: string) => ({
  listingId, scrapeDate, hostId, hostProfileId: 900n + hostId, registrationId,
  cohosts: listingId === 30n ? [{ host_profile_id: 902n, name: 'Host 2' }, { host_profile_id: 950n, name: 'Pat' }] : [],
  bedrooms, name: `Listing ${listingId}`, listingType: 'entire_home' as const, guestCapacity: 4,
  locationLat: 61.2, locationLng: -149.9, pageFetchOk: true, locationIsExact: false, quoteCheckIn: '2026-11-20', quoteNights: 2, quoteTotal: 200,
});

export async function seedCity(db: Database, dir: string): Promise<void> {
  await db.appendRows(propertyParcels, [
    parcel(PARCEL_1, '1 MAIN ST', { ownerName: 'SMITH ANN', ownerCity: 'ANCHORAGE', exemptionTypesAll: 'OWNERS PRIMARY RESIDENCE' }),
    parcel(PARCEL_2, '2 MAIN ST', { ownerName: 'ACME LLC', ownerCity: 'BIRD CREEK', exemptionTypesAll: null }),
    parcel(PARCEL_3, '3 MAIN ST', { ownerName: 'ROE RAY', ownerCity: 'ANCHORAGE', exemptionTypesAll: 'SENIOR SELF: PRIMARY RESI' }),
  ]);
  await db.appendRows(muniLicensePageReads, [license(1, PARCEL_1, '1 MAIN ST'), license(2, PARCEL_2, '2 MAIN ST'), license(3, PARCEL_3, '3 MAIN ST')]);
  await db.appendRows(muniAddressGeocodes, ['1 MAIN ST', '2 MAIN ST', '3 MAIN ST'].map((address) => ({
    address, geocodedDate: '2026-10-28', matchedAddress: address, lat: 61.2, lng: -149.9, communityCouncil: 'Downtown',
  })));
  for (const run of RUNS) {
    const listings = [listing(run, 10n, 1n, 'STR1', '2 bedrooms'), listing(run, 20n, 2n, 'STR2', '3 bedrooms'), listing(run, 21n, 2n, null, '1 bedroom'), listing(run, 30n, 3n, 'STR999', 'Studio')];
    await db.appendRows(airbnbListingObservations, listings);
    await db.appendRows(airbnbHostObservations, [1n, 2n, 3n].map((hostId) => ({ hostId, scrapeDate: run, name: `Host ${hostId}`, profileReadOk: true })));
    await db.appendRows(airbnbScrapeRuns, [{ scrapeDate: run, runStartedAt: `${run} 12:00:00`, listingsSeen: listings.length }]);
  }
  // Open throughout, but for three nights that close between two runs.
  const night = (nightDate: string, available: boolean, validFrom: string, validTo: string | null) => ({
    listingId: 10n, nightDate, available, minNights: 2, statusHash: `${nightDate}${available}`, validFrom, validTo, isCurrent: validTo === null,
  });
  const booked = dates('2026-11-10', '2026-11-12');
  await db.appendRows(airbnbCalendarStatus, dates('2026-10-29', '2026-12-31').flatMap((date) =>
    booked.includes(date) ? [night(date, true, FIRST, '2026-11-05'), night(date, false, '2026-11-05', null)] : [night(date, true, FIRST, null)],
  ));

  await initFiles(dir);
  const files = await readFiles(dir);
  const review = { decidedOn: '2026-12-01', decidedBy: 'tester', note: '' };
  files.people.push({ personId: ANN, name: 'Ann Smith', ...review });
  files.orgs.push({ orgId: ACME, kind: 'company', name: 'Acme LLC', ...review });
  const link = (nameKey: string, linkedId: string) => ({ nameKey, addressKey: '', linkedId, verdict: 'is' as const, exampleName: '', exampleAddress: '', ...review });
  files.nameLinks.push(link('ANN SMITH', ANN), link('ACME LLC', ACME));
  files.hostLinks.push({ hostId: '1', linkedId: ANN, verdict: 'is', ...review });
  files.cohostLinks.push({ hostProfileId: '950', linkedId: ACME, verdict: 'is', ...review });
  files.orgRelations.push({ linkedId: ANN, relation: 'member_of', orgId: ACME, verdict: 'is', ...review });
  await writeFiles(dir, files);
  await loadNames(db, dir);
  await resolveDwellings(db);
}
