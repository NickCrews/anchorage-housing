/**
 * Loading the files and resolving mentions through them, against a database
 * with a few parcels and state licenses. No network.
 */

import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import { muniLicensePageReads, propertyParcels, stateBusinessLicenses, stateEntities, stateVoters } from '@anchorage-housing/db/schema';

import { NameFilesError } from '../src/files.ts';
import { loadNames } from '../src/load.ts';
import { proposals } from '../src/review.ts';

import { company, id, link, openEmpty, person, relation, REVIEW, trust, write } from './facts.ts';

let dir: string;
let db: Database;

beforeEach(async () => {
  ({ dir, db } = await openEmpty());
});

afterEach(async () => {
  db.close();
  await rm(dir, { recursive: true, force: true });
});

function parcel(parcelId: string, ownerName: string, ownerAddress: string, ownerZip = '99587') {
  return {
    parcelId,
    parcelAddress: `${parcelId} ALYESKA HWY`,
    parcelType: 'RESIDENTIAL',
    totalLivingUnits: 1,
    landUse: null,
    zoningDistrict: null,
    centroidLat: null,
    centroidLon: null,
    validFrom: null,
    scrapeDate: '2026-12-14',
    ownerName,
    ownerAddress,
    ownerCity: 'GIRDWOOD',
    ownerState: 'AK',
    ownerZip,
    exemptionTypesAll: null,
    appraisedTotalValue: null,
  };
}

function stateLicense(licenseNumber: string, owners: string, businessName: string, mailingLine1: string) {
  return {
    licenseNumber, owners, businessName, status: 'Active', issueDate: null, renewDate: null, expireDate: null, hasTelemedicine: false,
    physicalLine1: null, physicalLine2: null, physicalCity: null, physicalState: null, physicalZip: null, physicalCountry: null,
    mailingLine1, mailingLine2: null, mailingCity: 'Girdwood', mailingState: 'AK', mailingZip: '99587', mailingCountry: 'UNITED STATES',
    scrapeDate: '2026-12-14',
  };
}

async function statusOf(source: string, recordKey: string, role = 'owner') {
  const [row] = await db.rows<{ status: string; linked_ids: string[] | null; conflict_ids: string[] | null; name_key: string; address_key: string }>(
    'SELECT status, rule, linked_ids, conflict_ids, name_key, address_key FROM name_mentions_resolved WHERE source = ? AND record_key = ? AND role = ?',
    [source, recordKey, role],
  );
  return row;
}

describe('evidence keys', () => {
  it('match spellings of one name and address', async () => {
    await db.appendRows(propertyParcels, [
      parcel('1', 'TRIPLE D LLC', 'PO BOX 1064'),
      parcel('2', 'Triple D, L.L.C.', 'P.O. Box 1064', '99587-1064'),
      parcel('3', 'SMITH JOHN & JANE  PMB 715', '200 W 34TH AVENUE', '99503'),
      parcel('4', 'HAWK ELBERT 50% & SMALL SANDRA 50% % REAL ESTATE UNLIMITED', '1 MAIN STREET'),
      parcel('5', "LET'S GO, INC.", 'PO BOX 1075'),
      parcel('6', 'LETS GO INC', 'PO BOX 1075'),
    ]);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ name_key: 'D LLC TRIPLE', address_key: 'PO BOX 1064 99587' });
    expect(await statusOf('property_parcels', '2')).toMatchObject({ name_key: 'D LLC TRIPLE', address_key: 'PO BOX 1064 99587' });
    expect(await statusOf('property_parcels', '3')).toMatchObject({ name_key: 'JANE JOHN SMITH', address_key: '200 W 34TH AVE 99503 PMB 715' });
    expect(await statusOf('property_parcels', '4')).toMatchObject({ name_key: 'ELBERT HAWK SANDRA SMALL', address_key: '1 MAIN ST 99587' });
    expect(await statusOf('property_parcels', '5')).toMatchObject({ name_key: 'GO INC LETS' });
    expect(await statusOf('property_parcels', '6')).toMatchObject({ name_key: 'GO INC LETS' });

    // Computed inline above; reopening caches them, and the cached keys are the same.
    const inline = await db.rows('SELECT record_key, name_key, address_key FROM name_mentions ORDER BY record_key');
    db.close();
    db = await connect(join(dir, 'db.duckdb'));
    expect(await db.count('SELECT count(*) FROM derived_name_keys')).toBe(6);
    expect(await db.count('SELECT count(*) FROM derived_address_keys')).toBe(5);
    expect(await db.rows('SELECT record_key, name_key, address_key FROM name_mentions ORDER BY record_key')).toEqual(inline);
  });
});

describe('name links', () => {
  it('link every mention with a known key, including ones that arrive later', async () => {
    await write(dir, { orgs: [company(1, 'Triple D, LLC')], nameLinks: [link('D LLC TRIPLE', 'PO BOX 1064 99587', id('org', 1))] });
    await loadNames(db, dir);
    await db.appendRows(propertyParcels, [parcel('1', 'TRIPLE D LLC', 'PO BOX 1064'), parcel('3', 'TRIPLE D LLC', '150 DORAN LN')]);
    await db.appendRows(stateBusinessLicenses, [stateLicense('9', 'TRIPLE D, LLC', 'Alyeska Hideaway', 'P.O. Box 1064')]);

    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', linked_ids: [id('org', 1)] });
    expect(await statusOf('state_business_licenses', '9', 'licensee')).toMatchObject({ status: 'linked', linked_ids: [id('org', 1)] });
    // Another address is another key, and is proposed rather than linked.
    expect(await statusOf('property_parcels', '3')).toMatchObject({ status: 'unlinked', linked_ids: null });
    const all = await proposals(db, { all: true, limit: 50 });
    expect(all.filter((p) => p.name_key === 'D LLC TRIPLE')).toMatchObject([
      { address_key: '150 DORAN LN 99587', rule: 'same_name', linked_id: id('org', 1) },
    ]);
    // The trade name at the known address is proposed for the company, sharing no word with it.
    expect(all.filter((p) => p.name_key === 'ALYESKA HIDEAWAY')).toMatchObject([
      { rule: 'same_address', linked_id: id('org', 1), shares_word: false },
    ]);
  });

  it('prefer what is known of the name at an address to what is known of it anywhere', async () => {
    await write(dir, {
      people: [person(1, 'John Smith of Girdwood'), person(2, 'John Smith of Eagle River')],
      nameLinks: [
        link('JOHN SMITH', '', id('psn', 1)),
        link('JOHN SMITH', '1 RIVER RD 99587', id('psn', 2)),
        link('JOHN SMITH', '2 LAKE RD 99587', id('psn', 1), 'is_not'),
      ],
    });
    await loadNames(db, dir);
    await db.appendRows(propertyParcels, [
      parcel('1', 'SMITH JOHN', 'PO BOX 1'),
      parcel('2', 'SMITH JOHN', '1 RIVER RD'),
      parcel('3', 'SMITH JOHN', '2 LAKE RD'),
    ]);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', linked_ids: [id('psn', 1)] });
    expect(await statusOf('property_parcels', '2')).toMatchObject({ status: 'linked', linked_ids: [id('psn', 2)] });
    // Ruling the one out at the address cancels the name-wide link there.
    expect(await statusOf('property_parcels', '3')).toMatchObject({ status: 'unlinked' });
  });

  it('set aside names that name nobody', async () => {
    await write(dir, { ignoredNames: [{ nameKey: 'NONE', ...REVIEW }] });
    await loadNames(db, dir);
    await db.appendRows(propertyParcels, [parcel('1', 'None', 'PO BOX 3')]);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'ignored', linked_ids: null });
    expect(await db.count('SELECT count(*) FROM people_and_orgs')).toBe(0);
  });

  it('link a name that lists several people to each, and count a shared parcel once per group', async () => {
    await write(dir, {
      people: [person(1, 'John Smith'), person(2, 'Jane Smith')],
      orgs: [company(1, 'Smith Rentals LLC')],
      nameLinks: [
        link('JANE JOHN SMITH', '', id('psn', 1), 'includes'),
        link('JANE JOHN SMITH', '', id('psn', 2), 'includes'),
        link('JOHN SMITH', '', id('psn', 1)),
        link('LLC RENTALS SMITH', '', id('org', 1)),
      ],
      orgRelations: [relation(id('psn', 1), 'member_of', id('org', 1)), relation(id('psn', 2), 'member_of', id('org', 1))],
    });
    await loadNames(db, dir);
    await db.appendRows(propertyParcels, [
      parcel('1', 'SMITH JOHN & JANE', 'PO BOX 1'),
      parcel('2', 'SMITH JOHN', 'PO BOX 1'),
      parcel('3', 'SMITH RENTALS LLC', 'PO BOX 1'),
    ]);

    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', linked_ids: [id('psn', 1), id('psn', 2)] });
    expect(await db.rows("SELECT linked_id, ids_named FROM name_links WHERE record_key = '1' ORDER BY linked_id")).toEqual([
      { linked_id: id('psn', 1), ids_named: 2 },
      { linked_id: id('psn', 2), ids_named: 2 },
    ]);
    expect(await db.rows('SELECT person_id, parcels FROM people ORDER BY person_id')).toEqual([
      { person_id: id('psn', 1), parcels: 2 },
      { person_id: id('psn', 2), parcels: 1 },
    ]);
    expect(await db.rows('SELECT org_id, kind, parcels FROM orgs')).toEqual([{ org_id: id('org', 1), kind: 'company', parcels: 1 }]);
    expect(await db.rows('SELECT group_id, members, parcels FROM owner_group_holdings')).toEqual([
      { group_id: id('org', 1), members: 3, parcels: 3 },
    ]);
  });

  it('do not propose one ruled out, nor a shared mail drop', async () => {
    await write(dir, {
      people: [person(1, 'Jane Doe')],
      nameLinks: [link('DOE JANE', '3705 ARCTIC BLVD 99503', id('psn', 1)), link('DOE JANE', '9 ELM ST 99587', id('psn', 1), 'is_not')],
      mailDrops: [{ addressKey: '3705 ARCTIC BLVD 99503', ...REVIEW, note: 'mailbox store' }],
    });
    await loadNames(db, dir);
    await db.appendRows(propertyParcels, [
      parcel('1', 'DOE JANE', '3705 ARCTIC BLVD', '99503'),
      parcel('2', 'ROE RICHARD', '3705 ARCTIC BLVD', '99503'),
      parcel('3', 'DOE JANE', '9 ELM ST'),
    ]);
    const all = await proposals(db, { all: true, limit: 50 });
    expect(all.map((p) => [p.name_key, p.address_key, p.rule])).toEqual([
      ['DOE JANE', '9 ELM ST 99587', 'new'],
      ['RICHARD ROE', '3705 ARCTIC BLVD 99503', 'new'],
    ]);
  });
});

describe('people and organizations the State has on file', () => {
  it('have the name it gives until a reviewer gives another, also once it no longer lists them', async () => {
    await db.run(`INSERT INTO state_voters (voter_id, first_name, middle_name, last_name, list_date) VALUES
      ('7', 'JANE', 'ANN', 'MCDOE', '2026-04-08'), ('8', 'BOB', NULL, 'ROE', '2026-04-08'), ('9', 'NOT', NULL, 'NAMED', '2026-04-08')`);
    await db.run(`INSERT INTO state_entities (entity_number, legal_name, entity_type, scrape_date) VALUES ('66426F', 'Birch, LLC', 'Limited Liability Company', '2026-01-01')`);
    await write(dir, {
      people: [
        { personId: 'psnvoter7', name: '', ...REVIEW, note: 'mailing address' },
        { personId: 'psnvoter8', name: 'Bobby Roe', ...REVIEW },
      ],
      orgs: [{ orgId: 'orgstate66426F', kind: '', name: '', ...REVIEW, note: 'mailing address' }],
      nameLinks: [link('ANN JANE MCDOE', '', 'psnvoter7'), link('BIRCH LLC', '', 'orgstate66426F')],
    });
    await loadNames(db, dir);
    expect(await db.rows('SELECT linked_id, kind, name FROM linked_names ORDER BY 1')).toEqual([
      { linked_id: 'orgstate66426F', kind: 'company', name: 'Birch, LLC' },
      { linked_id: 'psnvoter7', kind: 'person', name: 'Jane Ann McDoe' },
      { linked_id: 'psnvoter8', kind: 'person', name: 'Bobby Roe' },
    ]);
    expect(await db.rows('SELECT * FROM org_filings')).toEqual([{ org_id: 'orgstate66426F', entity_number: '66426F' }]);
  });
});

describe('links by rule', () => {
  /** A voter: id, first, middle and last name, residence, and a mailing address if it is another. */
  const voter = (id: string, first: string, middle: string | null, last: string, residence: string, mailing = residence) => ({
    voterId: id, firstName: first, middleName: middle, lastName: last,
    residenceAddress: residence, residenceZip: '99587', mailingAddress1: mailing, mailingZip: '99587', listDate: '2026-04-08',
  });
  const filing = (entityNumber: string, legalName: string) => ({ entityNumber, legalName, entityType: 'Limited Liability Company', scrapeDate: '2026-01-01' });

  it('make a name the one voter it can be at an address where they live or get mail', async () => {
    await db.appendRows(stateVoters, [voter('1', 'Jane', 'Ann', 'Doe', '1 ELM ST', 'PO BOX 5'), voter('2', 'Jane', 'Beth', 'Doe', '2 OAK ST')]);
    await db.appendRows(propertyParcels, [
      parcel('1', 'DOE JANE', '1 ELM STREET'),
      parcel('2', 'DOE JANE A', 'PO BOX 5'),
      parcel('3', 'DOE JANE', '9 FAR RD'),
      parcel('4', 'DOE JANE C', '1 ELM ST'),
      parcel('5', 'DOE JANE & JOHN', '1 ELM ST'),
    ]);
    await loadNames(db, dir);
    const linked = { status: 'linked', rule: 'one_voter', linked_ids: ['psnvoter1'] };
    expect(await statusOf('property_parcels', '1')).toMatchObject(linked);
    expect(await statusOf('property_parcels', '2')).toMatchObject(linked);
    // Another address, another middle initial and nobody of the name are left to a reviewer.
    for (const other of ['3', '4']) expect(await statusOf('property_parcels', other)).toMatchObject({ status: 'unlinked', rule: null });
    expect(await db.rows('SELECT person_id, name, parcels FROM people')).toEqual([{ person_id: 'psnvoter1', name: 'Jane Ann Doe', parcels: 3 }]);
  });

  it('leave two voters it could be and a mail drop, and match a confidential voter by mailing address alone', async () => {
    await db.appendRows(stateVoters, [
      voter('1', 'John', 'A', 'Roe', '1 ELM ST'),
      voter('2', 'John', 'B', 'Roe', '1 ELM ST'),
      voter('3', 'Ann', null, 'Poe', 'PRIVATE', 'PO BOX 7'),
      voter('4', 'Bea', 'C', 'Moe', 'PRIVATE', 'PO BOX 8'),
      voter('5', 'Bea', 'D', 'Moe', '8 ELM ST', 'PO BOX 8'),
      voter('6', 'Sam', null, 'Zoe', '6 ELM ST', '3705 ARCTIC BLVD'),
    ]);
    await db.appendRows(propertyParcels, [
      parcel('1', 'ROE JOHN', '1 ELM ST'),
      parcel('2', 'ROE JOHN B', '1 ELM ST'),
      parcel('3', 'POE ANN', 'PO BOX 7'),
      parcel('4', 'MOE BEA', 'PO BOX 8'),
      parcel('5', 'ZOE SAM', '3705 ARCTIC BLVD'),
    ]);
    await write(dir, { mailDrops: [{ addressKey: '3705 ARCTIC BLVD 99587', ...REVIEW }] });
    await loadNames(db, dir);
    expect(await db.rows('SELECT record_key, linked_id FROM name_links ORDER BY 1')).toEqual([
      { record_key: '2', linked_id: 'psnvoter2' },
      { record_key: '3', linked_id: 'psnvoter3' },
    ]);
  });

  it('make a name that lists several the voter each is, and keep whom it did not find', async () => {
    await db.appendRows(stateVoters, [
      voter('1', 'Jane', 'Ann', 'Doe', '1 ELM ST'),
      voter('2', 'John', 'B', 'Doe', '1 ELM ST'),
      voter('3', 'Kim', null, 'Lee', '1 ELM ST'),
      voter('4', 'Alexandria', 'Marie', 'Roe', '2 ELM ST'),
      voter('5', 'Bartholomew', null, 'Roe', '2 ELM ST'),
      voter('6', 'Ann', null, 'Poe', '3 ELM ST'),
      voter('7', 'Sam', 'A', 'Poe', '3 ELM ST'),
      voter('8', 'Sam', 'B', 'Poe', '3 ELM ST'),
    ]);
    await db.appendRows(propertyParcels, [
      parcel('1', 'DOE JANE A & JOHN', '1 ELM ST'),
      parcel('2', 'DOE JANE 50% & LEE KIM 50%', '1 ELM ST'),
      parcel('3', 'DOE JANE & JOHN & BOB', '1 ELM ST'),
      // Cut at 30 characters.
      parcel('4', 'ROE BARTHOLOMEW & ALEXANDRIA M', '2 ELM ST'),
      parcel('5', 'ROE  BARTHOLOMEW  & ALEXANDRIA', '2 ELM ST'),
      parcel('6', 'ROE   BARTHOLOMEW   & ALEXANDR', '2 ELM ST'),
      parcel('7', 'POE ANN & SAM', '3 ELM ST'),
      parcel('8', 'DOE JANE & JOHN', '9 FAR RD'),
      parcel('9', 'DOE JANE & JOHN TRUST', '1 ELM ST'),
    ]);
    await loadNames(db, dir);
    const found = "SELECT record_key, rule, linked_ids AS ids, unlinked_people AS unknown FROM name_mentions_resolved WHERE role = 'owner' AND status = 'linked' ORDER BY 1";
    expect(await db.rows(found)).toEqual([
      { record_key: '1', rule: 'each_voter', ids: ['psnvoter1', 'psnvoter2'], unknown: null },
      { record_key: '2', rule: 'each_voter', ids: ['psnvoter1', 'psnvoter3'], unknown: null },
      { record_key: '3', rule: 'each_voter', ids: ['psnvoter1', 'psnvoter2'], unknown: ['BOB'] },
      ...['4', '5', '6'].map((record_key) => ({ record_key, rule: 'each_voter', ids: ['psnvoter4', 'psnvoter5'], unknown: null })),
      { record_key: '7', rule: 'each_voter', ids: ['psnvoter6'], unknown: ['SAM'] },
    ]);
    // A reviewer rules out one: the other stays.
    await write(dir, { nameLinks: [link('A DOE JANE JOHN', '1 ELM ST 99587', 'psnvoter2', 'is_not')] });
    await loadNames(db, dir);
    expect((await db.rows(found))[0]).toEqual({ record_key: '1', rule: 'each_voter', ids: ['psnvoter1'], unknown: ['JOHN'] });
  });

  it('see past the wrong street type, a nickname and a missing suffix, while only one voter fits', async () => {
    const junior = (id: string, suffixName: string | null, residence: string) => ({ ...voter(id, 'John', null, 'Roe', residence), suffixName });
    await db.appendRows(stateVoters, [
      { ...voter('1', 'Benjamin', null, 'Doe', '1 RYA ST'), suffixName: null },
      { ...voter('2', 'Ann', null, 'Doe', '1 RYA CIR'), suffixName: null },
      { ...voter('3', 'Ann', null, 'Doe', '1 RYA RD'), suffixName: null },
      junior('4', 'JR', '4 ELM ST'),
      junior('5', 'JR', '5 ELM ST'),
      junior('6', 'SR', '5 ELM ST'),
      { ...voter('7', 'Robert', null, 'Poe', '7 ELM ST'), suffixName: null },
      { ...voter('8', 'Bob', null, 'Poe', '7 ELM ST'), suffixName: null },
      junior('9', null, '9 ELM ST'),
    ]);
    await db.appendRows(propertyParcels, [
      parcel('1', 'DOE BEN', '1 RYA ROAD'),
      // As written, before another type.
      parcel('2', 'DOE ANN', '1 RYA ROAD'),
      parcel('3', 'DOE ANN', '1 RYA ST'),
      parcel('4', 'ROE JOHN', '4 ELM ST'),
      parcel('5', 'ROE JOHN', '5 ELM ST'),
      parcel('6', 'ROE JOHN SR', '5 ELM ST'),
      parcel('7', 'POE BOB', '7 ELM ST'),
      parcel('8', 'ROE JOHN SR', '4 ELM ST'),
      parcel('9', 'ROE JOHN JR', '9 ELM ST'),
    ]);
    await loadNames(db, dir);
    expect(await db.rows("SELECT record_key AS parcel, linked_id AS id FROM name_links WHERE role = 'owner' ORDER BY 1")).toEqual([
      { parcel: '1', id: 'psnvoter1' },
      { parcel: '2', id: 'psnvoter3' },
      { parcel: '4', id: 'psnvoter4' },
      { parcel: '6', id: 'psnvoter6' },
      { parcel: '7', id: 'psnvoter8' },
      { parcel: '9', id: 'psnvoter9' },
    ]);
  });

  it('make a registrant the owner of the parcel they name, or trade as at the State', async () => {
    await db.appendRows(stateVoters, [voter('1', 'Jane', 'Ann', 'Doe', '1 ELM ST'), voter('2', 'Ann', null, 'Poe', '2 ELM ST'), voter('3', 'Sam', null, 'Zoe', '3 ELM ST')]);
    await db.appendRows(propertyParcels, [parcel('1', 'DOE JANE', '1 ELM ST'), parcel('2', 'POE ANN', '2 ELM ST'), parcel('3', 'ZOE SAM', '3 ELM ST')]);
    await db.appendRows(stateBusinessLicenses, [
      stateLicense('1', 'Ann Poe', 'Moose House', 'PO BOX 1'),
      stateLicense('2', 'Ann Poe', 'Cozy Cabin', 'PO BOX 1'),
      stateLicense('3', 'Ann Poe', 'True North', 'PO BOX 1'),
      stateLicense('4', 'Bob Roe', 'True North', 'PO BOX 2'),
    ]);
    const registered = (n: number, businessName: string, parcelId: string) => ({
      cityviewLicenseId: n, scrapeDate: '2026-12-01', licenseId: `LC${n}`, businessName, licenseType: 'Short-Term Rentals', status: 'Active', description: null,
      locations: [{ label: 'Property', value: parcelId, link: null }],
      issuances: [{ type: 'STR Certificate', issued_date: '2026-05-04', expires_date: '2027-04-30', status: 'Active', number: `STR${n}` }],
      submittals: [],
    });
    await db.appendRows(muniLicensePageReads, [
      registered(1, 'Jane Doe Rentals', '1'),
      registered(2, 'Moose House', '2'),
      // Another owner registered the same trade name.
      registered(3, 'Cozy Cabin', '2'),
      registered(4, 'Cozy Cabin', '3'),
      // Two licensees at the State trade under it.
      registered(5, 'True North', '2'),
    ]);
    await loadNames(db, dir);
    expect(await db.rows("SELECT record_key, rule, linked_id FROM name_links WHERE role = 'registrant' ORDER BY 1")).toEqual([
      { record_key: 'STR1', rule: 'owner_registered', linked_id: 'psnvoter1' },
      { record_key: 'STR2', rule: 'owner_registered', linked_id: 'psnvoter2' },
    ]);
  });

  it('link one voter for a deed that names them and someone else, and not for one that names them twice', async () => {
    await db.appendRows(stateVoters, [
      { ...voter('1', 'John', 'A', 'Roe', '1 ELM ST'), suffixName: 'JR' },
      voter('2', 'Ann', 'Lee', 'Poe', '2 ELM ST'),
    ]);
    await db.appendRows(stateEntities, [filing('10', 'Birch LLC'), filing('20', 'Smith & Jones LLC')]);
    await db.appendRows(propertyParcels, [
      parcel('1', 'ROE JOHN A JR', '1 ELM ST'),
      parcel('2', 'ROE JOHN JR 50% & ROE JOHN 50%', '1 ELM ST'),
      parcel('3', 'ROE JOHN', '1 ELM ST'),
      parcel('4', 'POE ANN & LEE', '2 ELM ST'),
      parcel('5', 'POE ANN &', '2 ELM ST'),
      parcel('6', 'BIRCH LLC %50 & OAK LLC %50', 'PO BOX 1'),
      parcel('7', 'SMITH & JONES LLC', 'PO BOX 1'),
    ]);
    await loadNames(db, dir);
    expect(await db.rows('SELECT record_key, linked_id FROM name_links ORDER BY 1')).toEqual([
      { record_key: '1', linked_id: 'psnvoter1' },
      { record_key: '3', linked_id: 'psnvoter1' },
      { record_key: '4', linked_id: 'psnvoter2' },
      { record_key: '5', linked_id: 'psnvoter2' },
      { record_key: '7', linked_id: 'orgstate20' },
    ]);
  });

  it('make a name the one company at the State that has it, wherever it gets mail', async () => {
    await db.appendRows(stateEntities, [filing('10', 'Birch Homes, LLC'), filing('20', 'Spruce LLC'), filing('21', 'SPRUCE, LLC'), filing('30', 'Far Away LLC')]);
    await db.appendRows(propertyParcels, [parcel('1', 'BIRCH HOMES LLC', 'PO BOX 1'), parcel('2', 'SPRUCE LLC', 'PO BOX 1')]);
    await db.appendRows(stateBusinessLicenses, [stateLicense('8', 'Birch Homes LLC', 'Birch', 'PO BOX 99'), stateLicense('9', 'FAR AWAY LLC', 'Far', 'PO BOX 1')]);
    await loadNames(db, dir);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ rule: 'one_filing', linked_ids: ['orgstate10'] });
    expect(await statusOf('state_business_licenses', '8', 'licensee')).toMatchObject({ rule: 'one_filing', linked_ids: ['orgstate10'] });
    // Two companies have the one name; the other is known only from its State license.
    expect(await statusOf('property_parcels', '2')).toMatchObject({ status: 'unlinked' });
    expect(await statusOf('state_business_licenses', '9', 'licensee')).toMatchObject({ status: 'unlinked' });
  });

  it('give way to a reviewer, who links it to another, rules it out or sets it aside, and are made afresh by each load', async () => {
    await db.appendRows(stateVoters, [voter('1', 'Jane', null, 'Doe', '1 ELM ST')]);
    await db.appendRows(stateEntities, [filing('10', 'Birch LLC'), filing('20', 'Spruce LLC')]);
    await db.appendRows(propertyParcels, [parcel('1', 'DOE JANE', '1 ELM ST'), parcel('2', 'BIRCH LLC', 'PO BOX 1'), parcel('3', 'SPRUCE LLC', 'PO BOX 1')]);
    await loadNames(db, dir);
    expect(await db.count('SELECT count(*) FROM name_links')).toBe(3);
    await write(dir, {
      orgs: [trust(1, 'Birch Trust')],
      nameLinks: [link('DOE JANE', '1 ELM ST 99587', 'psnvoter1', 'is_not'), link('BIRCH LLC', '', id('org', 1))],
      ignoredNames: [{ nameKey: 'LLC SPRUCE', ...REVIEW }],
    });
    await loadNames(db, dir);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'unlinked', linked_ids: null });
    expect(await statusOf('property_parcels', '2')).toMatchObject({ rule: 'reviewed_name', linked_ids: [id('org', 1)] });
    expect(await statusOf('property_parcels', '3')).toMatchObject({ status: 'ignored', linked_ids: null });
    expect(await db.count('SELECT count(*) FROM derived_name_links')).toBe(0);
  });
});

describe('owner groups', () => {
  it('join people and organizations by member_of and trustee_of, not manages_for', async () => {
    await write(dir, {
      people: [person(1, 'Patrick Doran')],
      orgs: [company(2, 'Triple D, LLC'), trust(3, 'Doran trust'), company(4, 'A manager')],
      orgRelations: [
        relation(id('psn', 1), 'member_of', id('org', 2)),
        relation(id('psn', 1), 'trustee_of', id('org', 3)),
        relation(id('org', 4), 'manages_for', id('org', 2)),
      ],
    });
    await loadNames(db, dir);
    expect(await db.rows('SELECT linked_id, group_id FROM owner_groups ORDER BY linked_id')).toEqual([
      { linked_id: id('org', 2), group_id: id('org', 2) },
      { linked_id: id('org', 3), group_id: id('org', 2) },
      { linked_id: id('org', 4), group_id: id('org', 4) },
      { linked_id: id('psn', 1), group_id: id('org', 2) },
    ]);
  });
});

describe('loadNames', () => {
  it('leaves the tables as they were when the files have a problem', async () => {
    await write(dir, { orgs: [company(1, 'A')] });
    await loadNames(db, dir);
    const path = join(dir, 'name_links.csv');
    await writeFile(path, `${await readFile(path, 'utf8')}X,,${id('org', 99)},is,,,2026-12-14,test,\n`);
    await expect(loadNames(db, dir)).rejects.toBeInstanceOf(NameFilesError);
    expect(await db.count('SELECT count(*) FROM curated_orgs')).toBe(1);
    expect(await db.count('SELECT count(*) FROM curated_name_links')).toBe(0);
    expect(await db.count('SELECT count(*) FROM curated_name_load_runs')).toBe(1);
  });
});
