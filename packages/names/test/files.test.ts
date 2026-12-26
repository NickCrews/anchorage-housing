import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checkFiles, initFiles, mergeIds, readFiles, writeFiles, type NameFiles } from '../src/files.ts';
import { company, id, link, person, relation, REVIEW, write } from './facts.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-names-'));
  await initFiles(dir);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

/** The files with these facts, unchecked. */
const files = async (facts: Partial<NameFiles>): Promise<NameFiles> => ({ ...(await readFiles(dir)), ...facts });

describe('the names files', () => {
  it('start empty with no problems, and a second init changes nothing', async () => {
    await write(dir, { people: [person(1, 'Jane Doe')] });
    await initFiles(dir);
    const read = await readFiles(dir);
    expect(read.people).toHaveLength(1);
    expect(checkFiles(read)).toEqual([]);
  });

  it('read back what was written, sorted by what each row is about', async () => {
    const links = [
      { ...link('ZED', '', 'psnvoter12'), note: 'same name, "and" address' },
      { ...link('ACME LLC', 'PO BOX 10 99587', id('org', 1)), exampleName: 'ACME, LLC' },
      link('ACME LLC', 'PO BOX 9 99587', id('org', 1)),
    ];
    await write(dir, { orgs: [company(1, 'Acme LLC')], nameLinks: links });
    expect((await readFiles(dir)).nameLinks).toEqual([links[2], links[1], links[0]]);
  });

  it('report each bad value with its file and line, and are not written with one', async () => {
    const bad = await files({
      people: [{ ...person(1, 'x'), personId: 'E000001' }, person(2, ' ')],
      orgs: [{ ...company(1, 'y'), kind: 'corporation' as never }],
      nameLinks: [{ ...link('X', '', id('org', 9), 'maybe' as never), decidedOn: '12/14/2026', decidedBy: '' }, link('AIRBNB HOST 5', '', 'psnvoter1'), link('AIRBNB COHOST 5', '', 'psnvoter1')],
      cohostLinks: [{ hostProfileId: 'x', linkedId: 'psnvoter1', verdict: 'is', ...REVIEW }],
      orgRelations: [relation(id('org', 1), 'member_of', 'psnvoter1')],
    });
    expect(checkFiles(bad)).toEqual([
      'name_links.csv line 2: decided_on "12/14/2026" is not YYYY-MM-DD',
      'name_links.csv line 2: no decided_by',
      'people.csv line 2: person_id "E000001" is not a person\'s id',
      'people.csv line 3: no name',
      'orgs.csv line 2: kind "corporation" is not one of company, trust, government, nonprofit',
      'cohost_links.csv line 2: host_profile_id "x" is not a number',
      `name_links.csv line 2: linked_id ${id('org', 9)} is not in orgs.csv`,
      'name_links.csv line 2: verdict "maybe" is not one of is, includes, is_not',
      'name_links.csv line 3: a host account goes in host_links.csv',
      'name_links.csv line 4: a co-host goes in cohost_links.csv',
      'org_relations.csv line 2: org_id "psnvoter1" is not an organization\'s id',
    ]);
    await expect(writeFiles(dir, bad)).rejects.toThrow('the names files have 11 problem(s)');
    expect((await readFiles(dir)).people).toEqual([]);
  });

  it('refuse a name that is one person and another, or two rows about one thing', async () => {
    const twice = await files({ nameLinks: [link('X', '', 'psnvoter1'), link('X', '', 'psnvoter2', 'includes'), link('X', '', 'psnvoter1', 'is_not')] });
    expect(checkFiles(twice)).toEqual([
      'name_links.csv line 4: is about the same thing as line 2',
      expect.stringContaining('name_links.csv line 3: disagrees with name_links.csv line 2'),
    ]);
    // At another address the name can be someone else, and one can be ruled out beside another.
    expect(checkFiles(await files({ nameLinks: [link('X', '', 'psnvoter1'), link('X', 'PO BOX 1', 'psnvoter2'), link('X', '', 'psnvoter3', 'is_not')] }))).toEqual([]);
  });

  it('reject a changed header', async () => {
    const path = join(dir, 'mail_drops.csv');
    await writeFile(path, (await readFile(path, 'utf8')).replace('note', 'why'));
    await expect(readFiles(dir)).rejects.toThrow('mail_drops.csv: header');
  });
});

describe('merging', () => {
  it('moves what is known of the one to the other, keeps the other\'s own facts, and leaves the old id as a former one', async () => {
    const merged = await files({
      people: [person(1, 'Jane Doe')],
      orgs: [company(1, 'Acme LLC')],
      hostLinks: [{ hostId: '5', linkedId: id('psn', 1), verdict: 'is', ...REVIEW }],
      cohostLinks: [{ hostProfileId: '6', linkedId: id('psn', 1), verdict: 'is', ...REVIEW }],
      nameLinks: [link('DOE JANE', '', id('psn', 1)), { ...link('DOE JANE', '', 'psnvoter7'), note: 'its own' }],
      orgRelations: [relation(id('psn', 1), 'member_of', id('org', 1))],
      formerIds: [{ formerId: 'E000009', linkedId: id('psn', 1) }],
    });
    mergeIds(merged, id('psn', 1), 'psnvoter7', { ...REVIEW, note: 'same mailing address' });
    expect(merged).toMatchObject({
      people: [{ personId: 'psnvoter7', name: '', note: 'same mailing address' }],
      hostLinks: [{ hostId: '5', linkedId: 'psnvoter7' }],
      cohostLinks: [{ hostProfileId: '6', linkedId: 'psnvoter7' }],
      nameLinks: [{ nameKey: 'DOE JANE', linkedId: 'psnvoter7', note: 'its own' }],
      orgRelations: [{ linkedId: 'psnvoter7', orgId: id('org', 1) }],
      formerIds: [
        { formerId: 'E000009', linkedId: 'psnvoter7' },
        { formerId: id('psn', 1), linkedId: 'psnvoter7' },
      ],
    });
    expect(checkFiles(merged)).toEqual([]);
    expect(() => mergeIds(merged, 'psnmanualtypo', 'psnvoter7', REVIEW)).toThrow('nothing is recorded about psnmanualtypo');
  });
});
