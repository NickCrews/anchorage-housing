/** Facts for the tests, with the parts that do not matter to them filled in. */

import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { connectTest } from '@anchorage-housing/db/testDatabase';
import type { Database } from '@anchorage-housing/db/database';

import { initFiles, readFiles, writeFiles, type NameFiles, type NameLink, type Org, type OrgRelationFact, type Person } from '../src/files.ts';

export const REVIEW = { decidedOn: '2026-12-14', decidedBy: 'test', note: '' };

/** The id of the `n`th person or organization a test makes. */
export const id = (type: 'psn' | 'org', n: number): string => `${type}manual00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const person = (n: number, name: string): Person => ({ personId: id('psn', n), name, ...REVIEW });
export const company = (n: number, name: string): Org => ({ orgId: id('org', n), kind: 'company', name, ...REVIEW });
export const trust = (n: number, name: string): Org => ({ ...company(n, name), kind: 'trust' });

export const link = (nameKey: string, addressKey: string, linkedId: string, verdict: NameLink['verdict'] = 'is'): NameLink => ({
  nameKey, addressKey, linkedId, verdict, exampleName: '', exampleAddress: '', ...REVIEW,
});

export const relation = (linkedId: string, rel: OrgRelationFact['relation'], orgId: string): OrgRelationFact => ({
  linkedId, relation: rel, orgId, verdict: 'is', ...REVIEW,
});

/** A folder of its own with empty files and an empty database, `db.duckdb`. */
export async function openEmpty(): Promise<{ dir: string; dbPath: string; db: Database }> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-names-'));
  const dbPath = join(dir, 'db.duckdb');
  await initFiles(dir);
  return { dir, dbPath, db: await connectTest(dbPath) };
}

/** Add `facts` to the files in `dir`. */
export async function write(dir: string, facts: Partial<NameFiles>): Promise<void> {
  const files = await readFiles(dir);
  for (const [file, rows] of Object.entries(facts)) (files[file as keyof NameFiles] as object[]).push(...rows);
  await writeFiles(dir, files);
}
