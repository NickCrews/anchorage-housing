import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { appendDecisions, appendParties, checkFiles, initFiles, nextPartyId, readFiles } from '../src/files.ts';

const temporary: string[] = [];
afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function partiesDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-parties-'));
  temporary.push(dir);
  await initFiles(dir);
  return dir;
}

describe('the parties files', () => {
  it('start with the not-a-party row and no problems', async () => {
    const dir = await partiesDir();
    const files = await readFiles(dir);
    expect(files.parties.map((p) => p.partyId)).toEqual(['P000000']);
    expect(checkFiles(files)).toEqual([]);
    // A second init changes nothing.
    await initFiles(dir);
    expect((await readFiles(dir)).parties).toHaveLength(1);
  });

  it('append rows that read back the same', async () => {
    const dir = await partiesDir();
    await appendParties(dir, [{ partyId: 'P000001', kind: 'company', name: 'Triple D, LLC', note: '' }]);
    const decision = {
      decidedOn: '2026-12-14',
      decidedBy: 'claude',
      nameKey: 'D LLC TRIPLE',
      addressKey: 'PO BOX 1064 99587',
      verdict: 'is' as const,
      partyId: 'P000001',
      exampleName: 'TRIPLE D LLC',
      exampleAddress: 'PO BOX 1064, GIRDWOOD, AK 99587',
      note: 'same name, "and" address',
    };
    await appendDecisions(dir, [decision]);
    const files = await readFiles(dir);
    expect(files.decisions).toEqual([decision]);
    expect(checkFiles(files)).toEqual([]);
    expect(nextPartyId(files.parties)).toBe('P000002');
  });

  it('report each bad value with its file and line', async () => {
    const dir = await partiesDir();
    await appendParties(dir, [
      { partyId: 'P1', kind: 'company', name: 'x', note: '' },
      { partyId: 'P000002', kind: 'corporation' as never, name: ' ', note: '' },
    ]);
    await appendDecisions(dir, [
      { decidedOn: '12/14/2026', decidedBy: '', nameKey: 'X', addressKey: '', verdict: 'maybe' as never, partyId: 'P000009', exampleName: '', exampleAddress: '', note: '' },
    ]);
    const problems = checkFiles(await readFiles(dir));
    expect(problems).toEqual([
      'parties.csv line 3: party_id "P1" is not P and six digits',
      'parties.csv line 4: kind "corporation" is not one of person, people, company, trust, government, nonprofit, none',
      'parties.csv line 4: no name',
      'decisions.csv line 2: decided_on "12/14/2026" is not YYYY-MM-DD',
      'decisions.csv line 2: no decided_by',
      'decisions.csv line 2: verdict "maybe" is not is or is_not',
      'decisions.csv line 2: party_id P000009 is not in parties.csv',
    ]);
  });

  it('reject a changed header', async () => {
    const dir = await partiesDir();
    const path = join(dir, 'mail_drops.csv');
    await writeFile(path, (await readFile(path, 'utf8')).replace('note', 'why'));
    await expect(readFiles(dir)).rejects.toThrow('mail_drops.csv: header');
  });
});
