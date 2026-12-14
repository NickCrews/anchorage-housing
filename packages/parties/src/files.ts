/**
 * The hand-maintained files under `parties/`: reading, checking and
 * appending. They are the record of every linking decision; the database
 * holds a copy (`anchorage-housing parties load`).
 *
 * - `parties.csv`: one row per party. Rows are added, and a row's name,
 *   kind or note may be edited; a party id is never reused.
 * - `decisions.csv`: append-only. Each row decides whether an evidence key
 *   belongs to a party. To undo one, append the opposite verdict.
 * - `relations.csv`: append-only, likewise, for relations between parties.
 * - `mail_drops.csv`: address keys unrelated parties share.
 */

import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  NOT_A_PARTY_ID,
  PARTY_KINDS,
  PARTY_RELATIONS,
  VERDICTS,
  type PartyKind,
  type PartyRelation,
  type Verdict,
} from '@anchorage-housing/db/partyViews';
import { isIsoDate, type IsoDate } from '@anchorage-housing/utils/dates';

import { formatCsvRow, parseCsv, type CsvRow } from './csv.ts';

export const FILES = {
  parties: { name: 'parties.csv', header: ['party_id', 'kind', 'name', 'note'] },
  decisions: {
    name: 'decisions.csv',
    header: ['decided_on', 'decided_by', 'name_key', 'address_key', 'verdict', 'party_id', 'example_name', 'example_address', 'note'],
  },
  relations: {
    name: 'relations.csv',
    header: ['decided_on', 'decided_by', 'party_id', 'relation', 'other_party_id', 'verdict', 'note'],
  },
  mailDrops: { name: 'mail_drops.csv', header: ['address_key', 'decided_on', 'decided_by', 'note'] },
} as const;

type FileName = keyof typeof FILES;

export interface Party {
  partyId: string;
  kind: PartyKind;
  name: string;
  note: string;
}

export interface Decision {
  decidedOn: IsoDate;
  decidedBy: string;
  nameKey: string;
  /** '' for the name at any address. */
  addressKey: string;
  verdict: Verdict;
  partyId: string;
  exampleName: string;
  exampleAddress: string;
  note: string;
}

export interface Relation {
  decidedOn: IsoDate;
  decidedBy: string;
  partyId: string;
  relation: PartyRelation;
  otherPartyId: string;
  verdict: Verdict;
  note: string;
}

export interface MailDrop {
  addressKey: string;
  decidedOn: IsoDate;
  decidedBy: string;
  note: string;
}

export interface PartyFiles {
  parties: Party[];
  decisions: Decision[];
  relations: Relation[];
  mailDrops: MailDrop[];
}

const PARTY_ID = /^P\d{6}$/;

async function readRows(dir: string, file: FileName): Promise<CsvRow[]> {
  const { name, header } = FILES[file];
  const { header: found, rows } = parseCsv(await readFile(join(dir, name), 'utf8'));
  if (found.join(',') !== header.join(',')) {
    throw new Error(`${name}: header is ${found.join(',')}, expected ${header.join(',')}`);
  }
  return rows;
}

/** Read the four files. Throws if one is missing or malformed; `checkFiles` judges the values. */
export async function readFiles(dir: string): Promise<PartyFiles> {
  const [parties, decisions, relations, mailDrops] = await Promise.all([
    readRows(dir, 'parties'),
    readRows(dir, 'decisions'),
    readRows(dir, 'relations'),
    readRows(dir, 'mailDrops'),
  ]);
  return {
    parties: parties.map((r) => ({ partyId: r.party_id!, kind: r.kind as PartyKind, name: r.name!, note: r.note! })),
    decisions: decisions.map((r) => ({
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      nameKey: r.name_key!,
      addressKey: r.address_key!,
      verdict: r.verdict as Verdict,
      partyId: r.party_id!,
      exampleName: r.example_name!,
      exampleAddress: r.example_address!,
      note: r.note!,
    })),
    relations: relations.map((r) => ({
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      partyId: r.party_id!,
      relation: r.relation as PartyRelation,
      otherPartyId: r.other_party_id!,
      verdict: r.verdict as Verdict,
      note: r.note!,
    })),
    mailDrops: mailDrops.map((r) => ({
      addressKey: r.address_key!,
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      note: r.note!,
    })),
  };
}

/** Every problem with the files' values, as 'file line N: ...'. Empty when they can be loaded. */
export function checkFiles(files: PartyFiles): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  files.parties.forEach((p, i) => {
    const at = `${FILES.parties.name} line ${i + 2}`;
    if (!PARTY_ID.test(p.partyId)) problems.push(`${at}: party_id ${JSON.stringify(p.partyId)} is not P and six digits`);
    if (ids.has(p.partyId)) problems.push(`${at}: party_id ${p.partyId} is used twice`);
    ids.add(p.partyId);
    if (!PARTY_KINDS.includes(p.kind)) problems.push(`${at}: kind ${JSON.stringify(p.kind)} is not one of ${PARTY_KINDS.join(', ')}`);
    if (p.name.trim() === '') problems.push(`${at}: no name`);
    if ((p.partyId === NOT_A_PARTY_ID) !== (p.kind === 'none')) {
      problems.push(`${at}: kind none is for ${NOT_A_PARTY_ID} alone`);
    }
  });
  if (!ids.has(NOT_A_PARTY_ID)) problems.push(`${FILES.parties.name}: no ${NOT_A_PARTY_ID}, the party for keys that name no party`);

  const common = (at: string, row: { decidedOn: string; decidedBy: string; verdict: string }) => {
    if (!isIsoDate(row.decidedOn)) problems.push(`${at}: decided_on ${JSON.stringify(row.decidedOn)} is not YYYY-MM-DD`);
    if (row.decidedBy.trim() === '') problems.push(`${at}: no decided_by`);
    if (!VERDICTS.includes(row.verdict as Verdict)) problems.push(`${at}: verdict ${JSON.stringify(row.verdict)} is not is or is_not`);
  };
  files.decisions.forEach((d, i) => {
    const at = `${FILES.decisions.name} line ${i + 2}`;
    common(at, d);
    if (d.nameKey.trim() === '') problems.push(`${at}: no name_key`);
    if (!ids.has(d.partyId)) problems.push(`${at}: party_id ${d.partyId} is not in ${FILES.parties.name}`);
  });
  files.relations.forEach((r, i) => {
    const at = `${FILES.relations.name} line ${i + 2}`;
    common(at, r);
    if (!PARTY_RELATIONS.includes(r.relation)) problems.push(`${at}: relation ${JSON.stringify(r.relation)} is not one of ${PARTY_RELATIONS.join(', ')}`);
    for (const id of [r.partyId, r.otherPartyId]) {
      if (!ids.has(id)) problems.push(`${at}: party_id ${id} is not in ${FILES.parties.name}`);
    }
    if (r.partyId === r.otherPartyId) problems.push(`${at}: a party related to itself`);
  });
  const drops = new Set<string>();
  files.mailDrops.forEach((m, i) => {
    const at = `${FILES.mailDrops.name} line ${i + 2}`;
    if (!isIsoDate(m.decidedOn)) problems.push(`${at}: decided_on ${JSON.stringify(m.decidedOn)} is not YYYY-MM-DD`);
    if (m.decidedBy.trim() === '') problems.push(`${at}: no decided_by`);
    if (m.addressKey.trim() === '') problems.push(`${at}: no address_key`);
    if (drops.has(m.addressKey)) problems.push(`${at}: address_key ${m.addressKey} is listed twice`);
    drops.add(m.addressKey);
  });
  return problems;
}

/** The next unused party id: one past the highest. */
export function nextPartyId(parties: readonly Party[]): string {
  const highest = Math.max(0, ...parties.map((p) => Number(p.partyId.slice(1)) || 0));
  return `P${String(highest + 1).padStart(6, '0')}`;
}

/** Append rows to a file, which must end with a newline or be empty after its header. */
async function appendRows(dir: string, file: FileName, rows: readonly Record<string, string>[]): Promise<void> {
  if (rows.length === 0) return;
  const { name, header } = FILES[file];
  const path = join(dir, name);
  const existing = await readFile(path, 'utf8');
  const lines = rows.map((row) => formatCsvRow(header, row)).join('\n') + '\n';
  await appendFile(path, existing.endsWith('\n') || existing === '' ? lines : `\n${lines}`);
}

export async function appendParties(dir: string, parties: readonly Party[]): Promise<void> {
  await appendRows(
    dir,
    'parties',
    parties.map((p) => ({ party_id: p.partyId, kind: p.kind, name: p.name, note: p.note })),
  );
}

export async function appendDecisions(dir: string, decisions: readonly Decision[]): Promise<void> {
  await appendRows(
    dir,
    'decisions',
    decisions.map((d) => ({
      decided_on: d.decidedOn,
      decided_by: d.decidedBy,
      name_key: d.nameKey,
      address_key: d.addressKey,
      verdict: d.verdict,
      party_id: d.partyId,
      example_name: d.exampleName,
      example_address: d.exampleAddress,
      note: d.note,
    })),
  );
}

export async function appendRelations(dir: string, relations: readonly Relation[]): Promise<void> {
  await appendRows(
    dir,
    'relations',
    relations.map((r) => ({
      decided_on: r.decidedOn,
      decided_by: r.decidedBy,
      party_id: r.partyId,
      relation: r.relation,
      other_party_id: r.otherPartyId,
      verdict: r.verdict,
      note: r.note,
    })),
  );
}

export async function appendMailDrops(dir: string, drops: readonly MailDrop[]): Promise<void> {
  await appendRows(
    dir,
    'mailDrops',
    drops.map((m) => ({ address_key: m.addressKey, decided_on: m.decidedOn, decided_by: m.decidedBy, note: m.note })),
  );
}

/** Create the four files with their headers and the not-a-party row, for a new checkout or a test. */
export async function initFiles(dir: string): Promise<void> {
  for (const { name, header } of Object.values(FILES)) {
    await writeFile(join(dir, name), `${header.join(',')}\n`, { flag: 'wx' }).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'EEXIST') throw err;
    });
  }
  const files = await readFiles(dir);
  if (!files.parties.some((p) => p.partyId === NOT_A_PARTY_ID)) {
    await appendParties(dir, [
      { partyId: NOT_A_PARTY_ID, kind: 'none', name: 'Not a party', note: "Keys that name no person or organization: 'Airbnb', 'None', 'Short term rental'." },
    ]);
  }
}
