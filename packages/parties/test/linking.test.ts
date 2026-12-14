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

import { appendDecisions, appendMailDrops, appendParties, appendRelations, initFiles, type Decision } from '../src/files.ts';
import { loadParties, PartyFilesError } from '../src/load.ts';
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

function decision(nameKey: string, addressKey: string, partyId: string, verdict: 'is' | 'is_not' = 'is'): Decision {
  return { decidedOn: '2026-12-14', decidedBy: 'test', nameKey, addressKey, verdict, partyId, exampleName: '', exampleAddress: '', note: '' };
}

async function statusOf(source: string, recordKey: string, role = 'owner') {
  const [row] = await db.rows<{ status: string; party_id: string | null; conflict_party_ids: string[] | null; name_key: string; address_key: string }>(
    'SELECT status, party_id, conflict_party_ids, name_key, address_key FROM party_mentions_resolved WHERE source = ? AND record_key = ? AND role = ?',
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
    ]);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ name_key: 'D LLC TRIPLE', address_key: 'PO BOX 1064 99587' });
    expect(await statusOf('property_parcels', '2')).toMatchObject({ name_key: 'D LLC TRIPLE', address_key: 'PO BOX 1064 99587' });
    expect(await statusOf('property_parcels', '3')).toMatchObject({ name_key: 'JANE JOHN SMITH', address_key: '200 W 34TH AVE 99503 PMB 715' });
    expect(await statusOf('property_parcels', '4')).toMatchObject({ name_key: 'ELBERT HAWK SANDRA SMALL', address_key: '1 MAIN ST 99587' });

    // Computed inline above; reopening caches them, and the cached keys are the same.
    const inline = await db.rows('SELECT record_key, name_key, address_key FROM party_mentions ORDER BY record_key');
    db.close();
    db = await connect(join(dir, 'db.duckdb'));
    expect(await db.count('SELECT count(*) FROM derived_name_keys')).toBe(4);
    expect(await db.count('SELECT count(*) FROM derived_address_keys')).toBe(4);
    expect(await db.rows('SELECT record_key, name_key, address_key FROM party_mentions ORDER BY record_key')).toEqual(inline);
  });
});

describe('decisions', () => {
  it('link every mention with a decided key, including ones that arrive later', async () => {
    await appendParties(dir, [{ partyId: 'P000001', kind: 'company', name: 'Triple D, LLC', note: '' }]);
    await appendDecisions(dir, [decision('D LLC TRIPLE', 'PO BOX 1064 99587', 'P000001')]);
    await loadParties(db, dir);
    await db.appendRows(propertyParcels, [parcel('1', 'TRIPLE D LLC', 'PO BOX 1064'), parcel('3', 'TRIPLE D LLC', '150 DORAN LN')]);
    await db.appendRows(stateBusinessLicenses, [stateLicense('9', 'TRIPLE D, LLC', 'Alyeska Hideaway', 'P.O. Box 1064')]);

    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', party_id: 'P000001' });
    expect(await statusOf('state_business_licenses', '9', 'licensee')).toMatchObject({ status: 'linked', party_id: 'P000001' });
    // Another address is another key, and is proposed rather than linked.
    expect(await statusOf('property_parcels', '3')).toMatchObject({ status: 'unlinked', party_id: null });
    const all = await proposals(db, { all: true, limit: 50 });
    expect(all.filter((p) => p.name_key === 'D LLC TRIPLE')).toMatchObject([
      { address_key: '150 DORAN LN 99587', rule: 'same_name', party_id: 'P000001' },
    ]);
    // The trade name at the decided address is proposed for the party, sharing no word with it.
    expect(all.filter((p) => p.name_key === 'ALYESKA HIDEAWAY')).toMatchObject([
      { rule: 'same_address', party_id: 'P000001', shares_word: false },
    ]);
  });

  it('prefer a decision about the name at an address over one about the name anywhere', async () => {
    await appendParties(dir, [
      { partyId: 'P000001', kind: 'person', name: 'John Smith of Girdwood', note: '' },
      { partyId: 'P000002', kind: 'person', name: 'John Smith of Eagle River', note: '' },
    ]);
    await appendDecisions(dir, [
      decision('JOHN SMITH', '', 'P000001'),
      decision('JOHN SMITH', '1 RIVER RD 99587', 'P000002'),
      decision('JOHN SMITH', '2 LAKE RD 99587', 'P000001', 'is_not'),
    ]);
    await loadParties(db, dir);
    await db.appendRows(propertyParcels, [
      parcel('1', 'SMITH JOHN', 'PO BOX 1'),
      parcel('2', 'SMITH JOHN', '1 RIVER RD'),
      parcel('3', 'SMITH JOHN', '2 LAKE RD'),
    ]);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', party_id: 'P000001' });
    expect(await statusOf('property_parcels', '2')).toMatchObject({ status: 'linked', party_id: 'P000002' });
    // The rejection at the address cancels the name-wide link there.
    expect(await statusOf('property_parcels', '3')).toMatchObject({ status: 'unlinked' });
  });

  it('follow the latest decision, report conflicts, and set aside keys that name no party', async () => {
    await appendParties(dir, [
      { partyId: 'P000001', kind: 'company', name: 'A', note: '' },
      { partyId: 'P000002', kind: 'company', name: 'B', note: '' },
    ]);
    await appendDecisions(dir, [
      decision('ACME LLC', '', 'P000001'),
      decision('ACME LLC', '', 'P000001', 'is_not'),
      decision('ACME LLC', '', 'P000002'),
      decision('BETA LLC', '', 'P000001'),
      decision('BETA LLC', '', 'P000002'),
      decision('NONE', '', 'P000000'),
    ]);
    await loadParties(db, dir);
    await db.appendRows(propertyParcels, [parcel('1', 'ACME LLC', 'PO BOX 1'), parcel('2', 'BETA LLC', 'PO BOX 2'), parcel('3', 'None', 'PO BOX 3')]);
    expect(await statusOf('property_parcels', '1')).toMatchObject({ status: 'linked', party_id: 'P000002' });
    expect(await statusOf('property_parcels', '2')).toMatchObject({ status: 'conflict', party_id: null, conflict_party_ids: ['P000001', 'P000002'] });
    expect(await statusOf('property_parcels', '3')).toMatchObject({ status: 'not_a_party', party_id: null });
  });

  it('do not propose a rejected party or a shared mail drop', async () => {
    await appendParties(dir, [{ partyId: 'P000001', kind: 'person', name: 'Jane Doe', note: '' }]);
    await appendDecisions(dir, [decision('DOE JANE', '3705 ARCTIC BLVD 99503', 'P000001'), decision('DOE JANE', '9 ELM ST 99587', 'P000001', 'is_not')]);
    await appendMailDrops(dir, [{ addressKey: '3705 ARCTIC BLVD 99503', decidedOn: '2026-12-14', decidedBy: 'test', note: 'mailbox store' }]);
    await loadParties(db, dir);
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

describe('party groups', () => {
  it('join parties by member_of and trustee_of, not manages_for', async () => {
    await appendParties(dir, [
      { partyId: 'P000001', kind: 'people', name: 'Doran household', note: '' },
      { partyId: 'P000002', kind: 'company', name: 'Triple D, LLC', note: '' },
      { partyId: 'P000003', kind: 'trust', name: 'Doran trust', note: '' },
      { partyId: 'P000004', kind: 'company', name: 'A manager', note: '' },
    ]);
    const relation = (partyId: string, rel: 'member_of' | 'trustee_of' | 'manages_for', otherPartyId: string) => ({
      decidedOn: '2026-12-14', decidedBy: 'test', partyId, relation: rel, otherPartyId, verdict: 'is' as const, note: '',
    });
    await appendRelations(dir, [
      relation('P000001', 'member_of', 'P000002'),
      relation('P000001', 'trustee_of', 'P000003'),
      relation('P000004', 'manages_for', 'P000001'),
    ]);
    await loadParties(db, dir);
    expect(await db.rows('SELECT party_id, group_id FROM party_groups ORDER BY party_id')).toEqual([
      { party_id: 'P000000', group_id: 'P000000' },
      { party_id: 'P000001', group_id: 'P000001' },
      { party_id: 'P000002', group_id: 'P000001' },
      { party_id: 'P000003', group_id: 'P000001' },
      { party_id: 'P000004', group_id: 'P000004' },
    ]);
  });
});

describe('loadParties', () => {
  it('leaves the tables as they were when the files have a problem', async () => {
    await appendParties(dir, [{ partyId: 'P000001', kind: 'company', name: 'A', note: '' }]);
    await loadParties(db, dir);
    const path = join(dir, 'decisions.csv');
    await writeFile(path, `${await readFile(path, 'utf8')}2026-12-14,test,X,,is,P000099,,,\n`);
    await expect(loadParties(db, dir)).rejects.toBeInstanceOf(PartyFilesError);
    expect(await db.count('SELECT count(*) FROM curated_parties')).toBe(2);
    expect(await db.count('SELECT count(*) FROM curated_party_decisions')).toBe(0);
    expect(await db.count('SELECT count(*) FROM curated_load_runs')).toBe(1);
  });
});
