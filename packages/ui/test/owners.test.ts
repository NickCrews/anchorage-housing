/** What a parcel's page says of where its owners live, from the voter list and the homeowner exemption. */
import { beforeAll, expect, it } from 'vitest';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';
import { propertyParcels, stateVoters } from '@anchorage-housing/db/schema';
import { resolveDwellings } from '@anchorage-housing/dwellings/resolve';
import { initFiles } from '@anchorage-housing/names/files';
import { loadNames } from '@anchorage-housing/names/load';

import { prepareNames } from '../src/queries/names';
import { recordSql } from '../src/queries/profile';
import { prepareRecords } from '../src/queries/records';
import { openSite, type Site } from './site';

const parcel = (parcelId: string, parcelAddress: string, ownerName: string, ownerAddress: string, exemptionTypesAll: string | null = null) => ({
  parcelId, parcelAddress, ownerName, ownerAddress, exemptionTypesAll, ownerCity: 'ANCHORAGE', ownerState: 'AK', ownerZip: '99501',
  parcelType: 'RESIDENTIAL', totalLivingUnits: 1, centroidLat: 61.2, centroidLon: -149.9, communityCouncil: 'Downtown', validFrom: '2026-10-28 00:00:00', scrapeDate: '2026-12-02',
});
const voter = (voterId: string, firstName: string, lastName: string, residenceAddress: string, mailingAddress1 = residenceAddress) => ({
  voterId, firstName, lastName, residenceAddress, mailingAddress1, residenceCity: 'ANCHORAGE', residenceZip: '99501', mailingCity: 'ANCHORAGE', mailingState: 'AK', mailingZip: '99501',
  districtPrecinct: '09-600', listDate: '2026-04-08',
});

let site: Site;
beforeAll(async () => {
  site = await openSite(async (db, dir) => {
    await db.appendRows(stateVoters, [
      voter('1', 'Ann', 'Doe', '1 ELM ST'),
      voter('2', 'Bob', 'Roe', '9 OAK ST', 'PO BOX 2'),
      voter('3', 'Cy', 'Poe', 'PRIVATE', 'PO BOX 3'),
    ]);
    await db.appendRows(propertyParcels, [
      parcel('00000000001', '1 ELM ST', 'DOE ANN', '1 ELM ST'),
      parcel('00000000002', '2 ELM ST', 'ROE BOB', 'PO BOX 2'),
      parcel('00000000003', '3 ELM ST', 'ROE BOB & NAN', 'PO BOX 2'),
      parcel('00000000004', '4 ELM ST', 'ROE BOB', 'PO BOX 2', 'OWNERS PRIMARY RESIDENCE'),
      parcel('00000000005', '5 ELM ST', 'POE CY', 'PO BOX 3', 'OWNERS PRIMARY RESIDENCE'),
      parcel('00000000006', '6 ELM ST', 'ZOE DEE', 'PO BOX 6'),
    ]);
    await initFiles(dir);
    await loadNames(db, dir);
    await resolveDwellings(db);
  });
  await prepareNames(site);
  await prepareRecords(site, DEFAULT_ASSUMPTIONS);
});

it.each([
  ['votes at the parcel', '00000000001', 'Owner lives there', ['psnvoter1'], []],
  ['votes at another address', '00000000002', 'Owner votes elsewhere', ['psnvoter2'], []],
  ['votes elsewhere, with a co-owner nobody is known for', '00000000003', 'Owner may live elsewhere', ['psnvoter2'], ['NAN']],
  ['claims the exemption and votes elsewhere', '00000000004', 'Owner lives there', ['psnvoter2'], []],
  ['is a confidential voter', '00000000005', null, ['psnvoter3'], []],
  ['is not known', '00000000006', 'Owner may live elsewhere', [], []],
])('an owner who %s', async (_, id, lives, ownedBy, notMatched) => {
  expect(await site.one(recordSql('parcel', id))).toMatchObject({ owner_lives_there: lives, owned_by: ownedBy, owners_not_matched: notMatched });
});

it('gives a confidential voter their State House district, and no closer place', async () => {
  expect(await site.one(recordSql('person', 'psnvoter3'))).toMatchObject({ votes_in: 'House District 9, Anchorage', voter_mail_in: null });
});
