/**
 * Finding people on the state voter list: the proposals, making a person the
 * voter they are, and the CLI an agent uses for both.
 */

import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { connect } from '@anchorage-housing/db/connect';
import type { Database } from '@anchorage-housing/db/database';
import { propertyParcels, stateVoters } from '@anchorage-housing/db/schema';

import { namesMain } from '../src/cli.ts';
import { readFiles } from '../src/files.ts';
import { loadNames } from '../src/load.ts';
import { voterProposalGroups, voterProposals } from '../src/review.ts';

import { id, link, openEmpty, person, write } from './facts.ts';

const JANE = id('psn', 1);
const BOB = id('psn', 2);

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
    districtPrecinct: '09-600',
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
  ({ dir, dbPath, db } = await openEmpty());
  dbOpen = true;
  await write(dir, {
    people: [person(1, 'Jane A Doe'), person(2, 'Bob Roe')],
    nameLinks: [link('A DOE JANE', 'PO BOX 5 99587', JANE), link('BOB ROE', 'PO BOX 7 99587', BOB)],
  });
  await db.appendRows(propertyParcels, [
    parcel('1', '1 ALYESKA HWY', 'DOE JANE A', 'PO BOX 5'),
    parcel('2', '5 TANADA LOOP', 'ROE BOB', 'PO BOX 7'),
  ]);
  await db.appendRows(stateVoters, [
    voter({ voterId: '1', first: 'JANE', middle: 'ANN', last: 'DOE', residence: '1  ALYESKA HWY', mailing: 'PO BOX 5' }),
    voter({ voterId: '2', first: 'JANE', middle: 'BETH', last: 'DOE', residence: '9  OTHER ST', mailing: '9 OTHER ST' }),
    voter({ voterId: '3', first: 'JANE', last: 'DOE', residence: 'PRIVATE', mailing: 'PO BOX 9' }),
    // Her first name twice: the surname must be another word of the person's name.
    voter({ voterId: '4', first: 'JANE', last: 'JANE', residence: '4  ELM ST', mailing: '4 ELM ST' }),
    // The list writes LP for LOOP; the parcel says LOOP. A unit follows the street.
    voter({ voterId: '5', first: 'BOB', last: 'ROE', residence: '5  TANADA LP UNIT B', mailing: 'PO BOX 70' }),
  ]);
  await loadNames(db, dir);
});

afterEach(async () => {
  if (dbOpen) db.close();
  await rm(dir, { recursive: true, force: true });
});

/** Run the names CLI against the test files and database, closing the test's connection. */
async function cli(...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  if (dbOpen) db.close();
  dbOpen = false;
  let out = '';
  let err = '';
  const write = { out: process.stdout.write.bind(process.stdout), err: process.stderr.write.bind(process.stderr) };
  process.stdout.write = ((chunk: string) => ((out += chunk), true)) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string) => ((err += chunk), true)) as typeof process.stderr.write;
  try {
    const code = await namesMain(argv, { dir, db: dbPath });
    return { code, out, err };
  } finally {
    process.stdout.write = write.out;
    process.stderr.write = write.err;
  }
}

describe('voter proposals', () => {
  it('match first name and surname, and give the evidence beyond the name', async () => {
    const rows = await voterProposals(db, { limit: 10 });
    expect(rows.map((r) => [r.linked_id, r.voter_id, r.evidence, r.middle_name_agrees, r.name_matches, r.address_key])).toEqual([
      [JANE, '1', ['mailing_is_mailing', 'owns_residence'], true, 3, '1 ALYESKA HWY 99587'],
      [JANE, '3', [], null, 3, 'PO BOX 9 99587'],
      [JANE, '2', [], false, 3, '9 OTHER ST 99587'],
      [BOB, '5', ['owns_residence'], null, 1, '5 TANADA LOOP B 99587'],
    ]);
    expect((await voterProposals(db, { limit: 10, evidence: true })).map((r) => r.voter_id)).toEqual(['1', '5']);
  });

  it('group by person with what their mentions say, and a line for apply per voter', async () => {
    const [jane] = await voterProposalGroups(db, { limit: 10, personId: JANE });
    expect(jane).toMatchObject({
      linked_id: JANE,
      names: ['DOE JANE A'],
      mailing_addresses: ['PO BOX 5, GIRDWOOD, AK 99587'],
      owned_parcels: [{ parcel_id: '1', address: '1 ALYESKA HWY', primary_residence_exemption: false }],
      name_matches: 3,
    });
    expect(jane!.candidates[0]).toMatchObject({
      voter_id: '1',
      decision: { former_id: JANE, linked_id: 'psnvoter1', note: 'voter: mailing_is_mailing, owns_residence' },
    });
  });
});

describe('finding someone on the voter list', () => {
  it('voters --json gives the lines that apply takes to make each person the voter', async () => {
    const listed = await cli('voters', '--json', '--evidence');
    expect(listed).toMatchObject({ code: 0, err: '' });
    const lines = listed.out.trim().split('\n').flatMap((line) => (JSON.parse(line) as { candidates: { decision: object }[] }).candidates.map((c) => c.decision));
    expect(lines).toEqual([
      { former_id: JANE, linked_id: 'psnvoter1', note: 'voter: mailing_is_mailing, owns_residence' },
      { former_id: BOB, linked_id: 'psnvoter5', note: 'voter: owns_residence' },
    ]);
    const file = join(dir, 'found.jsonl');
    await writeFile(file, lines.map((line) => JSON.stringify(line)).join('\n'));
    expect(await cli('apply', file, '--by', 'nick')).toMatchObject({ code: 0, err: '' });

    db = await connect(dbPath);
    dbOpen = true;
    await loadNames(db, dir);
    expect(await db.rows('SELECT person_id, voter_id, residence_address, residence_private FROM person_voters ORDER BY person_id')).toEqual([
      { person_id: 'psnvoter1', voter_id: '1', residence_address: '1  ALYESKA HWY', residence_private: false },
      { person_id: 'psnvoter5', voter_id: '5', residence_address: '5  TANADA LP UNIT B', residence_private: false },
    ]);
    expect(await db.rows(`SELECT record_key, linked_id FROM name_links ORDER BY 1`)).toEqual([
      { record_key: '1', linked_id: 'psnvoter1' },
      { record_key: '2', linked_id: 'psnvoter5' },
    ]);
    expect(await db.value('SELECT count(*) FROM person_voter_proposals')).toBe('0');
    expect((await readFiles(dir)).people).toMatchObject([
      { personId: 'psnvoter1', name: '', decidedBy: 'nick', note: 'voter: mailing_is_mailing, owns_residence' },
      { personId: 'psnvoter5', name: '' },
    ]);
  });

  it('leaves out a voter ruled out for the person', async () => {
    expect(await cli('decide', '--name-key', 'ANN DOE JANE', '--address-key', '1 ALYESKA HWY 99587', '--id', JANE, '--not', '--by', 'test')).toMatchObject({ code: 0, err: '' });
    db = await connect(dbPath);
    dbOpen = true;
    await loadNames(db, dir);
    expect((await voterProposals(db, { limit: 10, personId: JANE })).map((r) => r.voter_id)).toEqual(['3', '2']);
  });
});

describe('the commands that record', () => {
  it('make someone new once for all the lines that name them', async () => {
    const file = join(dir, 'new.jsonl');
    await writeFile(file, [
      { name_key: 'A DOE JANE', address_key: '', new: { ref: 'a', kind: 'company', name: 'Doe LLC' }, verdict: 'includes' },
      { name_key: 'BOB ROE', address_key: '', new: { ref: 'a', kind: 'company', name: 'Doe LLC' }, verdict: 'includes' },
    ].map((line) => JSON.stringify(line)).join('\n'));
    expect(await cli('apply', file, '--by', 'test')).toMatchObject({ code: 0, out: '2 links, 0 merges, 1 new people and organizations\n' });
    const { orgs, nameLinks } = await readFiles(dir);
    expect(orgs).toMatchObject([{ kind: 'company', name: 'Doe LLC' }]);
    expect(nameLinks.filter((l) => l.linkedId === orgs[0]!.orgId)).toMatchObject([{ nameKey: 'A DOE JANE', exampleName: 'DOE JANE A' }, { nameKey: 'BOB ROE' }]);
  });

  it('refuse keys that no mention or voter has, and voters the State does not, recording nothing', async () => {
    const before = await readFiles(dir);
    const file = join(dir, 'links.jsonl');
    await writeFile(
      file,
      [
        JSON.stringify({ name_key: 'ANN DOE JANE', address_key: '1 ALYESKA HWY 99587', linked_id: JANE, verdict: 'is_not' }),
        JSON.stringify({ name_key: 'ANN DOE JANE', address_key: '2 ALYESKA HWY 99587', linked_id: JANE }),
      ].join('\n'),
    );
    const applied = await cli('apply', file, '--by', 'test');
    expect(applied.code).toBe(1);
    expect(applied.err).toContain('line 2');
    expect((await cli('decide', '--name-key', 'NOBODY', '--address-key', 'PO BOX 1 99587', '--id', JANE, '--by', 'test')).code).toBe(1);
    const merged = await cli('merge', JANE, 'psnvoter999', '--by', 'test');
    expect(merged).toMatchObject({ code: 1, err: 'the State has no voter or filing: psnvoter999; nothing recorded\n' });
    expect(await readFiles(dir)).toEqual(before);
  });
});

describe('linked_places', () => {
  const places = (linkedId: string) =>
    db.rows(`SELECT basis, place, community_council, confidential FROM linked_places WHERE linked_id = '${linkedId}' ORDER BY basis`);

  beforeEach(() => db.run(`UPDATE property_parcels SET community_council = 'Girdwood'`));

  it('gives the council of a street address, with or without a unit, and the city of a post office box', async () => {
    await write(dir, { nameLinks: [link('BOB ROE', '', 'psnvoter5')] });
    await db.run(`UPDATE property_parcels SET owner_address = 'PO BOX 8' WHERE parcel_id = '2'`);
    await loadNames(db, dir);
    expect(await places('psnvoter5')).toEqual([
      { basis: 'owner_mail', place: 'Girdwood, AK', community_council: null, confidential: false },
      { basis: 'voter_mail', place: 'Girdwood, AK', community_council: null, confidential: false },
      { basis: 'voter_residence', place: 'Girdwood, AK', community_council: 'Girdwood', confidential: false },
    ]);
  });

  it('gives only the city for a street that is in two councils, or in a place outside the Muni', async () => {
    await db.appendRows(propertyParcels, [{ ...parcel('3', '5 TANADA LOOP', 'X', 'PO BOX 1'), communityCouncil: 'Hillside' }]);
    await db.run(`UPDATE state_voters SET residence_city = 'HOMER' WHERE voter_id = '1'`);
    await write(dir, { nameLinks: [link('BOB ROE', '', 'psnvoter5'), link('ANN DOE JANE', '', 'psnvoter1')] });
    await loadNames(db, dir);
    const residence = (rows: Record<string, unknown>[]) => rows.find((r) => r.basis === 'voter_residence');
    expect(residence(await places('psnvoter5'))).toMatchObject({ place: 'Girdwood, AK', community_council: null });
    expect(residence(await places('psnvoter1'))).toMatchObject({ place: 'Homer, AK', community_council: null });
  });

  it('gives a confidential voter their House district, no voter mail and no council', async () => {
    await db.run(`UPDATE property_parcels SET owner_address = '1 ALYESKA HWY' WHERE parcel_id = '1'`);
    await write(dir, { nameLinks: [link('A DOE JANE', '1 ALYESKA HWY 99587', 'psnvoter3')] });
    await loadNames(db, dir);
    expect(await places('psnvoter3')).toEqual([
      { basis: 'owner_mail', place: 'Girdwood, AK', community_council: null, confidential: false },
      { basis: 'voter_residence', place: 'House District 9, Anchorage', community_council: null, confidential: true },
    ]);
  });
});

describe('parcel_owner_voters', () => {
  it('says whether an owner votes at the parcel, and nothing where the list does not settle it', async () => {
    const at = (n: string, address: string) => parcel(n, address, 'ROE BOB', 'PO BOX 1');
    await db.appendRows(propertyParcels, [at('11', '5 TANADA LOOP'), at('12', '9 FAR RD'), at('13', '5 TANADA CIR'), at('14', 'TRACT A')]);
    await db.run(`UPDATE state_voters SET residence_address = '5 TANADA LP # 2' WHERE voter_id = '5'`);
    await db.run(`DELETE FROM property_parcels WHERE parcel_id IN ('1', '2')`);
    await write(dir, { nameLinks: [link('BOB ROE', '', 'psnvoter5')] });
    await loadNames(db, dir);
    const votes = () => db.rows("SELECT parcel_id, votes_here FROM parcel_owner_voters ORDER BY 1");
    expect(await votes()).toEqual([{ parcel_id: '11', votes_here: true }, { parcel_id: '12', votes_here: false }, { parcel_id: '13', votes_here: null }]);
    // Two units of one building: the list's unit is one of them, and the parcels do not say which.
    await db.appendRows(propertyParcels, [at('15', '5 TANADA LOOP')]);
    await loadNames(db, dir);
    expect((await votes()).filter((r) => ['11', '15'].includes(r.parcel_id as string))).toEqual([{ parcel_id: '11', votes_here: null }, { parcel_id: '15', votes_here: null }]);
    await db.run(`UPDATE state_voters SET residence_address = 'PRIVATE' WHERE voter_id = '5'`);
    await loadNames(db, dir);
    expect(await votes()).toEqual([]);
  });
});
