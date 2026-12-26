/**
 * Linking person entities to voters in the state voter list: the proposals,
 * the decisions that link, and the CLI an agent uses for both.
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { connectTest } from '@anchorage-housing/db/testDatabase';
import type { Database } from '@anchorage-housing/db/database';
import { propertyParcels, stateVoters } from '@anchorage-housing/db/schema';

import { entitiesMain } from '../src/cli.ts';
import { appendDecisions, appendEntities, initFiles } from '../src/files.ts';
import { loadEntities } from '../src/load.ts';
import { voterProposalGroups, voterProposals } from '../src/review.ts';

let dir: string;
let dbPath: string;
let db: Database;
/** Whether `db` is open: the CLI helper closes it. */
let dbOpen = false;

function parcel(parcelId: string, parcelAddress: string, ownerName: string, ownerAddress: string, ownerZip = '99587') {
  return {
    parcelId,
    parcelAddress,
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

interface VoterParts {
  voterId: string;
  first: string;
  middle?: string;
  last: string;
  residence: string;
  residenceZip?: string;
  mailing: string;
  mailingZip?: string;
}

function voter(v: VoterParts) {
  const isPrivate = v.residence === 'PRIVATE';
  return {
    voterId: v.voterId,
    un: null,
    party: 'N',
    districtPrecinct: null,
    lastName: v.last,
    firstName: v.first,
    middleName: v.middle ?? null,
    suffixName: null,
    registrationDate: '2020-01-01',
    originalRegistrationDate: null,
    districtDate: null,
    residenceAddress: v.residence,
    residenceCity: isPrivate ? null : 'GIRDWOOD',
    residenceZip: isPrivate ? null : (v.residenceZip ?? '99587'),
    mailingAddress1: v.mailing,
    mailingAddress2: null,
    mailingAddress3: null,
    mailingCity: 'GIRDWOOD',
    mailingState: 'AK',
    mailingZip: v.mailingZip ?? '99587',
    mailingCountry: null,
    gender: null,
    voteHistory: null,
    listDate: '2026-04-08',
  };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-voters-'));
  dbPath = join(dir, 'db.duckdb');
  db = await connectTest(dbPath);
  dbOpen = true;
  await initFiles(dir);
  await appendEntities(dir, [
    { entityId: 'E000001', kind: 'person', name: 'Jane A Doe', note: '' },
    { entityId: 'E000002', kind: 'person', name: 'Bob Roe', note: '' },
  ]);
  await appendDecisions(dir, [
    {
      decidedOn: '2026-12-14', decidedBy: 'test', nameKey: 'A DOE JANE', addressKey: 'PO BOX 5 99587', verdict: 'is',
      entityId: 'E000001', exampleName: '', exampleAddress: '', note: '',
    },
    {
      decidedOn: '2026-12-14', decidedBy: 'test', nameKey: 'BOB ROE', addressKey: 'PO BOX 7 99587', verdict: 'is',
      entityId: 'E000002', exampleName: '', exampleAddress: '', note: '',
    },
  ]);
  await db.appendRows(propertyParcels, [
    parcel('1', '1 ALYESKA HWY', 'DOE JANE A', 'PO BOX 5'),
    parcel('2', '5 TANADA LOOP', 'ROE BOB', 'PO BOX 7'),
  ]);
  await db.appendRows(stateVoters, [
    voter({ voterId: '1', first: 'JANE', middle: 'ANN', last: 'DOE', residence: '1  ALYESKA HWY', mailing: 'PO BOX 5' }),
    voter({ voterId: '2', first: 'JANE', middle: 'BETH', last: 'DOE', residence: '9  OTHER ST', mailing: '9 OTHER ST' }),
    voter({ voterId: '3', first: 'JANE', last: 'DOE', residence: 'PRIVATE', mailing: 'PO BOX 9' }),
    // Her first name twice: the surname must be another word of the entity's name.
    voter({ voterId: '4', first: 'JANE', last: 'JANE', residence: '4  ELM ST', mailing: '4 ELM ST' }),
    // The list writes LP for LOOP; the parcel says LOOP. A unit follows the street.
    voter({ voterId: '5', first: 'BOB', last: 'ROE', residence: '5  TANADA LP UNIT B', mailing: 'PO BOX 70' }),
  ]);
  await loadEntities(db, dir);
});

afterEach(async () => {
  if (dbOpen) db.close();
  await rm(dir, { recursive: true, force: true });
});

/** Run the entities CLI against the test files and database, closing the test's connection. */
async function cli(...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  if (dbOpen) db.close();
  dbOpen = false;
  let out = '';
  let err = '';
  const write = { out: process.stdout.write.bind(process.stdout), err: process.stderr.write.bind(process.stderr) };
  process.stdout.write = ((chunk: string) => ((out += chunk), true)) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string) => ((err += chunk), true)) as typeof process.stderr.write;
  try {
    const code = await entitiesMain(argv, { dir, db: dbPath });
    return { code, out, err };
  } finally {
    process.stdout.write = write.out;
    process.stderr.write = write.err;
  }
}

describe('voter proposals', () => {
  it('match first name and surname, and give the evidence beyond the name', async () => {
    const rows = await voterProposals(db, { limit: 10 });
    expect(rows.map((r) => [r.entity_id, r.voter_id, r.evidence, r.middle_name_agrees, r.name_matches, r.address_key])).toEqual([
      ['E000001', '1', ['mailing_is_mailing', 'owns_residence'], true, 3, '1 ALYESKA HWY 99587'],
      ['E000001', '3', [], null, 3, 'PO BOX 9 99587'],
      ['E000001', '2', [], false, 3, '9 OTHER ST 99587'],
      ['E000002', '5', ['owns_residence'], null, 1, '5 TANADA LOOP B 99587'],
    ]);
    expect((await voterProposals(db, { limit: 10, evidence: true })).map((r) => r.voter_id)).toEqual(['1', '5']);
  });

  it('group by entity with what its mentions say, and a line for apply per voter', async () => {
    const [jane] = await voterProposalGroups(db, { limit: 10, entity: 'E000001' });
    expect(jane).toMatchObject({
      entity_id: 'E000001',
      names: ['DOE JANE A'],
      mailing_addresses: ['PO BOX 5, GIRDWOOD, AK 99587'],
      owned_parcels: [{ parcel_id: '1', address: '1 ALYESKA HWY', primary_residence_exemption: false }],
      name_matches: 3,
    });
    expect(jane!.candidates[0]).toMatchObject({
      voter_id: '1',
      decision: { name_key: 'ANN DOE JANE', address_key: '1 ALYESKA HWY 99587', entity_id: 'E000001', verdict: 'is' },
    });
  });
});

describe('linking a voter', () => {
  it('voters --json prints one entity per line, each candidate with the line apply takes', async () => {
    const listed = await cli('voters', '--json', '--evidence');
    expect(listed).toMatchObject({ code: 0, err: '' });
    const groups = listed.out.trim().split('\n').map((line) => JSON.parse(line) as { entity_id: string; candidates: { decision: object }[] });
    expect(groups.map((g) => [g.entity_id, g.candidates.map((c) => c.decision)])).toEqual([
      ['E000001', [{ name_key: 'ANN DOE JANE', address_key: '1 ALYESKA HWY 99587', entity_id: 'E000001', verdict: 'is' }]],
      ['E000002', [{ name_key: 'BOB ROE', address_key: '5 TANADA LOOP B 99587', entity_id: 'E000002', verdict: 'is' }]],
    ]);
  });

  it('apply records the lines voters --json gives, with the voter as the example', async () => {
    const groups = await voterProposalGroups(db, { limit: 10, entity: 'E000001', evidence: true });
    const file = join(dir, 'decide.jsonl');
    await writeFile(file, JSON.stringify(groups[0]!.candidates[0]!.decision));
    const applied = await cli('apply', file, '--by', 'test');
    expect(applied).toMatchObject({ code: 0, err: '' });
    expect(await readFile(join(dir, 'decisions.csv'), 'utf8')).toContain(
      'test,ANN DOE JANE,1 ALYESKA HWY 99587,is,E000001,JANE ANN DOE,"1  ALYESKA HWY, GIRDWOOD, 99587"',
    );
  });

  it('is made by a decision about the voter\'s name and residence, which then matches, and ends the proposals', async () => {
    await appendDecisions(dir, [
      { decidedOn: '2026-12-15', decidedBy: 'test', nameKey: 'ANN DOE JANE', addressKey: '1 ALYESKA HWY 99587', verdict: 'is', entityId: 'E000001', exampleName: '', exampleAddress: '', note: '' },
      { decidedOn: '2026-12-15', decidedBy: 'test', nameKey: 'BOB ROE', addressKey: '5 TANADA LOOP B 99587', verdict: 'is', entityId: 'E000002', exampleName: '', exampleAddress: '', note: '' },
    ]);
    await loadEntities(db, dir);
    expect(await db.rows('SELECT entity_id, voter_id, residence_address, residence_private FROM entity_voters ORDER BY entity_id')).toEqual([
      { entity_id: 'E000001', voter_id: '1', residence_address: '1  ALYESKA HWY', residence_private: false },
      { entity_id: 'E000002', voter_id: '5', residence_address: '5  TANADA LP UNIT B', residence_private: false },
    ]);
    expect(await db.value('SELECT count(*) FROM entity_voter_proposals')).toBe('0');
    expect(await db.value('SELECT count(*) FROM entity_decisions_unmatched')).toBe('0');
  });

  it('is not made by a decision about the name alone, nor when two entities claim the key', async () => {
    await appendEntities(dir, [{ entityId: 'E000003', kind: 'person', name: 'Jane Doe', note: '' }]);
    await appendDecisions(dir, [
      { decidedOn: '2026-12-15', decidedBy: 'test', nameKey: 'DOE JANE', addressKey: '', verdict: 'is', entityId: 'E000003', exampleName: '', exampleAddress: '', note: '' },
      { decidedOn: '2026-12-15', decidedBy: 'test', nameKey: 'ANN DOE JANE', addressKey: '1 ALYESKA HWY 99587', verdict: 'is', entityId: 'E000001', exampleName: '', exampleAddress: '', note: '' },
      { decidedOn: '2026-12-15', decidedBy: 'test', nameKey: 'ANN DOE JANE', addressKey: '1 ALYESKA HWY 99587', verdict: 'is', entityId: 'E000002', exampleName: '', exampleAddress: '', note: '' },
    ]);
    await loadEntities(db, dir);
    expect(await db.value('SELECT count(*) FROM entity_voters')).toBe('0');
  });

  it('refuses keys that no mention or voter has, recording nothing', async () => {
    const before = await readFile(join(dir, 'decisions.csv'), 'utf8');
    const file = join(dir, 'decide.jsonl');
    await writeFile(
      file,
      [
        JSON.stringify({ name_key: 'ANN DOE JANE', address_key: '1 ALYESKA HWY 99587', entity_id: 'E000001' }),
        JSON.stringify({ name_key: 'ANN DOE JANE', address_key: '2 ALYESKA HWY 99587', entity_id: 'E000001' }),
      ].join('\n'),
    );
    const applied = await cli('apply', file, '--by', 'test');
    expect(applied.code).toBe(1);
    expect(applied.err).toContain('line 2');
    const decided = await cli('decide', '--name-key', 'NOBODY', '--address-key', 'PO BOX 1 99587', '--entity', 'E000001', '--by', 'test');
    expect(decided.code).toBe(1);
    expect(await readFile(join(dir, 'decisions.csv'), 'utf8')).toBe(before);
  });
});

describe('entity_places', () => {
  const decide = (nameKey: string, addressKey: string, entityId: string) => ({
    decidedOn: '2026-12-15' as const, decidedBy: 'test', nameKey, addressKey, verdict: 'is' as const, entityId, exampleName: '', exampleAddress: '', note: '',
  });
  const places = (entityId: string) =>
    db.rows(`SELECT basis, place, community_council, confidential FROM entity_places WHERE entity_id = '${entityId}' ORDER BY basis`);

  beforeEach(() => db.run(`UPDATE property_parcels SET community_council = 'Girdwood'`));

  it('gives the council of a street address, with or without a unit, and the city of a post office box', async () => {
    await appendDecisions(dir, [decide('BOB ROE', '5 TANADA LOOP B 99587', 'E000002')]);
    await loadEntities(db, dir);
    expect(await places('E000002')).toEqual([
      { basis: 'owner_mail', place: 'Girdwood, AK', community_council: null, confidential: false },
      { basis: 'voter_mail', place: 'Girdwood, AK', community_council: null, confidential: false },
      { basis: 'voter_residence', place: 'Girdwood, AK', community_council: 'Girdwood', confidential: false },
    ]);
  });

  it('gives only the city for a street that is in two councils, or in a place outside the Muni', async () => {
    await db.appendRows(propertyParcels, [{ ...parcel('3', '5 TANADA LOOP', 'X', 'PO BOX 1'), communityCouncil: 'Hillside' }]);
    await db.run(`UPDATE state_voters SET residence_city = 'HOMER' WHERE voter_id = '1'`);
    await appendDecisions(dir, [decide('BOB ROE', '5 TANADA LOOP B 99587', 'E000002'), decide('ANN DOE JANE', '1 ALYESKA HWY 99587', 'E000001')]);
    await loadEntities(db, dir);
    const residence = (rows: Record<string, unknown>[]) => rows.find((r) => r.basis === 'voter_residence');
    expect(residence(await places('E000002'))).toMatchObject({ place: 'Girdwood, AK', community_council: null });
    expect(residence(await places('E000001'))).toMatchObject({ place: 'Homer, AK', community_council: null });
  });

  it('gives a confidential voter no residence, no voter mail and no council', async () => {
    await db.run(`UPDATE property_parcels SET owner_address = '1 ALYESKA HWY' WHERE parcel_id = '1'`);
    await appendDecisions(dir, [decide('DOE JANE', 'PO BOX 9 99587', 'E000001'), decide('A DOE JANE', '1 ALYESKA HWY 99587', 'E000001')]);
    await loadEntities(db, dir);
    expect(await places('E000001')).toEqual([
      { basis: 'owner_mail', place: 'Girdwood, AK', community_council: null, confidential: false },
      { basis: 'voter_residence', place: null, community_council: null, confidential: true },
    ]);
  });
});
