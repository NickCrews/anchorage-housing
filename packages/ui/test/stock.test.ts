/**
 * The tables of all parcels, over the made-up city and these on Oak St:
 *
 * - Gil's home (parcel 10), and a duplex (11) of theirs whose tax bill goes to the home.
 * - Hal's house (12), whose tax bill goes to Seattle, with a tenant registered to vote.
 * - Two buildings of six (13 and 14), each a company's, whose tax bills go to one office.
 * - A vacant lot of Hal's in Girdwood (15), which did not exist two years ago.
 * - A church (16).
 * - Ivy's home (17), without an exemption, where Ivy votes.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';
import type { Database } from '@anchorage-housing/db/database';
import { propertyParcels, stateVoters } from '@anchorage-housing/db/schema';

import { prepareNames } from '../src/queries/names';
import { prepareRecords } from '../src/queries/records';
import { COUNCIL_STOCK_SQL, holdingsSql, OWNER_CELLS_SQL, prepareStock, STOCK_CELLS_SQL, typeValuesSql, VACANT_SQL, VOTER_CELLS_SQL } from '../src/queries/stock';
import { averageHouseSql, COUNCIL_AVERAGES_SQL, COUNCIL_HOMES_SQL, findParcelsSql, homeValuesSql, similarSql, TAX_CELLS_SQL, TAX_YEAR_SQL, topParcelsSql } from '../src/queries/taxes';
import { areaOf } from '../src/reports/areas';
import { total } from '../src/reports/dwellings';
import { parcel, seedCity } from './city';
import { openSite, type Site } from './site';

const id = (n: number) => `001001${n}000`;
const HOUSE = 'Residential 1 Family';

interface Made {
  n: number;
  ownerName: string;
  ownerAddress: string;
  ownerCity?: string;
  ownerState?: string;
  exemptionTypesAll?: string;
  landUse: string;
  totalLivingUnits: number;
  land: number;
  building: number;
  /** Two years before, by land and building. */
  before: [number, number];
  communityCouncil?: string;
  taxableValue?: number;
  homeownerExemption?: number;
  parcelType?: string;
}
const SEATTLE = { ownerAddress: '1 PIKE ST', ownerCity: 'SEATTLE', ownerState: 'WA' };
const PARCELS: Made[] = [
  { n: 10, ownerName: 'GREEN GIL', ownerAddress: '10 OAK ST', exemptionTypesAll: 'OWNERS PRIMARY RESIDENCE', landUse: HOUSE, totalLivingUnits: 1, land: 100_000, building: 300_000, before: [80_000, 240_000], taxableValue: 325_000, homeownerExemption: 75_000 },
  { n: 11, ownerName: 'GREEN GIL', ownerAddress: '10 OAK ST', landUse: 'Residential 2 Family', totalLivingUnits: 2, land: 100_000, building: 200_000, before: [100_000, 200_000] },
  { n: 12, ownerName: 'HILL HAL', ...SEATTLE, landUse: HOUSE, totalLivingUnits: 1, land: 200_000, building: 300_000, before: [100_000, 300_000] },
  { n: 13, ownerName: 'OAK ONE LLC', ownerAddress: '500 W OFFICE ST', landUse: 'Apartments 5+ units', totalLivingUnits: 6, land: 100_000, building: 500_000, before: [100_000, 0] },
  { n: 14, ownerName: 'OAK TWO LLC', ownerAddress: '500 OFFICE ST', landUse: 'Apartments 5+ units', totalLivingUnits: 6, land: 100_000, building: 500_000, before: [100_000, 500_000] },
  { n: 15, ownerName: 'HILL HAL', ...SEATTLE, landUse: 'Residential Vacant Land', parcelType: 'VACANT LAND', totalLivingUnits: 0, land: 90_000, building: 0, before: [0, 0], communityCouncil: 'Girdwood' },
  { n: 16, ownerName: 'FIRST CHURCH', ownerAddress: '16 OAK ST', exemptionTypesAll: 'RELIGIOUS', landUse: 'Church', parcelType: 'COMMERCIAL', totalLivingUnits: 0, land: 100_000, building: 900_000, before: [0, 0], taxableValue: 0 },
  { n: 17, ownerName: 'NORTH IVY', ownerAddress: 'PO BOX 17', landUse: HOUSE, totalLivingUnits: 1, land: 100_000, building: 300_000, before: [100_000, 300_000] },
];

async function seedStock(db: Database): Promise<void> {
  await db.appendRows(
    propertyParcels,
    PARCELS.map(({ n, land, building, before, ownerName, ownerAddress, ownerCity = 'ANCHORAGE', ownerState = 'AK', exemptionTypesAll = null, ...rest }) => ({
      ...parcel(id(n), `${n} OAK ST`, { ownerName, ownerAddress, ownerCity, ownerState, exemptionTypesAll }),
      yearBuilt: building > 0 ? 1985 : null, lotSize: 8000, taxDistrict: '1', appraisalYear: 2026, deedDate: '2005-06-01',
      appraisedTotalValue: land + building, appraisedLandValue: land, appraisedBuildingValue: building, taxableValue: land + building,
      totalValuePrevious: before[0] + before[1], landValuePrevious: before[0], buildingValuePrevious: before[1],
      totalValuePrevious2: before[0] + before[1], landValuePrevious2: before[0], buildingValuePrevious2: before[1],
      ...rest,
    })),
  );
  const voter = { districtPrecinct: '1-100', mailingCity: 'ANCHORAGE', mailingState: 'AK', registrationDate: '2024-06-01', listDate: '2026-04-08', residenceCity: 'ANCHORAGE' };
  await db.appendRows(stateVoters, [
    { ...voter, voterId: '12', firstName: 'TESS', lastName: 'TENANT', residenceAddress: '12  Oak Street', mailingAddress1: null },
    { ...voter, voterId: '17', firstName: 'IVY', lastName: 'NORTH', residenceAddress: '17 OAK ST UNIT B', mailingAddress1: null },
  ]);
}

interface Found {
  parcel_id: string;
  owner_id: string;
  lives_here: boolean;
  place: string;
  kind: string;
  sort: string;
  others: number;
  has_voter: boolean;
}

let site: Site;
let found: Map<string, Found>;
beforeAll(async () => {
  site = await openSite(async (db, dir) => {
    await seedStock(db);
    await seedCity(db, dir);
  });
  await prepareNames(site);
  await prepareRecords(site, DEFAULT_ASSUMPTIONS);
  await prepareStock(site);
  found = new Map((await site.rows<Found>('SELECT * FROM stock_parcels')).map((p) => [p.parcel_id, p]));
});
const of = (n: number) => found.get(id(n))!;
const OAK = `parcel_id >= '${id(10)}'`;

describe('whose each parcel is', () => {
  it('puts an owner at the home they claim, and not where a tax bill of theirs goes', () => {
    expect(of(10)).toMatchObject({ lives_here: true, place: 'here', kind: 'onsite', others: 2 });
    expect(of(11)).toMatchObject({ lives_here: false, place: 'neighborhood', kind: 'small' });
  });
  it('puts an owner where they vote, with or without a unit', () => {
    expect(of(17)).toMatchObject({ lives_here: true, place: 'here' });
  });
  it('tells a house with a voter from one without', () => {
    expect(of(12)).toMatchObject({ lives_here: false, place: 'outside', kind: 'one', has_voter: true });
  });
  it('counts companies with one mailing address as one owner', () => {
    expect(of(13).owner_id).toBe(of(14).owner_id);
    expect(of(13)).toMatchObject({ sort: 'company', kind: 'large', others: 12 });
  });
  it('knows a church from a company', () => {
    expect(of(16).sort).toBe('public');
  });
});

describe('the figures of the housing reports', () => {
  it('count every dwelling once', async () => {
    const [stock, owners, councils] = [await site.read(STOCK_CELLS_SQL), await site.read(OWNER_CELLS_SQL), await site.read(COUNCIL_STOCK_SQL)];
    const { n } = await site.one<{ n: number }>('SELECT sum(dwellings)::INTEGER AS n FROM stock_parcels');
    expect(n).toBe(20);
    for (const rows of [stock, owners, councils]) expect(total(rows as { dwellings: number }[], (r) => r.dwellings)).toBe(n);
    // Ann, Ray, Gil and Ivy.
    expect(total(owners, (o) => o.own)).toBe(4);
    // Acme's, which is no one's home. Ann lives in the one Ann lists.
    expect(total(owners, (o) => o.listed)).toBe(1);
    expect(owners.filter((o) => o.kind === 'large').map((o) => o.held)).toEqual([20]);
  });
  it('group owners by how many dwellings they have besides their home', async () => {
    expect(await site.read(holdingsSql("council = 'Downtown'"))).toEqual([
      // Hal's and Acme's.
      { size: 1, owners: 2, dwellings: 2 },
      { size: 2, owners: 1, dwellings: 2 },
      { size: 10, owners: 1, dwellings: 12 },
    ]);
  });
  it('count the houses with a voter, and name no council with only a few', async () => {
    expect(await site.read(VOTER_CELLS_SQL)).toEqual(expect.arrayContaining([{ council: null, place: 'outside', houses: 1, voted: 1 }, { council: null, place: 'here', houses: 2, voted: 1 }]));
  });
  it('value a building by the dwelling, and measure only house lots', async () => {
    const types = new Map((await site.read(typeValuesSql(OAK))).map((t) => [t.type, t]));
    expect(types.get('Apartment')).toMatchObject({ parcels: 2, value: 100_000, lot: null });
    expect(types.get('Single-family house')).toMatchObject({ parcels: 3, value: 400_000, lot: 8000 });
  });
  it('count vacant land', async () => {
    expect(await site.read(VACANT_SQL)).toEqual([{ council: 'Girdwood', parcels: 1, acres: 8000 / 43560, small: 1, value: 90_000 }]);
  });
});

describe('the figures of the tax report', () => {
  it('split what is appraised into what is taxed and what is exempt', async () => {
    const cells = (await site.read(TAX_CELLS_SQL)).filter((c) => c.district === '1');
    const sum = (key: 'value' | 'taxable' | 'homeowner' | 'institution') => total(cells, (c) => c[key]);
    expect(sum('homeowner')).toBe(75_000);
    expect(sum('institution')).toBe(1_000_000);
    expect(sum('value')).toBe(sum('taxable') + sum('homeowner') + sum('institution'));
  });
  it('tell new buildings and lots from what was there, without institutions', async () => {
    const cells = (await site.read(TAX_CELLS_SQL)).filter((c) => c.district === '1');
    expect(total(cells, (c) => c.built)).toBe(500_000 + 90_000);
    expect(cells.find((c) => c.sort === 'public')).toMatchObject({ now: 0, before_2: 0, built: 0 });
    expect(await site.read(TAX_YEAR_SQL)).toEqual([{ year: 2026 }]);
  });
  it('take the middle change of homes that were there', async () => {
    const [houses] = await site.read(homeValuesSql(OAK));
    expect(await site.read(typeValuesSql(OAK))).toContainEqual(expect.objectContaining({ type: 'Single-family house', parcels: houses!.homes, value: houses!.value }));
    expect(houses).toMatchObject({ class: 'Houses', homes: 3, value: 400_000, change: 0.25, land_change: 0.25, building_change: 0, district: '1' });
    expect(await site.read(COUNCIL_HOMES_SQL)).toMatchObject([{ council: 'Downtown', homes: 3 }]);
  });
  it('compare a house with others on lots of its size and of its age', async () => {
    const third = (400_000 / 3);
    const average = await site.one(averageHouseSql(`parcel_id = '${id(12)}'`));
    expect(average).toMatchObject({ houses: 1, land: 200_000, building: 300_000, usual_building: 300_000 });
    expect(average.usual_land).toBeCloseTo(third);
    expect(await site.read(COUNCIL_AVERAGES_SQL)).toMatchObject([{ council: 'Downtown', houses: 3 }]);
  });
  it('list what is taxed the most, other than homes', async () => {
    const top = await site.read(topParcelsSql(OAK));
    expect(top.map((t) => t.parcel_id)).toEqual([id(15)]);
    expect(top[0]!.share).toBeCloseTo(90_000 / 2_815_000);
  });
  it('find a parcel by address or id, and others like it', async () => {
    expect((await site.read(findParcelsSql('oak'))).length).toBe(0);
    const [hal] = await site.read(findParcelsSql('12 oak'));
    expect(hal).toMatchObject({ parcel_id: id(12), value: 500_000, value_2: 400_000 });
    expect(await site.read(findParcelsSql(id(12)))).toEqual([hal]);
    expect(await site.read(similarSql(hal!))).toMatchObject([{ council: 'Downtown', parcels: 3, value: 400_000 }]);
  });
  it('can be narrowed to any area', async () => {
    for (const area of ['all', 'bowl', 'eagle-river', "Huffman/O'Malley"]) await site.read(topParcelsSql(`NOT ${areaOf(area).where}`));
    expect((await site.read(topParcelsSql(areaOf('Girdwood').where))).map((t) => t.parcel_id)).toEqual([id(15)]);
  });
});
