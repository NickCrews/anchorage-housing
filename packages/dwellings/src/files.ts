/**
 * The hand-maintained files under `dwellings/`: reading, checking and
 * appending. They hold every decision a person or agent made about
 * dwellings; the rules' placements live in the database
 * (`dwelling_assignments`), and the database holds a copy of these files
 * (`anchorage-housing dwellings load`).
 *
 * - `dwellings.csv`: dwellings created by hand, for a home no rule found.
 * - `decisions.csv`: append-only. Each row places a record in a dwelling
 *   ('is', 'covers') or takes it out ('is_not'). To undo one, append another.
 * - `corrections.csv`: append-only. A value for one of a dwelling's fields;
 *   an empty value clears the correction.
 * - `merges.csv`: append-only. A dwelling that is the same home as another.
 *   A merge into itself undoes its earlier merge.
 * - `registration_matches.csv`: append-only. The registration that covers a
 *   listing whose page does not show it ('is'), or one that does not ('is_not').
 */

import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  DWELLING_CORRECTABLE_FIELDS,
  DWELLING_SOURCES,
  DWELLING_VERDICTS,
  type DwellingCorrectableField,
  type DwellingSource,
  type DwellingVerdict,
} from '@anchorage-housing/db/dwellingViews';
import { formatCsvRow, parseCsv, type CsvRow } from '@anchorage-housing/entities/csv';
import { isIsoDate, type IsoDate } from '@anchorage-housing/utils/dates';

import { isDwellingId } from './ids.ts';

export const FILES = {
  dwellings: { name: 'dwellings.csv', header: ['dwelling_id', 'created_on', 'created_by', 'street', 'unit', 'parcel_id', 'note'] },
  decisions: {
    name: 'decisions.csv',
    header: ['decided_on', 'decided_by', 'source', 'source_id', 'verdict', 'dwelling_id', 'room', 'note'],
  },
  corrections: { name: 'corrections.csv', header: ['decided_on', 'decided_by', 'dwelling_id', 'field', 'value', 'note'] },
  merges: { name: 'merges.csv', header: ['decided_on', 'decided_by', 'dwelling_id', 'merged_into', 'note'] },
  registrationMatches: {
    name: 'registration_matches.csv',
    header: ['decided_on', 'decided_by', 'listing_id', 'registration_id', 'verdict', 'note'],
  },
} as const;

type FileName = keyof typeof FILES;

export interface CuratedDwelling {
  dwellingId: string;
  createdOn: IsoDate;
  createdBy: string;
  street: string;
  unit: string;
  parcelId: string;
  note: string;
}

export interface Decision {
  decidedOn: IsoDate;
  decidedBy: string;
  source: DwellingSource;
  /** parcel_id, registration_id or listing_id. */
  sourceId: string;
  verdict: DwellingVerdict;
  dwellingId: string;
  room: string;
  note: string;
}

export interface Correction {
  decidedOn: IsoDate;
  decidedBy: string;
  dwellingId: string;
  field: DwellingCorrectableField;
  /** '' clears the correction. */
  value: string;
  note: string;
}

export interface Merge {
  decidedOn: IsoDate;
  decidedBy: string;
  dwellingId: string;
  mergedInto: string;
  note: string;
}

/** What a row of `registration_matches.csv` says. */
export const MATCH_VERDICTS = ['is', 'is_not'] as const;

export interface RegistrationMatch {
  decidedOn: IsoDate;
  decidedBy: string;
  listingId: string;
  registrationId: string;
  verdict: (typeof MATCH_VERDICTS)[number];
  note: string;
}

export interface DwellingFiles {
  dwellings: CuratedDwelling[];
  decisions: Decision[];
  corrections: Correction[];
  merges: Merge[];
  registrationMatches: RegistrationMatch[];
}

async function readRows(dir: string, file: FileName): Promise<CsvRow[]> {
  const { name, header } = FILES[file];
  const { header: found, rows } = parseCsv(await readFile(join(dir, name), 'utf8'));
  if (found.join(',') !== header.join(',')) {
    throw new Error(`${name}: header is ${found.join(',')}, expected ${header.join(',')}`);
  }
  return rows;
}

/** Read the files. Throws if one is missing or malformed; `checkFiles` judges the values. */
export async function readFiles(dir: string): Promise<DwellingFiles> {
  const [dwellings, decisions, corrections, merges, registrationMatches] = await Promise.all([
    readRows(dir, 'dwellings'),
    readRows(dir, 'decisions'),
    readRows(dir, 'corrections'),
    readRows(dir, 'merges'),
    readRows(dir, 'registrationMatches'),
  ]);
  return {
    dwellings: dwellings.map((r) => ({
      dwellingId: r.dwelling_id!,
      createdOn: r.created_on!,
      createdBy: r.created_by!,
      street: r.street!,
      unit: r.unit!,
      parcelId: r.parcel_id!,
      note: r.note!,
    })),
    decisions: decisions.map((r) => ({
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      source: r.source as DwellingSource,
      sourceId: r.source_id!,
      verdict: r.verdict as DwellingVerdict,
      dwellingId: r.dwelling_id!,
      room: r.room!,
      note: r.note!,
    })),
    corrections: corrections.map((r) => ({
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      dwellingId: r.dwelling_id!,
      field: r.field as DwellingCorrectableField,
      value: r.value!,
      note: r.note!,
    })),
    merges: merges.map((r) => ({
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      dwellingId: r.dwelling_id!,
      mergedInto: r.merged_into!,
      note: r.note!,
    })),
    registrationMatches: registrationMatches.map((r) => ({
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      listingId: r.listing_id!,
      registrationId: r.registration_id!,
      verdict: r.verdict as RegistrationMatch['verdict'],
      note: r.note!,
    })),
  };
}

/**
 * Every problem with the files' values, as 'file line N: ...'. Empty when
 * they can be loaded. `knownIds` are the dwelling ids the rules minted; a
 * decision, correction or merge must name one of those or one in
 * dwellings.csv.
 */
export function checkFiles(files: DwellingFiles, knownIds: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const created = new Set<string>();
  files.dwellings.forEach((d, i) => {
    const at = `${FILES.dwellings.name} line ${i + 2}`;
    if (!isDwellingId(d.dwellingId)) problems.push(`${at}: dwelling_id ${JSON.stringify(d.dwellingId)} is not dwl and 22 base64url characters`);
    if (created.has(d.dwellingId) || knownIds.has(d.dwellingId)) problems.push(`${at}: dwelling_id ${d.dwellingId} is used twice`);
    created.add(d.dwellingId);
    if (!isIsoDate(d.createdOn)) problems.push(`${at}: created_on ${JSON.stringify(d.createdOn)} is not YYYY-MM-DD`);
    if (d.createdBy.trim() === '') problems.push(`${at}: no created_by`);
    if (d.street.trim() === '' && d.parcelId.trim() === '') problems.push(`${at}: no street and no parcel_id`);
  });

  const exists = (id: string) => created.has(id) || knownIds.has(id);
  const decided = (at: string, row: { decidedOn: string; decidedBy: string }) => {
    if (!isIsoDate(row.decidedOn)) problems.push(`${at}: decided_on ${JSON.stringify(row.decidedOn)} is not YYYY-MM-DD`);
    if (row.decidedBy.trim() === '') problems.push(`${at}: no decided_by`);
  };
  const common = (at: string, row: { decidedOn: string; decidedBy: string; dwellingId: string }) => {
    decided(at, row);
    if (!exists(row.dwellingId)) problems.push(`${at}: dwelling_id ${row.dwellingId} is not a known dwelling`);
  };
  files.decisions.forEach((d, i) => {
    const at = `${FILES.decisions.name} line ${i + 2}`;
    common(at, d);
    if (!DWELLING_SOURCES.includes(d.source)) problems.push(`${at}: source ${JSON.stringify(d.source)} is not one of ${DWELLING_SOURCES.join(', ')}`);
    if (!DWELLING_VERDICTS.includes(d.verdict)) problems.push(`${at}: verdict ${JSON.stringify(d.verdict)} is not one of ${DWELLING_VERDICTS.join(', ')}`);
    if (d.sourceId.trim() === '') problems.push(`${at}: no source_id`);
    if (d.verdict === 'covers' && d.source !== 'listing') problems.push(`${at}: only a listing covers dwellings`);
    if (d.room !== '' && d.verdict !== 'is') problems.push(`${at}: a room goes with verdict is`);
  });
  files.corrections.forEach((c, i) => {
    const at = `${FILES.corrections.name} line ${i + 2}`;
    common(at, c);
    if (!DWELLING_CORRECTABLE_FIELDS.includes(c.field)) {
      problems.push(`${at}: field ${JSON.stringify(c.field)} is not one of ${DWELLING_CORRECTABLE_FIELDS.join(', ')}`);
    }
    if (c.field === 'bedrooms' && c.value !== '' && !/^\d+$/.test(c.value)) problems.push(`${at}: bedrooms ${JSON.stringify(c.value)} is not a whole number`);
  });
  files.merges.forEach((m, i) => {
    const at = `${FILES.merges.name} line ${i + 2}`;
    common(at, m);
    if (!exists(m.mergedInto)) problems.push(`${at}: merged_into ${m.mergedInto} is not a known dwelling`);
  });
  files.registrationMatches.forEach((m, i) => {
    const at = `${FILES.registrationMatches.name} line ${i + 2}`;
    decided(at, m);
    if (!/^\d+$/.test(m.listingId)) problems.push(`${at}: listing_id ${JSON.stringify(m.listingId)} is not a number`);
    if (m.registrationId.trim() === '') problems.push(`${at}: no registration_id`);
    if (!MATCH_VERDICTS.includes(m.verdict)) problems.push(`${at}: verdict ${JSON.stringify(m.verdict)} is not one of ${MATCH_VERDICTS.join(', ')}`);
  });
  const cycle = mergeCycle(files.merges);
  if (cycle) problems.push(`${FILES.merges.name}: the merges form a cycle: ${cycle.join(' -> ')}`);
  return problems;
}

/** A cycle among the merges that hold (the latest per dwelling, not into itself), or null. */
function mergeCycle(merges: readonly Merge[]): string[] | null {
  const into = new Map<string, string>();
  for (const m of merges) {
    if (m.mergedInto === m.dwellingId) into.delete(m.dwellingId);
    else into.set(m.dwellingId, m.mergedInto);
  }
  for (const start of into.keys()) {
    const path = [start];
    let at = into.get(start);
    while (at !== undefined) {
      path.push(at);
      if (at === start) return path;
      if (path.length > into.size + 1) break;
      at = into.get(at);
    }
  }
  return null;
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

export async function appendDwellings(dir: string, dwellings: readonly CuratedDwelling[]): Promise<void> {
  await appendRows(
    dir,
    'dwellings',
    dwellings.map((d) => ({
      dwelling_id: d.dwellingId,
      created_on: d.createdOn,
      created_by: d.createdBy,
      street: d.street,
      unit: d.unit,
      parcel_id: d.parcelId,
      note: d.note,
    })),
  );
}

export async function appendDecisions(dir: string, decisions: readonly Decision[]): Promise<void> {
  await appendRows(
    dir,
    'decisions',
    decisions.map((d) => ({
      decided_on: d.decidedOn,
      decided_by: d.decidedBy,
      source: d.source,
      source_id: d.sourceId,
      verdict: d.verdict,
      dwelling_id: d.dwellingId,
      room: d.room,
      note: d.note,
    })),
  );
}

export async function appendCorrections(dir: string, corrections: readonly Correction[]): Promise<void> {
  await appendRows(
    dir,
    'corrections',
    corrections.map((c) => ({
      decided_on: c.decidedOn,
      decided_by: c.decidedBy,
      dwelling_id: c.dwellingId,
      field: c.field,
      value: c.value,
      note: c.note,
    })),
  );
}

export async function appendMerges(dir: string, merges: readonly Merge[]): Promise<void> {
  await appendRows(
    dir,
    'merges',
    merges.map((m) => ({ decided_on: m.decidedOn, decided_by: m.decidedBy, dwelling_id: m.dwellingId, merged_into: m.mergedInto, note: m.note })),
  );
}

export async function appendRegistrationMatches(dir: string, matches: readonly RegistrationMatch[]): Promise<void> {
  await appendRows(
    dir,
    'registrationMatches',
    matches.map((m) => ({
      decided_on: m.decidedOn,
      decided_by: m.decidedBy,
      listing_id: m.listingId,
      registration_id: m.registrationId,
      verdict: m.verdict,
      note: m.note,
    })),
  );
}

/** Create the files with their headers, for a new checkout or a test. */
export async function initFiles(dir: string): Promise<void> {
  for (const { name, header } of Object.values(FILES)) {
    await writeFile(join(dir, name), `${header.join(',')}\n`, { flag: 'wx' }).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'EEXIST') throw err;
    });
  }
}
