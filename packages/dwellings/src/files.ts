/**
 * The hand-maintained files under `curated/dwellings/`: reading, checking and
 * writing. They hold what a person or agent found about dwellings that the
 * sources do not say or get wrong; the database holds a copy
 * (`anchorage-housing dwellings load`), and the resolver reads it.
 *
 * Reviewed facts, one per row, sorted, and edited in place. Git has their
 * history. To undo a fact, delete its row.
 *
 * - `listing_dwellings.csv`: the parcel and unit a listing is at. Several rows
 *   for a listing are several dwellings it rents out together.
 * - `registration_dwellings.csv`: the parcel and unit a registration is for.
 * - `listing_registrations.csv`: a registration that covers a listing ('is'),
 *   or does not ('is_not'), whatever the listing shows.
 * - `dwellings.csv`: dwellings no listing or registration shows.
 * - `listing_campsites.csv`: a listing is ('is') or is not ('is_not') an RV, a
 *   tent or the like, which is not a dwelling, whatever its Airbnb type.
 *
 * Lodgings:
 *
 * - `lodgings.csv`: hotels, motels, inns, hostels and other lodgings, each on
 *   its parcel. A lodging is not a dwelling.
 * - `lodging_decisions.csv`: append-only. Each row says a listing, or every
 *   listing of a host, is or is not in a lodging. One about a listing
 *   outranks one about its host.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { FACT_VERDICTS, type FactVerdict } from '@anchorage-housing/db/dwellingViews';
import {
  LODGING_KINDS,
  LODGING_SOURCES,
  LODGING_VERDICTS,
  type LodgingKind,
  type LodgingSource,
  type LodgingVerdict,
} from '@anchorage-housing/db/lodgingViews';
import { formatCsvRow, parseCsv, type CsvRow } from '@anchorage-housing/utils/csv';
import { isIsoDate, type IsoDate } from '@anchorage-housing/utils/dates';

import { isLodgingId } from './ids.ts';

const REVIEW = ['decided_on', 'decided_by', 'note'] as const;

export const FILES = {
  listingDwellings: { name: 'listing_dwellings.csv', header: ['listing_id', 'parcel_id', 'unit', ...REVIEW] },
  registrationDwellings: { name: 'registration_dwellings.csv', header: ['registration_id', 'parcel_id', 'unit', ...REVIEW] },
  listingRegistrations: { name: 'listing_registrations.csv', header: ['listing_id', 'registration_id', 'verdict', ...REVIEW] },
  dwellings: { name: 'dwellings.csv', header: ['parcel_id', 'unit', ...REVIEW] },
  listingCampsites: { name: 'listing_campsites.csv', header: ['listing_id', 'verdict', ...REVIEW] },
  lodgings: { name: 'lodgings.csv', header: ['lodging_id', 'name', 'lodging_kind', 'parcel_id', 'decided_on', 'decided_by', 'evidence'] },
  lodgingDecisions: {
    name: 'lodging_decisions.csv',
    header: ['decided_on', 'decided_by', 'source', 'source_id', 'verdict', 'lodging_id', 'note'],
  },
} as const;

type FileName = keyof typeof FILES;

/** The columns that say what a fact is about: no two rows of its file have the same. */
const FACT_KEYS = {
  listingDwellings: ['listing_id', 'parcel_id', 'unit'],
  registrationDwellings: ['registration_id'],
  listingRegistrations: ['listing_id', 'registration_id'],
  dwellings: ['parcel_id', 'unit'],
  listingCampsites: ['listing_id'],
} as const satisfies Partial<Record<FileName, readonly string[]>>;

export type FactFile = keyof typeof FACT_KEYS;
const FACT_FILES = Object.keys(FACT_KEYS) as FactFile[];

/** Who recorded a fact, when and why. */
export interface Review {
  decidedOn: IsoDate;
  decidedBy: string;
  note: string;
}

export interface Place {
  parcelId: string;
  /**
   * What tells the dwelling from the others on its parcel: its unit designator
   * ('A'), its own street address where that differs ('1327 MEDFRA ST'), or a
   * short name ('LOFT'). '' when only the parcel is known.
   */
  unit: string;
}

export interface ListingDwelling extends Place, Review {
  listingId: string;
}

export interface RegistrationDwelling extends Place, Review {
  registrationId: string;
}

export interface ListingRegistration extends Review {
  listingId: string;
  registrationId: string;
  verdict: FactVerdict;
}

export interface ListingCampsite extends Review {
  listingId: string;
  verdict: FactVerdict;
}

export interface Lodging {
  lodgingId: string;
  name: string;
  lodgingKind: LodgingKind;
  parcelId: string;
  decidedOn: IsoDate;
  decidedBy: string;
  /** What ties the name to the parcel. */
  evidence: string;
}

export interface LodgingDecision {
  decidedOn: IsoDate;
  decidedBy: string;
  source: LodgingSource;
  /** listing_id or host_id. */
  sourceId: string;
  verdict: LodgingVerdict;
  /** '' when the verdict is is_not. */
  lodgingId: string;
  note: string;
}

export interface DwellingFiles {
  listingDwellings: ListingDwelling[];
  registrationDwellings: RegistrationDwelling[];
  listingRegistrations: ListingRegistration[];
  dwellings: (Place & Review)[];
  listingCampsites: ListingCampsite[];
  lodgings: Lodging[];
  lodgingDecisions: LodgingDecision[];
}

async function readRows(dir: string, file: FileName): Promise<CsvRow[]> {
  const { name, header } = FILES[file];
  const { header: found, rows } = parseCsv(await readFile(join(dir, name), 'utf8'));
  if (found.join(',') !== header.join(',')) {
    throw new Error(`${name}: header is ${found.join(',')}, expected ${header.join(',')}`);
  }
  return rows;
}

const review = (r: CsvRow): Review => ({ decidedOn: r.decided_on!, decidedBy: r.decided_by!, note: r.note! });
const place = (r: CsvRow): Place => ({ parcelId: r.parcel_id!, unit: r.unit! });

/** Read the files. Throws if one is missing or malformed; `checkFiles` judges the values. */
export async function readFiles(dir: string): Promise<DwellingFiles> {
  const [listingDwellings, registrationDwellings, listingRegistrations, dwellings, listingCampsites, lodgings, lodgingDecisions] = await Promise.all([
    readRows(dir, 'listingDwellings'),
    readRows(dir, 'registrationDwellings'),
    readRows(dir, 'listingRegistrations'),
    readRows(dir, 'dwellings'),
    readRows(dir, 'listingCampsites'),
    readRows(dir, 'lodgings'),
    readRows(dir, 'lodgingDecisions'),
  ]);
  return {
    listingDwellings: listingDwellings.map((r) => ({ listingId: r.listing_id!, ...place(r), ...review(r) })),
    registrationDwellings: registrationDwellings.map((r) => ({ registrationId: r.registration_id!, ...place(r), ...review(r) })),
    listingRegistrations: listingRegistrations.map((r) => ({
      listingId: r.listing_id!,
      registrationId: r.registration_id!,
      verdict: r.verdict as FactVerdict,
      ...review(r),
    })),
    dwellings: dwellings.map((r) => ({ ...place(r), ...review(r) })),
    listingCampsites: listingCampsites.map((r) => ({ listingId: r.listing_id!, verdict: r.verdict as FactVerdict, ...review(r) })),
    lodgings: lodgings.map((r) => ({
      lodgingId: r.lodging_id!,
      name: r.name!,
      lodgingKind: r.lodging_kind as LodgingKind,
      parcelId: r.parcel_id!,
      decidedOn: r.decided_on!,
      decidedBy: r.decided_by!,
      evidence: r.evidence!,
    })),
    lodgingDecisions: lodgingDecisions.map((r) => ({
      source: r.source as LodgingSource,
      sourceId: r.source_id!,
      verdict: r.verdict as LodgingVerdict,
      lodgingId: r.lodging_id!,
      ...review(r),
    })),
  };
}

const lineOf = (file: FileName, index: number) => `${FILES[file].name} line ${index + 2}`;

const LISTING_ID = /^\d+$/;
const REGISTRATION_ID = /^STR\d+$/;
const PARCEL_ID = /^\d{11}$/;
/** As the resolver writes units, so that one dwelling has one label. */
const UNIT = /^[A-Z0-9][A-Z0-9 /'-]*$/;

function reviewProblems(at: string, row: { decidedOn: string; decidedBy: string }): string[] {
  const problems: string[] = [];
  if (!isIsoDate(row.decidedOn)) problems.push(`${at}: decided_on ${JSON.stringify(row.decidedOn)} is not YYYY-MM-DD`);
  if (row.decidedBy.trim() === '') problems.push(`${at}: no decided_by`);
  return problems;
}

/** Every problem with the files' values, as 'file line N: ...'. Empty when they can be loaded. */
export function checkFiles(files: DwellingFiles): string[] {
  const problems: string[] = [];
  const expect = (at: string, column: string, value: string, pattern: RegExp, what: string) => {
    if (!pattern.test(value)) problems.push(`${at}: ${column} ${JSON.stringify(value)} is not ${what}`);
  };
  for (const file of FACT_FILES) {
    const seen = new Map<string, number>();
    files[file].forEach((fact, i) => {
      const at = lineOf(file, i);
      const row = toRow(fact);
      const key = FACT_KEYS[file].map((column) => row[column]).join(' ');
      if (seen.has(key)) problems.push(`${at}: is about the same thing as line ${seen.get(key)}`);
      seen.set(key, i + 2);
      if ('listingId' in fact) expect(at, 'listing_id', fact.listingId, LISTING_ID, 'a number');
      if ('registrationId' in fact) expect(at, 'registration_id', fact.registrationId, REGISTRATION_ID, 'STR and digits');
      if ('parcelId' in fact) {
        expect(at, 'parcel_id', fact.parcelId, PARCEL_ID, '11 digits');
        if (fact.unit !== '') expect(at, 'unit', fact.unit, UNIT, 'capital letters, digits and spaces');
      }
      if ('verdict' in fact && !FACT_VERDICTS.includes(fact.verdict)) {
        problems.push(`${at}: verdict ${JSON.stringify(fact.verdict)} is not one of ${FACT_VERDICTS.join(', ')}`);
      }
      problems.push(...reviewProblems(at, fact));
    });
  }
  const covered = new Set<string>();
  files.listingRegistrations.forEach((f, i) => {
    if (f.verdict !== 'is') return;
    if (covered.has(f.listingId)) problems.push(`${lineOf('listingRegistrations', i)}: listing ${f.listingId} already has a registration that covers it`);
    covered.add(f.listingId);
  });
  problems.push(...lodgingProblems(files));
  return problems;
}

function lodgingProblems({ lodgings, lodgingDecisions }: DwellingFiles): string[] {
  const problems: string[] = [];
  const known = new Set<string>();
  lodgings.forEach((l, i) => {
    const at = lineOf('lodgings', i);
    if (!isLodgingId(l.lodgingId)) problems.push(`${at}: lodging_id ${JSON.stringify(l.lodgingId)} is not lod and 22 characters`);
    if (known.has(l.lodgingId)) problems.push(`${at}: lodging_id ${l.lodgingId} is used twice`);
    known.add(l.lodgingId);
    problems.push(...reviewProblems(at, l));
    if (l.name.trim() === '') problems.push(`${at}: no name`);
    if (!LODGING_KINDS.includes(l.lodgingKind)) problems.push(`${at}: lodging_kind ${JSON.stringify(l.lodgingKind)} is not one of ${LODGING_KINDS.join(', ')}`);
    if (!PARCEL_ID.test(l.parcelId)) problems.push(`${at}: parcel_id ${JSON.stringify(l.parcelId)} is not 11 digits`);
    if (l.evidence.trim() === '') problems.push(`${at}: no evidence`);
  });
  lodgingDecisions.forEach((d, i) => {
    const at = lineOf('lodgingDecisions', i);
    problems.push(...reviewProblems(at, d));
    if (!LODGING_SOURCES.includes(d.source)) problems.push(`${at}: source ${JSON.stringify(d.source)} is not one of ${LODGING_SOURCES.join(', ')}`);
    if (!/^\d+$/.test(d.sourceId)) problems.push(`${at}: source_id ${JSON.stringify(d.sourceId)} is not a number`);
    if (!LODGING_VERDICTS.includes(d.verdict)) problems.push(`${at}: verdict ${JSON.stringify(d.verdict)} is not one of ${LODGING_VERDICTS.join(', ')}`);
    if (d.verdict === 'is_not' ? d.lodgingId !== '' : !known.has(d.lodgingId)) {
      problems.push(d.verdict === 'is_not' ? `${at}: is_not names no lodging` : `${at}: lodging_id ${JSON.stringify(d.lodgingId)} is not in ${FILES.lodgings.name}`);
    }
  });
  return problems;
}

type Fact = DwellingFiles[FactFile][number];

/** A fact as a row of its file, by column name. */
const toRow = (fact: Fact): CsvRow =>
  Object.fromEntries(Object.entries(fact).map(([key, value]) => [key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), value as string]));

const inOrder = new Intl.Collator('en', { numeric: true }).compare;

/** Write `facts` over the file, sorted by what they are about. */
export async function writeFacts<F extends FactFile>(dir: string, file: F, facts: DwellingFiles[F]): Promise<void> {
  const { name, header } = FILES[file];
  const rows = (facts as Fact[]).map(toRow);
  const keys = FACT_KEYS[file];
  rows.sort((a, b) => keys.map((k) => inOrder(a[k]!, b[k]!)).find((order) => order !== 0) ?? 0);
  await writeFile(join(dir, name), [header.join(','), ...rows.map((row) => formatCsvRow(header, row))].join('\n') + '\n');
}

/** Create the files with their headers, for a new checkout or a test. */
export async function initFiles(dir: string): Promise<void> {
  for (const { name, header } of Object.values(FILES)) {
    await writeFile(join(dir, name), `${header.join(',')}\n`, { flag: 'wx' }).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'EEXIST') throw err;
    });
  }
}
