import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { appendDecisions, appendEntities, checkFiles, initFiles, nextEntityId, readFiles } from '../src/files.ts';

const temporary: string[] = [];
afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function entitiesDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-entities-'));
  temporary.push(dir);
  await initFiles(dir);
  return dir;
}

describe('the entities files', () => {
  it('start with the not-a-entity row and no problems', async () => {
    const dir = await entitiesDir();
    const files = await readFiles(dir);
    expect(files.entities.map((p) => p.entityId)).toEqual(['E000000']);
    expect(checkFiles(files)).toEqual([]);
    // A second init changes nothing.
    await initFiles(dir);
    expect((await readFiles(dir)).entities).toHaveLength(1);
  });

  it('append rows that read back the same', async () => {
    const dir = await entitiesDir();
    await appendEntities(dir, [{ entityId: 'E000001', kind: 'company', name: 'Triple D, LLC', note: '' }]);
    const decision = {
      decidedOn: '2026-12-14',
      decidedBy: 'claude',
      nameKey: 'D LLC TRIPLE',
      addressKey: 'PO BOX 1064 99587',
      verdict: 'is' as const,
      entityId: 'E000001',
      exampleName: 'TRIPLE D LLC',
      exampleAddress: 'PO BOX 1064, GIRDWOOD, AK 99587',
      note: 'same name, "and" address',
    };
    await appendDecisions(dir, [decision]);
    const files = await readFiles(dir);
    expect(files.decisions).toEqual([decision]);
    expect(checkFiles(files)).toEqual([]);
    expect(nextEntityId(files.entities)).toBe('E000002');
  });

  it('report each bad value with its file and line', async () => {
    const dir = await entitiesDir();
    await appendEntities(dir, [
      { entityId: 'P1', kind: 'company', name: 'x', note: '' },
      { entityId: 'E000002', kind: 'corporation' as never, name: ' ', note: '' },
    ]);
    await appendDecisions(dir, [
      { decidedOn: '12/14/2026', decidedBy: '', nameKey: 'X', addressKey: '', verdict: 'maybe' as never, entityId: 'E000009', exampleName: '', exampleAddress: '', note: '' },
    ]);
    const problems = checkFiles(await readFiles(dir));
    expect(problems).toEqual([
      'entities.csv line 3: entity_id "P1" is not E and six digits',
      'entities.csv line 4: kind "corporation" is not one of person, company, trust, government, nonprofit, none',
      'entities.csv line 4: no name',
      'decisions.csv line 2: decided_on "12/14/2026" is not YYYY-MM-DD',
      'decisions.csv line 2: no decided_by',
      'decisions.csv line 2: verdict "maybe" is not one of is, includes, is_not',
      'decisions.csv line 2: entity_id E000009 is not in entities.csv',
    ]);
  });

  it('reject a changed header', async () => {
    const dir = await entitiesDir();
    const path = join(dir, 'mail_drops.csv');
    await writeFile(path, (await readFile(path, 'utf8')).replace('note', 'why'));
    await expect(readFiles(dir)).rejects.toThrow('mail_drops.csv: header');
  });
});
