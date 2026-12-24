import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { appendDecisions, appendMerges, appendRegistrationMatches, checkFiles, initFiles, readFiles, type DwellingFiles } from '../src/files.ts';

const A = 'dwlAAAAAAAAAAAAAAAAAAAAAA';
const B = 'dwlBBBBBBBBBBBBBBBBBBBBBB';

const temporary: string[] = [];
afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

const empty = (): DwellingFiles => ({ dwellings: [], decisions: [], corrections: [], merges: [], lodgings: [], lodgingDecisions: [], registrationMatches: [] });
const by = { decidedOn: '2026-12-19', decidedBy: 'nick', note: '' };

describe('checkFiles', () => {
  it('accepts decisions about known dwellings', () => {
    const files = empty();
    files.dwellings.push({ dwellingId: B, createdOn: '2026-12-19', createdBy: 'nick', street: '1 A ST', unit: '', parcelId: '', note: '' });
    files.decisions.push({ ...by, source: 'listing', sourceId: '11', verdict: 'is', dwellingId: B, room: '' });
    files.corrections.push({ ...by, dwellingId: A, field: 'bedrooms', value: '3' });
    expect(checkFiles(files, new Set([A]))).toEqual([]);
  });

  it('reports bad ids, unknown dwellings, bad values and merge cycles', () => {
    const files = empty();
    files.dwellings.push({ dwellingId: 'dwl123', createdOn: '2026-12-19', createdBy: 'nick', street: '', unit: '', parcelId: '', note: '' });
    files.decisions.push({ ...by, source: 'parcel', sourceId: '1', verdict: 'covers' as 'is', dwellingId: B, room: '' });
    files.corrections.push({ ...by, dwellingId: A, field: 'bedrooms', value: 'three' });
    files.merges.push({ ...by, dwellingId: A, mergedInto: 'dwlCCCCCCCCCCCCCCCCCCCCCC' }, { ...by, dwellingId: 'dwlCCCCCCCCCCCCCCCCCCCCCC', mergedInto: A });
    expect(checkFiles(files, new Set([A, 'dwlCCCCCCCCCCCCCCCCCCCCCC']))).toEqual([
      'dwellings.csv line 2: dwelling_id "dwl123" is not dwl and 22 base64url characters',
      'dwellings.csv line 2: no street and no parcel_id',
      `decisions.csv line 2: dwelling_id ${B} is not a known dwelling`,
      'decisions.csv line 2: verdict "covers" is not one of is, is_not',
      'corrections.csv line 2: bedrooms "three" is not a whole number',
      `merges.csv: the merges form a cycle: ${A} -> dwlCCCCCCCCCCCCCCCCCCCCCC -> ${A}`,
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
    expect(checkFiles(files, new Set())).toEqual([]);
  });

  it('reports bad ids, missing evidence and unknown lodgings', () => {
    const files = empty();
    files.lodgings.push({ ...lodging, parcelId: '1', evidence: '' }, lodging, { ...lodging, lodgingId: 'L1' });
    files.lodgingDecisions.push(
      { ...by, source: 'host', sourceId: 'x', verdict: 'is', lodgingId: 'lodBBBBBBBBBBBBBBBBBBBBBB' },
      { ...by, source: 'listing', sourceId: '11', verdict: 'is_not', lodgingId: 'lodAAAAAAAAAAAAAAAAAAAAAA' },
    );
    expect(checkFiles(files, new Set())).toEqual([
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

describe('registration matches', () => {
  it('need a listing number, a registration and a verdict of is or is_not', () => {
    const files = empty();
    files.registrationMatches.push(
      { ...by, listingId: '11', registrationId: 'STR1', verdict: 'is' },
      { ...by, listingId: 'eleven', registrationId: '', verdict: 'covers' as 'is' },
    );
    expect(checkFiles(files, new Set())).toEqual([
      'registration_matches.csv line 3: listing_id "eleven" is not a number',
      'registration_matches.csv line 3: no registration_id',
      'registration_matches.csv line 3: verdict "covers" is not one of is, is_not',
    ]);
  });
});

describe('appending', () => {
  it('writes rows that read back', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-dwelling-files-'));
    temporary.push(dir);
    await initFiles(dir);
    await appendDecisions(dir, [{ ...by, source: 'registration', sourceId: 'STR1', verdict: 'is_not', dwellingId: A, room: '', note: 'a, quoted "note"' }]);
    await appendMerges(dir, [{ ...by, dwellingId: A, mergedInto: B }]);
    await appendRegistrationMatches(dir, [{ ...by, listingId: '1813571234432908431', registrationId: 'STR1', verdict: 'is' }]);
    const files = await readFiles(dir);
    expect(files.registrationMatches).toEqual([{ ...by, listingId: '1813571234432908431', registrationId: 'STR1', verdict: 'is' }]);
    expect(files.decisions[0]!.note).toBe('a, quoted "note"');
    expect(files.merges).toEqual([{ ...by, dwellingId: A, mergedInto: B }]);
    expect(await readFile(join(dir, 'merges.csv'), 'utf8')).toBe(`decided_on,decided_by,dwelling_id,merged_into,note\n2026-12-19,nick,${A},${B},\n`);
  });
});
