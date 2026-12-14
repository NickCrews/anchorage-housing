/**
 * Loading the files and resolving mentions through them, against a database
 * with a few parcels and state licenses. No network.
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import { propertyParcels, stateBusinessLicenses } from '@anchorage-housing/db/schema';

import { appendDecisions, appendMailDrops, appendEntities, appendRelations, initFiles, type Decision } from '../src/files.ts';
import { loadEntities, EntityFilesError } from '../src/load.ts';
import { proposals } from '../src/review.ts';

let dir: string;
let db: Database;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-linking-'));
  db = await connect(join(dir, 'db.duckdb'));
  await initFiles(dir);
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
    licenseNumber, owners, businessName, status: 'Active', issueDate: null, renewDate: null, expireDate: null,
    physicalLine1: null, physicalLine2: null, physicalCity: null, physicalState: null, physicalZip: null, physicalCountry: null,
    mailingLine1, mailingLine2: null, mailingCity: 'Girdwood', mailingState: 'AK', mailingZip: '99587', mailingCountry: 'UNITED STATES',
    communityName: null, lat: null, lng: null, scrapeDate: '2026-12-14',
  };
}

function decision(nameKey: string, addressKey: string, entityId: string, verdict: Decision['verdict'] = 'is'): Decision {
  return { decidedOn: '2026-12-14', decidedBy: 'test', nameKey, addressKey, verdict, entityId, exampleName: '', exampleAddress: '', note: '' };
}

async function statusOf(source: string, recordKey: string, role = 'owner') {
  const [row] = await db.rows<{ status: string; entity_ids: string[] | null; conflict_entity_ids: string[] | null; name_key: string; address_key: string }>(
    'SELECT status, entity_ids, conflict_entity_ids, name_key, address_key FROM entity_mentions_resolved WHERE source = ? AND record_key = ? AND role = ?',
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
    const inline = await db.rows('SELECT record_key, name_key, address_key FROM entity_mentions ORDER BY record_key');
    db.close();
    db = await connect(join(dir, 'db.duckdb'));
    expect(await db.count('SELECT count(*) FROM derived_name_keys')).toBe(6);
    expect(await db.count('SELECT count(*) FROM derived_address_keys')).toBe(5);
    expect(await db.rows('SELECT record_key, name_key, address_key FROM entity_mentions ORDER BY record_key')).toEqual(inline);
  });
});

describe('decisions', () => {
  it('link every mention with a decided key, including ones that arrive later', async () => {
    await appendEntities(dir, [{ entityId: 'E000001', kind: 'company', name: 'Triple D, LLC', note: '' }]);
    await appendDecisions(dir, [decision('D LLC TRIPLE', 'PO BOX 1064 99587', 'E000001')]);
    await loadEntities(db, dir);
    await db.appendRows(propertyParcels, [parcel('1', 'TRIPLE D LLC', 'PO BOX 1064'), parcel('3', 'TRIPLE D LLC', '150 DORAN LN')]);
    await db.appendRows(stateBusinessLicenses, [stateLicense('9', 'TRIPLE D, LLC', 'Alyeska Hideaway', 'P.O. Box 1064')]);

    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', entity_ids: ['E000001'] });
    expect(await statusOf('state_business_licenses', '9', 'licensee')).toMatchObject({ status: 'linked', entity_ids: ['E000001'] });
    // Another address is another key, and is proposed rather than linked.
    expect(await statusOf('property_parcels', '3')).toMatchObject({ status: 'unlinked', entity_ids: null });
    const all = await proposals(db, { all: true, limit: 50 });
    expect(all.filter((p) => p.name_key === 'D LLC TRIPLE')).toMatchObject([
      { address_key: '150 DORAN LN 99587', rule: 'same_name', entity_id: 'E000001' },
    ]);
    // The trade name at the decided address is proposed for the entity, sharing no word with it.
    expect(all.filter((p) => p.name_key === 'ALYESKA HIDEAWAY')).toMatchObject([
      { rule: 'same_address', entity_id: 'E000001', shares_word: false },
    ]);
  });

  it('prefer a decision about the name at an address over one about the name anywhere', async () => {
    await appendEntities(dir, [
      { entityId: 'E000001', kind: 'person', name: 'John Smith of Girdwood', note: '' },
      { entityId: 'E000002', kind: 'person', name: 'John Smith of Eagle River', note: '' },
    ]);
    await appendDecisions(dir, [
      decision('JOHN SMITH', '', 'E000001'),
      decision('JOHN SMITH', '1 RIVER RD 99587', 'E000002'),
      decision('JOHN SMITH', '2 LAKE RD 99587', 'E000001', 'is_not'),
    ]);
    await loadEntities(db, dir);
    await db.appendRows(propertyParcels, [
      parcel('1', 'SMITH JOHN', 'PO BOX 1'),
      parcel('2', 'SMITH JOHN', '1 RIVER RD'),
      parcel('3', 'SMITH JOHN', '2 LAKE RD'),
    ]);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', entity_ids: ['E000001'] });
    expect(await statusOf('property_parcels', '2')).toMatchObject({ status: 'linked', entity_ids: ['E000002'] });
    // The rejection at the address cancels the name-wide link there.
    expect(await statusOf('property_parcels', '3')).toMatchObject({ status: 'unlinked' });
  });

  it('follow the latest decision, report conflicts, and set aside keys that name no entity', async () => {
    await appendEntities(dir, [
      { entityId: 'E000001', kind: 'company', name: 'A', note: '' },
      { entityId: 'E000002', kind: 'company', name: 'B', note: '' },
    ]);
    await appendDecisions(dir, [
      decision('ACME LLC', '', 'E000001'),
      decision('ACME LLC', '', 'E000001', 'is_not'),
      decision('ACME LLC', '', 'E000002'),
      decision('BETA LLC', '', 'E000001'),
      decision('BETA LLC', '', 'E000002'),
      decision('NONE', '', 'E000000'),
    ]);
    await loadEntities(db, dir);
    await db.appendRows(propertyParcels, [parcel('1', 'ACME LLC', 'PO BOX 1'), parcel('2', 'BETA LLC', 'PO BOX 2'), parcel('3', 'None', 'PO BOX 3')]);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', entity_ids: ['E000002'] });
    expect(await statusOf('property_parcels', '2')).toMatchObject({ status: 'conflict', entity_ids: null, conflict_entity_ids: ['E000001', 'E000002'] });
    expect(await statusOf('property_parcels', '3')).toMatchObject({ status: 'not_an_entity', entity_ids: null });
  });

  it('link a name that lists several entities to each, and count a shared parcel once per group', async () => {
    await appendEntities(dir, [
      { entityId: 'E000001', kind: 'person', name: 'John Smith', note: '' },
      { entityId: 'E000002', kind: 'person', name: 'Jane Smith', note: '' },
      { entityId: 'E000003', kind: 'company', name: 'Smith Rentals LLC', note: '' },
    ]);
    await appendDecisions(dir, [
      decision('JANE JOHN SMITH', '', 'E000001', 'includes'),
      decision('JANE JOHN SMITH', '', 'E000002', 'includes'),
      decision('JOHN SMITH', '', 'E000001'),
      decision('LLC RENTALS SMITH', '', 'E000003'),
      // 'is' beside 'includes' at the same level is a conflict.
      decision('DOE JANE JOHN', '', 'E000001', 'includes'),
      decision('DOE JANE JOHN', '', 'E000002'),
    ]);
    await appendRelations(dir, [
      { decidedOn: '2026-12-14', decidedBy: 'test', entityId: 'E000001', relation: 'member_of', otherEntityId: 'E000003', verdict: 'is', note: '' },
      { decidedOn: '2026-12-14', decidedBy: 'test', entityId: 'E000002', relation: 'member_of', otherEntityId: 'E000003', verdict: 'is', note: '' },
    ]);
    await loadEntities(db, dir);
    await db.appendRows(propertyParcels, [
      parcel('1', 'SMITH JOHN & JANE', 'PO BOX 1'),
      parcel('2', 'SMITH JOHN', 'PO BOX 1'),
      parcel('3', 'SMITH RENTALS LLC', 'PO BOX 1'),
      parcel('4', 'DOE JOHN & JANE', 'PO BOX 2'),
    ]);

    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', entity_ids: ['E000001', 'E000002'] });
    expect(await statusOf('property_parcels', '4')).toMatchObject({ status: 'conflict', conflict_entity_ids: ['E000001', 'E000002'] });
    expect(await db.rows("SELECT entity_id, entities_named FROM entity_mention_links WHERE record_key = '1' ORDER BY entity_id")).toEqual([
      { entity_id: 'E000001', entities_named: 2 },
      { entity_id: 'E000002', entities_named: 2 },
    ]);
    expect(await db.rows('SELECT entity_id, parcels FROM entities ORDER BY entity_id')).toEqual([
      { entity_id: 'E000001', parcels: 2 },
      { entity_id: 'E000002', parcels: 1 },
      { entity_id: 'E000003', parcels: 1 },
    ]);
    expect(await db.rows('SELECT group_id, entities, parcels FROM entity_group_holdings')).toEqual([
      { group_id: 'E000001', entities: 3, parcels: 3 },
    ]);
  });

  it('do not propose a rejected entity or a shared mail drop', async () => {
    await appendEntities(dir, [{ entityId: 'E000001', kind: 'person', name: 'Jane Doe', note: '' }]);
    await appendDecisions(dir, [decision('DOE JANE', '3705 ARCTIC BLVD 99503', 'E000001'), decision('DOE JANE', '9 ELM ST 99587', 'E000001', 'is_not')]);
    await appendMailDrops(dir, [{ addressKey: '3705 ARCTIC BLVD 99503', decidedOn: '2026-12-14', decidedBy: 'test', note: 'mailbox store' }]);
    await loadEntities(db, dir);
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

describe('entity groups', () => {
  it('join entities by member_of and trustee_of, not manages_for', async () => {
    await appendEntities(dir, [
      { entityId: 'E000001', kind: 'person', name: 'Patrick Doran', note: '' },
      { entityId: 'E000002', kind: 'company', name: 'Triple D, LLC', note: '' },
      { entityId: 'E000003', kind: 'trust', name: 'Doran trust', note: '' },
      { entityId: 'E000004', kind: 'company', name: 'A manager', note: '' },
    ]);
    const relation = (entityId: string, rel: 'member_of' | 'trustee_of' | 'manages_for', otherEntityId: string) => ({
      decidedOn: '2026-12-14', decidedBy: 'test', entityId, relation: rel, otherEntityId, verdict: 'is' as const, note: '',
    });
    await appendRelations(dir, [
      relation('E000001', 'member_of', 'E000002'),
      relation('E000001', 'trustee_of', 'E000003'),
      relation('E000004', 'manages_for', 'E000001'),
    ]);
    await loadEntities(db, dir);
    expect(await db.rows('SELECT entity_id, group_id FROM entity_groups ORDER BY entity_id')).toEqual([
      { entity_id: 'E000000', group_id: 'E000000' },
      { entity_id: 'E000001', group_id: 'E000001' },
      { entity_id: 'E000002', group_id: 'E000001' },
      { entity_id: 'E000003', group_id: 'E000001' },
      { entity_id: 'E000004', group_id: 'E000004' },
    ]);
  });
});

describe('loadEntities', () => {
  it('refuses includes for the not-an-entity id', async () => {
    await appendDecisions(dir, [decision('AIRBNB', '', 'E000000', 'includes')]);
    await expect(loadEntities(db, dir)).rejects.toThrow(/E000000 is not an entity a name can include/);
  });

  it('leaves the tables as they were when the files have a problem', async () => {
    await appendEntities(dir, [{ entityId: 'E000001', kind: 'company', name: 'A', note: '' }]);
    await loadEntities(db, dir);
    const path = join(dir, 'decisions.csv');
    await writeFile(path, `${await readFile(path, 'utf8')}2026-12-14,test,X,,is,E000099,,,\n`);
    await expect(loadEntities(db, dir)).rejects.toBeInstanceOf(EntityFilesError);
    expect(await db.count('SELECT count(*) FROM curated_entities')).toBe(2);
    expect(await db.count('SELECT count(*) FROM curated_entity_decisions')).toBe(0);
    expect(await db.count('SELECT count(*) FROM curated_load_runs')).toBe(1);
  });
});
