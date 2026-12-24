/**
 * The hand-maintained files under `curated/entities/`: reading, checking and
 * appending. They are the record of every linking decision; the database
 * holds a copy (`anchorage-housing entities load`).
 *
 * - `entities.csv`: one row per entity. Rows are added, and a row's name,
 *   kind or note may be edited; an entity id is never reused.
 * - `decisions.csv`: append-only. Each row decides whether an evidence key
 *   names an entity. To undo one, append another verdict.
 * - `relations.csv`: append-only, likewise, for relations between entities.
 * - `mail_drops.csv`: address keys unrelated entities share.
 */

import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  NOT_AN_ENTITY_ID,
  ENTITY_KINDS,
  ENTITY_RELATIONS,
  VERDICTS,
  type EntityKind,
  type EntityRelation,
  type Verdict,
} from '@anchorage-housing/db/entityViews';
import { isIsoDate, type IsoDate } from '@anchorage-housing/utils/dates';

import { formatCsvRow, parseCsv, type CsvRow } from './csv.ts';

export const FILES = {
  entities: { name: 'entities.csv', header: ['entity_id', 'kind', 'name', 'note'] },
  decisions: {
    name: 'decisions.csv',
    header: ['decided_on', 'decided_by', 'name_key', 'address_key', 'verdict', 'entity_id', 'example_name', 'example_address', 'note'],
  },
  relations: {
    name: 'relations.csv',
    header: ['decided_on', 'decided_by', 'entity_id', 'relation', 'other_entity_id', 'verdict', 'note'],
  },
  mailDrops: { name: 'mail_drops.csv', header: ['address_key', 'decided_on', 'decided_by', 'note'] },
} as const;

type FileName = keyof typeof FILES;

export interface Entity {
  entityId: string;
  kind: EntityKind;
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
  entityId: string;
  exampleName: string;
  exampleAddress: string;
  note: string;
}

export interface Relation {
  decidedOn: IsoDate;
  decidedBy: string;
  entityId: string;
  relation: EntityRelation;
  otherEntityId: string;
  verdict: Verdict;
  note: string;
}

export interface MailDrop {
  addressKey: string;
  decidedOn: IsoDate;
  decidedBy: string;
  note: string;
}

export interface EntityFiles {
  entities: Entity[];
  decisions: Decision[];
  relations: Relation[];
  mailDrops: MailDrop[];
}

const ENTITY_ID = /^E\d{6}$/;

async function readRows(dir: string, file: FileName): Promise<CsvRow[]> {
  const { name, header } = FILES[file];
  const { header: found, rows } = parseCsv(await readFile(join(dir, name), 'utf8'));
  if (found.join(',') !== header.join(',')) {
    throw new Error(`${name}: header is ${found.join(',')}, expected ${header.join(',')}`);
  }
  return rows;
}

/** Read the four files. Throws if one is missing or malformed; `checkFiles` judges the values. */
export async function readFiles(dir: string): Promise<EntityFiles> {
  const [entities, decisions, relations, mailDrops] = await Promise.all([
    readRows(dir, 'entities'),
    readRows(dir, 'decisions'),
    readRows(dir, 'relations'),
    readRows(dir, 'mailDrops'),
  ]);
  return {
    entities: entities.map((r) => ({ entityId: r.entity_id!, kind: r.kind as EntityKind, name: r.name!, note: r.note! })),
    decisions: decisions.map((r) => ({
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      nameKey: r.name_key!,
      addressKey: r.address_key!,
      verdict: r.verdict as Verdict,
      entityId: r.entity_id!,
      exampleName: r.example_name!,
      exampleAddress: r.example_address!,
      note: r.note!,
    })),
    relations: relations.map((r) => ({
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      entityId: r.entity_id!,
      relation: r.relation as EntityRelation,
      otherEntityId: r.other_entity_id!,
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
export function checkFiles(files: EntityFiles): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  files.entities.forEach((p, i) => {
    const at = `${FILES.entities.name} line ${i + 2}`;
    if (!ENTITY_ID.test(p.entityId)) problems.push(`${at}: entity_id ${JSON.stringify(p.entityId)} is not E and six digits`);
    if (ids.has(p.entityId)) problems.push(`${at}: entity_id ${p.entityId} is used twice`);
    ids.add(p.entityId);
    if (!ENTITY_KINDS.includes(p.kind)) problems.push(`${at}: kind ${JSON.stringify(p.kind)} is not one of ${ENTITY_KINDS.join(', ')}`);
    if (p.name.trim() === '') problems.push(`${at}: no name`);
    if ((p.entityId === NOT_AN_ENTITY_ID) !== (p.kind === 'none')) {
      problems.push(`${at}: kind none is for ${NOT_AN_ENTITY_ID} alone`);
    }
  });
  if (!ids.has(NOT_AN_ENTITY_ID)) problems.push(`${FILES.entities.name}: no ${NOT_AN_ENTITY_ID}, the entity for keys that name no entity`);

  const common = (at: string, row: { decidedOn: string; decidedBy: string }) => {
    if (!isIsoDate(row.decidedOn)) problems.push(`${at}: decided_on ${JSON.stringify(row.decidedOn)} is not YYYY-MM-DD`);
    if (row.decidedBy.trim() === '') problems.push(`${at}: no decided_by`);
  };
  files.decisions.forEach((d, i) => {
    const at = `${FILES.decisions.name} line ${i + 2}`;
    common(at, d);
    if (!VERDICTS.includes(d.verdict)) problems.push(`${at}: verdict ${JSON.stringify(d.verdict)} is not one of ${VERDICTS.join(', ')}`);
    if (d.verdict === 'includes' && d.entityId === NOT_AN_ENTITY_ID) {
      problems.push(`${at}: ${NOT_AN_ENTITY_ID} is not an entity a name can include; use is`);
    }
    if (d.nameKey.trim() === '') problems.push(`${at}: no name_key`);
    if (!ids.has(d.entityId)) problems.push(`${at}: entity_id ${d.entityId} is not in ${FILES.entities.name}`);
  });
  files.relations.forEach((r, i) => {
    const at = `${FILES.relations.name} line ${i + 2}`;
    common(at, r);
    if (r.verdict !== 'is' && r.verdict !== 'is_not') problems.push(`${at}: verdict ${JSON.stringify(r.verdict)} is not is or is_not`);
    if (!ENTITY_RELATIONS.includes(r.relation)) problems.push(`${at}: relation ${JSON.stringify(r.relation)} is not one of ${ENTITY_RELATIONS.join(', ')}`);
    for (const id of [r.entityId, r.otherEntityId]) {
      if (!ids.has(id)) problems.push(`${at}: entity_id ${id} is not in ${FILES.entities.name}`);
    }
    if (r.entityId === r.otherEntityId) problems.push(`${at}: an entity related to itself`);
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

/** The next unused entity id: one past the highest. */
export function nextEntityId(entities: readonly Entity[]): string {
  const highest = Math.max(0, ...entities.map((p) => Number(p.entityId.slice(1)) || 0));
  return `E${String(highest + 1).padStart(6, '0')}`;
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

export async function appendEntities(dir: string, entities: readonly Entity[]): Promise<void> {
  await appendRows(
    dir,
    'entities',
    entities.map((p) => ({ entity_id: p.entityId, kind: p.kind, name: p.name, note: p.note })),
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
      entity_id: d.entityId,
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
      entity_id: r.entityId,
      relation: r.relation,
      other_entity_id: r.otherEntityId,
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

/** Create the four files with their headers and the not-a-entity row, for a new checkout or a test. */
export async function initFiles(dir: string): Promise<void> {
  for (const { name, header } of Object.values(FILES)) {
    await writeFile(join(dir, name), `${header.join(',')}\n`, { flag: 'wx' }).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'EEXIST') throw err;
    });
  }
  const files = await readFiles(dir);
  if (!files.entities.some((p) => p.entityId === NOT_AN_ENTITY_ID)) {
    await appendEntities(dir, [
      { entityId: NOT_AN_ENTITY_ID, kind: 'none', name: 'Not an entity', note: "Keys that name no person or organization: 'Airbnb', 'None', 'Short term rental'." },
    ]);
  }
}
