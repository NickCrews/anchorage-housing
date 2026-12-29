import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { checkFiles, initFiles, readFiles, writeFacts, type DwellingFiles } from '../src/files.ts';

const temporary: string[] = [];
afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

const PARCEL = '00100100000';
const empty = (): DwellingFiles => ({
  listingDwellings: [],
  registrationDwellings: [],
  listingRegistrations: [],
  dwellings: [],
  listingCampsites: [],
  lodgings: [],
  lodgingDecisions: [],
});
const by = { decidedOn: '2026-12-19', decidedBy: 'nick', note: '' };

describe('checkFiles', () => {
  it('accepts a listing of several dwellings, and one with a registration and ones ruled out', () => {
    const files = empty();
    files.listingDwellings.push({ ...by, listingId: '11', parcelId: PARCEL, unit: 'A' }, { ...by, listingId: '11', parcelId: PARCEL, unit: 'B' });
    files.registrationDwellings.push({ ...by, registrationId: 'STR1', parcelId: PARCEL, unit: '' });
    files.listingRegistrations.push(
      { ...by, listingId: '11', registrationId: 'STR1', verdict: 'is' },
      { ...by, listingId: '11', registrationId: 'STR2', verdict: 'is_not' },
    );
    files.dwellings.push({ ...by, parcelId: PARCEL, unit: '' });
    expect(checkFiles(files)).toEqual([]);
  });

  it('reports bad values, repeated facts and a second covering registration', () => {
    const files = empty();
    files.listingDwellings.push({ ...by, listingId: 'x', parcelId: '1', unit: 'apt a' });
    files.registrationDwellings.push(
      { ...by, registrationId: '20261', parcelId: PARCEL, unit: '' },
      { ...by, registrationId: 'STR1', parcelId: PARCEL, unit: 'A' },
      { ...by, registrationId: 'STR1', parcelId: PARCEL, unit: 'B' },
    );
    files.listingRegistrations.push(
      { ...by, listingId: '11', registrationId: 'STR1', verdict: 'is' },
      { ...by, listingId: '11', registrationId: 'STR2', verdict: 'is' },
      { ...by, listingId: '12', registrationId: 'STR2', verdict: 'covers' as 'is' },
    );
    files.dwellings.push({ parcelId: PARCEL, unit: '', decidedOn: '12/19/26', decidedBy: '', note: '' });
    expect(checkFiles(files)).toEqual([
      'listing_dwellings.csv line 2: listing_id "x" is not a number',
      'listing_dwellings.csv line 2: parcel_id "1" is not 11 digits',
      'listing_dwellings.csv line 2: unit "apt a" is not capital letters, digits and spaces',
      'registration_dwellings.csv line 2: registration_id "20261" is not STR and digits',
      'registration_dwellings.csv line 4: is about the same thing as line 3',
      'listing_registrations.csv line 4: verdict "covers" is not one of is, is_not',
      'dwellings.csv line 2: decided_on "12/19/26" is not YYYY-MM-DD',
      'dwellings.csv line 2: no decided_by',
      'listing_registrations.csv line 3: listing 11 already has a registration that covers it',
    ]);
  });
});

describe('checkFiles on lodgings', () => {
  const lodging = { ...by, lodgingId: 'lodAAAAAAAAAAAAAAAAAAAAAA', name: 'Moose Hotel', lodgingKind: 'hotel', parcelId: '00100000001', evidence: 'state business license at the address' } as const;

  it('accepts a decision that names a lodging, and an is_not that names none', () => {
    const files = empty();
    files.lodgings.push(lodging);
    files.lodgingDecisions.push(
      { ...by, source: 'host', sourceId: '7', verdict: 'is', lodgingId: 'lodAAAAAAAAAAAAAAAAAAAAAA' },
      { ...by, source: 'listing', sourceId: '11', verdict: 'is_not', lodgingId: '' },
    );
    expect(checkFiles(files)).toEqual([]);
  });

  it('reports bad ids, missing evidence and unknown lodgings', () => {
    const files = empty();
    files.lodgings.push({ ...lodging, parcelId: '1', evidence: '' }, lodging, { ...lodging, lodgingId: 'L1' });
    files.lodgingDecisions.push(
      { ...by, source: 'host', sourceId: 'x', verdict: 'is', lodgingId: 'lodBBBBBBBBBBBBBBBBBBBBBB' },
      { ...by, source: 'listing', sourceId: '11', verdict: 'is_not', lodgingId: 'lodAAAAAAAAAAAAAAAAAAAAAA' },
    );
    expect(checkFiles(files)).toEqual([
      'lodgings.csv line 2: parcel_id "1" is not 11 digits',
      'lodgings.csv line 2: no evidence',
      'lodgings.csv line 3: lodging_id lodAAAAAAAAAAAAAAAAAAAAAA is used twice',
      'lodgings.csv line 4: lodging_id "L1" is not lod and 22 characters',
      'lodging_decisions.csv line 2: source_id "x" is not a number',
      'lodging_decisions.csv line 2: lodging_id "lodBBBBBBBBBBBBBBBBBBBBBB" is not in lodgings.csv',
      'lodging_decisions.csv line 3: is_not names no lodging',
    ]);
  });
});

describe('writeFacts', () => {
  it('writes sorted rows that read back', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-dwelling-files-'));
    temporary.push(dir);
    await initFiles(dir);
    const facts = [
      { ...by, listingId: '1813571234432908431', parcelId: PARCEL, unit: '', note: 'a, quoted "note"' },
      { ...by, listingId: '99', parcelId: PARCEL, unit: 'B' },
      { ...by, listingId: '99', parcelId: PARCEL, unit: 'A' },
    ];
    await writeFacts(dir, 'listingDwellings', facts);
    expect((await readFiles(dir)).listingDwellings).toEqual([facts[2], facts[1], facts[0]]);
    expect((await readFile(join(dir, 'listing_dwellings.csv'), 'utf8')).split('\n').slice(0, 2)).toEqual([
      'listing_id,parcel_id,unit,decided_on,decided_by,note',
      `99,${PARCEL},A,2026-12-19,nick,`,
    ]);
  });
});
