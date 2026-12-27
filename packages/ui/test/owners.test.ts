/**
 * The owners report's tables, over the made-up city and five more owners with
 * listed dwellings. Host 5, who has no tie to any of them, hosts all of these
 * but Dana's, which it co-hosts, so it runs six.
 *
 * - Dana (parcel 4) is registered to vote at the dwelling, and hosts it.
 * - Sean (parcels 5 and 8) gets both tax bills in Seattle.
 * - Pat (parcel 6) votes in the Muni and keeps the address private.
 * - Kit (parcel 9) does too, is linked to that voter by a reviewer, and claims
 *   the dwelling as a primary residence.
 * - Lee (parcel 7) gets the tax bill at the dwelling.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';
import type { Database } from '@anchorage-housing/db/database';
import { airbnbHostObservations, airbnbListingObservations, muniAddressGeocodes, muniLicensePageReads, propertyParcels, stateVoters } from '@anchorage-housing/db/schema';
import { readFiles, writeFiles } from '@anchorage-housing/names/files';
import { loadNames } from '@anchorage-housing/names/load';

import { prepareNames } from '../src/queries/names';
import { COUNCIL_DWELLINGS_SQL, dwellingEarningsSql, OWNED_DWELLINGS_SQL, OWNERS_AND_OPERATORS_SQL, prepareOwners } from '../src/queries/owners';
import { prepareRecords } from '../src/queries/records';
import { HOME_1, HOME_2, license, listing, parcel, PARCEL_1, RUNS, seedCity } from './city';
import { openSite, type Site } from './site';

const id = (n: number) => `0010010${n}000`;
const home = (n: number) => `dwlparcel${id(n)}`;
const [DANA, SEAN, PAT, LEE, SEAN_2, KIT] = [4, 5, 6, 7, 8, 9];
const LARGE = 500n;

async function seedOwners(db: Database): Promise<void> {
  const latest = RUNS.at(-1)!;
  const owners = [
    { n: DANA, ownerName: 'DOE DANA', ownerAddress: '9 PINE ST', ownerCity: 'ANCHORAGE' },
    { n: SEAN, ownerName: 'KIM SEAN', ownerAddress: '1 PIKE ST', ownerCity: 'SEATTLE', ownerState: 'WA' },
    { n: PAT, ownerName: 'POE PAT', ownerAddress: 'PO BOX 77', ownerCity: 'ANCHORAGE' },
    { n: LEE, ownerName: 'LANE LEE', ownerAddress: '7 MAIN ST', ownerCity: 'ANCHORAGE' },
    { n: SEAN_2, ownerName: 'KIM SEAN', ownerAddress: '1 PIKE ST', ownerCity: 'SEATTLE', ownerState: 'WA' },
    { n: KIT, ownerName: 'ROSS KIT', ownerAddress: 'PO BOX 99', ownerCity: 'ANCHORAGE', exemptionTypesAll: 'OWNERS PRIMARY RESIDENCE' },
  ];
  await db.appendRows(propertyParcels, owners.map(({ n, ...owner }) => parcel(id(n), `${n} MAIN ST`, { exemptionTypesAll: null, ...owner })));
  await db.appendRows(muniLicensePageReads, owners.map(({ n }) => license(n, id(n), `${n} MAIN ST`)));
  await db.appendRows(muniAddressGeocodes, owners.map(({ n }) => ({
    address: `${n} MAIN ST`, geocodedDate: '2026-10-28', matchedAddress: `${n} MAIN ST`, lat: 61.2, lng: -149.9, communityCouncil: 'Downtown',
  })));
  await db.appendRows(airbnbListingObservations, owners.map(({ n }) => ({
    ...listing(latest, BigInt(n * 100), n === DANA ? 4n : 5n, `STR${n}`, '1 bedroom'),
    hostProfileId: n === DANA ? 400n : LARGE,
    cohosts: n === DANA ? [{ host_profile_id: LARGE, name: 'Aurora' }] : [],
  })));
  await db.appendRows(airbnbHostObservations, [{ hostId: 4n, scrapeDate: latest, name: 'Dana', profileReadOk: true }, { hostId: 5n, scrapeDate: latest, name: 'Aurora', profileReadOk: true }]);
  const voter = { districtPrecinct: '1-100', mailingCity: 'ANCHORAGE', mailingState: 'AK', voteHistory: ['24GENR P'], listDate: '2026-04-08' };
  await db.appendRows(stateVoters, [
    { ...voter, voterId: '1', firstName: 'DANA', lastName: 'DOE', residenceAddress: '4  MAIN ST', residenceCity: 'ANCHORAGE', mailingAddress1: '9 PINE ST' },
    { ...voter, voterId: '2', firstName: 'PAT', lastName: 'POE', residenceAddress: 'PRIVATE', residenceCity: null, mailingAddress1: 'PO BOX 77' },
    { ...voter, voterId: '3', firstName: 'KIT', lastName: 'ROSS', residenceAddress: 'PRIVATE', residenceCity: null, mailingAddress1: 'PO BOX 99' },
  ]);
}

let site: Site;
beforeAll(async () => {
  site = await openSite(async (db, dir) => {
    await seedOwners(db);
    await seedCity(db, dir);
    const files = await readFiles(dir);
    files.nameLinks.push({ nameKey: 'KIT ROSS', addressKey: '', linkedId: 'psnvoter3', verdict: 'is', exampleName: '', exampleAddress: '', decidedOn: '2026-12-01', decidedBy: 'tester', note: '' });
    await writeFiles(dir, files);
    await loadNames(db, dir);
  });
  await prepareNames(site);
  await prepareRecords(site, DEFAULT_ASSUMPTIONS);
  await prepareOwners(site);
});

const dwelling = async (of: string) => (await site.rows<Record<string, unknown>>(OWNED_DWELLINGS_SQL)).find((d) => d.dwelling_id === of);

describe('where an owner lives', () => {
  it('is the property with a homeowner exemption, and not their other dwellings', async () => {
    expect(await dwelling(HOME_1)).toMatchObject({ place: 'property', basis: 'exemption_here', evidence: 'exemption' });
    // Ann is a member of Acme, which holds this one.
    expect(await dwelling(HOME_2)).toMatchObject({ place: 'muni', basis: 'exemption_elsewhere', owner_id: PARCEL_1 });
  });

  it('is where a voter of the same name and address is registered, marked as unchecked', async () => {
    expect(await dwelling(home(DANA))).toMatchObject({ place: 'property', basis: 'voter_here', evidence: 'voter_unchecked' });
  });

  it('is only in or out of the Muni for a voter whose address is private, whatever the tax records say of one the site links', async () => {
    expect(await dwelling(home(KIT))).toMatchObject({ place: 'muni', basis: 'precinct', evidence: 'voter_reviewed' });
    expect(await dwelling(home(PAT))).toMatchObject({ place: 'muni', basis: 'precinct', evidence: 'voter_unchecked' });
  });

  it('is where the tax bill goes with nothing better', async () => {
    expect(await dwelling(home(LEE))).toMatchObject({ place: 'property', basis: 'bill_here', evidence: 'bill' });
    expect(await dwelling(home(SEAN))).toMatchObject({ place: 'outside', basis: 'bill_elsewhere', evidence: 'bill' });
  });

  it('is not known where the owner is not', async () => {
    expect(await dwelling('dwllisting30')).toMatchObject({ owner_id: null, place: 'unknown', operated_by: 'unknown' });
  });
});

describe('who operates a dwelling', () => {
  it('is the owner, someone else, or both, by how many dwellings the other runs', async () => {
    const by = async (of: string) => (await dwelling(of))?.operated_by;
    expect(await by(HOME_1)).toBe('owner');
    expect(await by(HOME_2)).toBe('small');
    expect(await by(home(DANA))).toBe('owner_large');
    expect(await by(home(LEE))).toBe('large');
  });
});

describe('the people and companies', () => {
  it('are each counted once, whatever they own and run', async () => {
    const people = await site.rows<{ id: string; sort: string; place: string; owns: number; runs: number }>('SELECT id, sort, place, owns, runs FROM who_people ORDER BY id');
    expect(people).toEqual([
      { id: PARCEL_1, sort: 'person', place: 'property', owns: 2, runs: 1 },
      { id: id(DANA), sort: 'person', place: 'property', owns: 1, runs: 1 },
      { id: id(SEAN), sort: 'person', place: 'outside', owns: 2, runs: 0 },
      { id: id(PAT), sort: 'person', place: 'muni', owns: 1, runs: 0 },
      { id: id(LEE), sort: 'person', place: 'property', owns: 1, runs: 0 },
      { id: id(KIT), sort: 'person', place: 'muni', owns: 1, runs: 0 },
      // Listing 21 leads to no registration, so it is a dwelling of its own.
      { id: 'host 2', sort: 'not_owner', place: 'unknown', owns: 0, runs: 3 },
      { id: 'host 3', sort: 'not_owner', place: 'unknown', owns: 0, runs: 1 },
      { id: 'host 5', sort: 'not_owner', place: 'unknown', owns: 0, runs: 6 },
      // Pat only co-hosts, and is matched to Acme, whose mail goes to Bird Creek.
      { id: 'host profile950', sort: 'not_owner', place: 'muni', owns: 0, runs: 1 },
    ]);
    expect(await site.read(OWNERS_AND_OPERATORS_SQL)).toEqual(people.map(({ id, sort, place }) => ({ id, sort, place })));
  });

  it('open a host record, for someone who only co-hosts too', async () => {
    const opened = await site.rows(`SELECT p.host_ids, h.label FROM who_people p JOIN records_hosts h ON h.id = p.opens_id WHERE p.opens_type = 'host' AND p.id = 'host profile950'`);
    expect(opened).toEqual([{ host_ids: ['profile950'], label: 'Pat' }]);
    expect(await dwelling(home(DANA))).toMatchObject({ cohost_ids: ['5'] });
  });

  it("holds a company's dwelling as a small company when it is one person's", async () => {
    expect(await dwelling(HOME_2)).toMatchObject({ sort: 'small_company', is_company: true });
  });
});

describe('the figures of a group', () => {
  it('have every dwelling of a council, listed or not', async () => {
    expect(await site.read(COUNCIL_DWELLINGS_SQL)).toEqual(expect.arrayContaining([{ community_council: 'Downtown', dwellings: 9 }]));
  });

  it("share a listing's earnings among its dwellings, without losing any", async () => {
    const all = await site.read(dwellingEarningsSql('middle'));
    const total = all.reduce((sum, d) => sum + d.revenue, 0);
    const [listed] = await site.rows<{ revenue: number }>(`SELECT sum(revenue) AS revenue FROM est_listing_months WHERE is_past AND listing_id IN (10, 20, 21, 30)`);
    expect(all.find((d) => d.id === HOME_1)!.revenue).toBeGreaterThan(0);
    expect(total).toBeCloseTo(listed!.revenue);
  });
});
