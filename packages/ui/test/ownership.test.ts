import { beforeAll, describe, expect, it } from 'vitest';

import { propertyParcels } from '@anchorage-housing/db/schema';
import { initFiles } from '@anchorage-housing/names/files';
import { loadNames } from '@anchorage-housing/names/load';

import { HOMES_SQL, LARGE_OWNERS_SQL, OWNER_BANDS_SQL, type HomesRow } from '../src/queries/ownership';
import { homesIn, livedIn, ownerName, placesBy, shareOf } from '../src/reports/ownership/figures';
import { parcel } from './city';
import { openSite, type Site } from './site';

const HOME = 'OWNERS PRIMARY RESIDENCE';
let site: Site;
let homes: HomesRow[];

beforeAll(async () => {
  site = await openSite(async (db, dir) => {
    const of = (n: number, ownerName: string, changes: object = {}) => ({
      ...parcel(`0010010${n}000`, `${n} MAIN ST`, { ownerName, ownerCity: 'ANCHORAGE', exemptionTypesAll: null }), landUse: 'Residential 1 Family', ...changes,
    });
    const apartments = { parcelType: 'APARTMENT', landUse: 'Apartments - Garden', ownerCity: 'KIRKLAND', ownerState: 'WA', communityCouncil: 'Spenard' };
    await db.appendRows(propertyParcels, [
      of(1, 'SMITH ANN', { exemptionTypesAll: HOME }),
      of(2, 'ROE RAY', { landUse: 'Residential 2 Family', totalLivingUnits: 2, exemptionTypesAll: HOME }),
      of(3, 'BIRCH LLC', { ...apartments, totalLivingUnits: 60, ownerAddress: '1 LAKE ST' }),
      of(4, 'BIRCH L.L.C.', { ...apartments, totalLivingUnits: 40, ownerAddress: '2 LAKE ST' }),
      // A house with the count of its whole development.
      of(5, 'LEE BO', { totalLivingUnits: 80 }),
      of(6, 'WAREHOUSE CO', { parcelType: 'INDUSTRIAL', landUse: 'Mini - Warehouse', totalLivingUnits: 400 }),
      of(7, 'LEE CY', { parcelType: 'VACANT LAND', landUse: 'Residential Vacant Land' }),
      of(8, 'OWNER OF RECORD'),
    ]);
    await initFiles(dir);
    await loadNames(db, dir);
  });
  homes = await site.read(HOMES_SQL);
});

describe('the homes', () => {
  it('counts those on land for housing whose owner is named', () => {
    expect(homesIn(homes)).toBe(1 + 2 + 60 + 40 + 1);
  });
  it('has one lived in by its owner on each parcel with the exemption', () => {
    expect(livedIn(homes)).toBe(2);
    expect(livedIn(homes.filter((r) => r.type === 'Duplex'))).toBe(1);
  });
  it('puts each home under how many its owner has, whatever the parcel', () => {
    expect(homesIn(homes.filter((r) => r.band === 100))).toBe(100);
    expect(homesIn(homes.filter((r) => r.band === 2))).toBe(2);
    expect(shareOf(homes, (r) => r.mail === 'outside' && r.state === 'WA')).toBeCloseTo(100 / 104);
  });
});

it('counts owners by the records alone and once matched', async () => {
  expect(await site.read(OWNER_BANDS_SQL)).toEqual([
    { matched: false, band: 1, owners: 2, homes: 2 },
    { matched: false, band: 2, owners: 1, homes: 2 },
    { matched: false, band: 20, owners: 2, homes: 100 },
    { matched: true, band: 1, owners: 2, homes: 2 },
    { matched: true, band: 2, owners: 1, homes: 2 },
    { matched: true, band: 100, owners: 1, homes: 100 },
  ]);
});

it('names only the largest owners', async () => {
  expect(await site.read(LARGE_OWNERS_SQL)).toMatchObject([{ name: 'BIRCH LLC', kind: 'company', homes: 100, parcels: 2, names: 2, mail: 'outside', state: 'WA' }]);
});

it('compares neighborhoods with enough homes', () => {
  expect(placesBy(homes, 'large').map((p) => [p.key, p.homes, p.share])).toEqual([['Spenard', 100, 1]]);
});

it('writes an owner in ordinary capitals, without what follows a gap or a cut LLC', () => {
  expect(ownerName('BIRCH HOMES LLC  LEE ANN')).toBe('Birch Homes LLC');
  expect(ownerName('ALDER POINT INVESTMENTS IT LL')).toBe('Alder Point Investments IT');
  expect(ownerName('The Ann B. Lee Trust')).toBe('The Ann B. Lee Trust');
});
