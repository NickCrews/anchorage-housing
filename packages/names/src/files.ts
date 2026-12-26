/**
 * The hand-maintained files under `curated/names/`: reading, checking and
 * writing. They hold what a person or agent found about who the names in the
 * sources are; the database holds a copy (`anchorage-housing names load`).
 *
 * Reviewed facts, one per row, sorted, and edited in place. Git has their
 * history. To undo a fact, delete its row.
 *
 * - `people.csv`: people the voter list does not have; and of those it does,
 *   how a reviewer knows which voter they are, and the name to show where the
 *   list's will not do.
 * - `orgs.csv`: the same for organizations and the State's company filings.
 * - `host_links.csv`: who an Airbnb host account is.
 * - `cohost_links.csv`: who an Airbnb co-host is.
 * - `name_links.csv`: who a name in the other sources is, at an address or at
 *   any.
 * - `ignored_names.csv`: names that name nobody.
 * - `org_relations.csv`: what a person or organization is to an organization.
 * - `mail_drops.csv`: address keys that unrelated people share.
 * - `former_ids.csv`: ids no longer used, and the one that took their place,
 *   so that old links to a page still work.
 *
 * An id says where it comes from: `psnvoter<voter id>` and
 * `orgstate<entity number>` are the State's, and need no row in `people.csv`
 * or `orgs.csv`; `psnmanual<uuid>` and `orgmanual<uuid>` are made here, and do.
 */

import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  ID_PREFIXES,
  ORG_KINDS,
  ORG_RELATIONS,
  VERDICTS,
  type OrgKind,
  type OrgRelation,
  type Verdict,
} from '@anchorage-housing/db/nameViews';
import { formatCsvRow, parseCsv, type CsvRow } from '@anchorage-housing/utils/csv';
import { isIsoDate, type IsoDate } from '@anchorage-housing/utils/dates';

const REVIEW = ['decided_on', 'decided_by', 'note'] as const;

/** Each file, its columns, and the ones that say what a row is about: no two rows of a file have the same. */
export const FILES = {
  people: { name: 'people.csv', header: ['person_id', 'name', ...REVIEW], key: ['person_id'] },
  orgs: { name: 'orgs.csv', header: ['org_id', 'kind', 'name', ...REVIEW], key: ['org_id'] },
  hostLinks: { name: 'host_links.csv', header: ['host_id', 'linked_id', 'verdict', ...REVIEW], key: ['host_id', 'linked_id'] },
  cohostLinks: {
    name: 'cohost_links.csv',
    header: ['host_profile_id', 'linked_id', 'verdict', ...REVIEW],
    key: ['host_profile_id', 'linked_id'],
  },
  nameLinks: {
    name: 'name_links.csv',
    header: ['name_key', 'address_key', 'linked_id', 'verdict', 'example_name', 'example_address', ...REVIEW],
    key: ['name_key', 'address_key', 'linked_id'],
  },
  ignoredNames: { name: 'ignored_names.csv', header: ['name_key', ...REVIEW], key: ['name_key'] },
  orgRelations: {
    name: 'org_relations.csv',
    header: ['linked_id', 'relation', 'org_id', 'verdict', ...REVIEW],
    key: ['linked_id', 'relation', 'org_id'],
  },
  mailDrops: { name: 'mail_drops.csv', header: ['address_key', ...REVIEW], key: ['address_key'] },
  formerIds: { name: 'former_ids.csv', header: ['former_id', 'linked_id'], key: ['former_id'] },
} as const;

type FileName = keyof typeof FILES;
const FILE_NAMES = Object.keys(FILES) as FileName[];

/** Who recorded a fact, when and why. */
export interface Review {
  decidedOn: IsoDate;
  decidedBy: string;
  note: string;
}

export interface Person extends Review {
  personId: string;
  /** The name to show; '' for the voter list's. */
  name: string;
}

export interface Org extends Review {
  orgId: string;
  /** '' for a filing, which is a company. */
  kind: OrgKind | '';
  /** The name to show; '' for the filing's. */
  name: string;
}

export interface HostLink extends Review {
  hostId: string;
  linkedId: string;
  verdict: Verdict;
}

export interface CohostLink extends Review {
  hostProfileId: string;
  linkedId: string;
  verdict: Verdict;
}

export interface NameLink extends Review {
  nameKey: string;
  /** '' for the name at any address. */
  addressKey: string;
  linkedId: string;
  verdict: Verdict;
  exampleName: string;
  exampleAddress: string;
}

export interface OrgRelationFact extends Review {
  linkedId: string;
  relation: OrgRelation;
  orgId: string;
  verdict: 'is' | 'is_not';
}

export interface NameFiles {
  people: Person[];
  orgs: Org[];
  hostLinks: HostLink[];
  cohostLinks: CohostLink[];
  nameLinks: NameLink[];
  ignoredNames: ({ nameKey: string } & Review)[];
  orgRelations: OrgRelationFact[];
  mailDrops: ({ addressKey: string } & Review)[];
  formerIds: { formerId: string; linkedId: string }[];
}

const camel = (column: string) => column.replace(/_(.)/g, (_, c: string) => c.toUpperCase());
const snake = (field: string) => field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const fromRow = (row: CsvRow) => Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v]));
const toRow = (fact: object): CsvRow => Object.fromEntries(Object.entries(fact).map(([k, v]) => [snake(k), v as string]));

/** Read the files. Throws if one is missing or malformed; `checkFiles` judges the values. */
export async function readFiles(dir: string): Promise<NameFiles> {
  const read = await Promise.all(
    FILE_NAMES.map(async (file) => {
      const { name, header } = FILES[file];
      const { header: found, rows } = parseCsv(await readFile(join(dir, name), 'utf8'));
      if (found.join(',') !== header.join(',')) {
        throw new Error(`${name}: header is ${found.join(',')}, expected ${header.join(',')}`);
      }
      return [file, rows.map(fromRow)] as const;
    }),
  );
  return Object.fromEntries(read) as unknown as NameFiles;
}

const inOrder = new Intl.Collator('en', { numeric: true }).compare;

/** Check `files` and write them, each sorted by what its rows are about. Throws `NameFilesError`, writing nothing, if they have problems. */
export async function writeFiles(dir: string, files: NameFiles): Promise<void> {
  const problems = checkFiles(files);
  if (problems.length) throw new NameFilesError(problems);
  for (const file of FILE_NAMES) {
    const { name, header, key } = FILES[file];
    const rows = files[file].map(toRow);
    rows.sort((a, b) => key.map((k) => inOrder(a[k]!, b[k]!)).find((order) => order !== 0) ?? 0);
    await writeFile(join(dir, name), [header.join(','), ...rows.map((row) => formatCsvRow(header, row))].join('\n') + '\n');
  }
}

/** Create the files with their headers, for a new checkout or a test. */
export async function initFiles(dir: string): Promise<void> {
  for (const { name, header } of Object.values(FILES)) {
    await writeFile(join(dir, name), `${header.join(',')}\n`, { flag: 'wx' }).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'EEXIST') throw err;
    });
  }
}

export class NameFilesError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`the names files have ${problems.length} problem(s):\n${problems.join('\n')}`);
    this.name = 'NameFilesError';
    this.problems = problems;
  }
}

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const PERSON_ID = new RegExp(`^(?:${ID_PREFIXES.voter}\\d+|${ID_PREFIXES.person}${UUID})$`);
const ORG_ID = new RegExp(`^(?:${ID_PREFIXES.filing}\\d+[A-Za-z]*|${ID_PREFIXES.org}${UUID})$`);

export const isPersonId = (id: string): boolean => PERSON_ID.test(id);
export const isOrgId = (id: string): boolean => ORG_ID.test(id);
/** Whether the id is one made here, which has a row in `people.csv` or `orgs.csv`. */
export const isManualId = (id: string): boolean => id.startsWith(ID_PREFIXES.person) || id.startsWith(ID_PREFIXES.org);

export const newPersonId = (): string => `${ID_PREFIXES.person}${randomUUID()}`;
export const newOrgId = (): string => `${ID_PREFIXES.org}${randomUUID()}`;

const HOST_NAME_KEY = /^AIRBNB HOST \d+$/;
const COHOST_NAME_KEY = /^AIRBNB COHOST \d+$/;

/** Every problem with the files' values, as 'file line N: ...'. Empty when they can be loaded. */
export function checkFiles(files: NameFiles): string[] {
  const problems: string[] = [];
  const lineOf = (file: FileName, index: number) => `${FILES[file].name} line ${index + 2}`;
  const oneOf = (at: string, column: string, value: string, allowed: readonly string[]) => {
    if (!allowed.includes(value)) problems.push(`${at}: ${column} ${JSON.stringify(value)} is not one of ${allowed.join(', ')}`);
  };

  for (const file of FILE_NAMES) {
    const seen = new Map<string, number>();
    files[file].forEach((fact, i) => {
      const at = lineOf(file, i);
      const row = toRow(fact);
      const key = FILES[file].key.map((column) => row[column]).join('\t');
      if (seen.has(key)) problems.push(`${at}: is about the same thing as line ${seen.get(key)}`);
      seen.set(key, i + 2);
      if ('decidedOn' in fact) {
        if (!isIsoDate(fact.decidedOn)) problems.push(`${at}: decided_on ${JSON.stringify(fact.decidedOn)} is not YYYY-MM-DD`);
        if (fact.decidedBy.trim() === '') problems.push(`${at}: no decided_by`);
      }
    });
  }

  const made = new Set([...files.people.map((p) => p.personId), ...files.orgs.map((o) => o.orgId)].filter(isManualId));
  const former = new Set(files.formerIds.map((f) => f.formerId));
  const checkId = (at: string, column: string, id: string, isId: (id: string) => boolean, what: string) => {
    if (!isId(id)) problems.push(`${at}: ${column} ${JSON.stringify(id)} is not ${what}`);
    else if (former.has(id)) problems.push(`${at}: ${column} ${id} is in ${FILES.formerIds.name}`);
    else if (isManualId(id) && !made.has(id)) {
      problems.push(`${at}: ${column} ${id} is not in ${FILES[isPersonId(id) ? 'people' : 'orgs'].name}`);
    }
  };
  const isEither = (id: string) => isPersonId(id) || isOrgId(id);
  const EITHER = "a person's or organization's id";

  files.people.forEach((p, i) => {
    const at = lineOf('people', i);
    checkId(at, 'person_id', p.personId, isPersonId, "a person's id");
    if (p.name.trim() === '' && isManualId(p.personId)) problems.push(`${at}: no name`);
  });
  files.orgs.forEach((o, i) => {
    const at = lineOf('orgs', i);
    checkId(at, 'org_id', o.orgId, isOrgId, "an organization's id");
    if (o.kind !== '' || isManualId(o.orgId)) oneOf(at, 'kind', o.kind, ORG_KINDS);
    if (o.name.trim() === '' && isManualId(o.orgId)) problems.push(`${at}: no name`);
  });

  /** What each name is said to be: one person or organization alone, or several it includes. */
  const named = new Map<string, { at: string; verdict: Verdict }>();
  const checkLink = (at: string, name: string, link: { linkedId: string; verdict: Verdict }) => {
    checkId(at, 'linked_id', link.linkedId, isEither, EITHER);
    oneOf(at, 'verdict', link.verdict, VERDICTS);
    if (link.verdict === 'is_not') return;
    const other = named.get(name);
    if (other && (other.verdict === 'is' || link.verdict === 'is')) {
      problems.push(`${at}: disagrees with ${other.at}: a name that 'is' one is no other; one that lists several 'includes' each`);
    }
    named.set(name, { at, verdict: link.verdict });
  };
  files.hostLinks.forEach((l, i) => {
    const at = lineOf('hostLinks', i);
    if (!/^\d+$/.test(l.hostId)) problems.push(`${at}: host_id ${JSON.stringify(l.hostId)} is not a number`);
    checkLink(at, `host ${l.hostId}`, l);
  });
  files.cohostLinks.forEach((l, i) => {
    const at = lineOf('cohostLinks', i);
    if (!/^\d+$/.test(l.hostProfileId)) problems.push(`${at}: host_profile_id ${JSON.stringify(l.hostProfileId)} is not a number`);
    checkLink(at, `cohost ${l.hostProfileId}`, l);
  });
  const ignored = new Set(files.ignoredNames.map((n) => n.nameKey));
  files.nameLinks.forEach((l, i) => {
    const at = lineOf('nameLinks', i);
    if (l.nameKey.trim() === '') problems.push(`${at}: no name_key`);
    if (HOST_NAME_KEY.test(l.nameKey)) problems.push(`${at}: a host account goes in ${FILES.hostLinks.name}`);
    if (COHOST_NAME_KEY.test(l.nameKey)) problems.push(`${at}: a co-host goes in ${FILES.cohostLinks.name}`);
    if (l.addressKey === '' && l.verdict !== 'is_not' && ignored.has(l.nameKey)) {
      problems.push(`${at}: name_key ${l.nameKey} is in ${FILES.ignoredNames.name}`);
    }
    checkLink(at, `name ${l.nameKey}\t${l.addressKey}`, l);
  });
  files.ignoredNames.forEach((n, i) => {
    if (n.nameKey.trim() === '') problems.push(`${lineOf('ignoredNames', i)}: no name_key`);
  });
  files.orgRelations.forEach((r, i) => {
    const at = lineOf('orgRelations', i);
    checkId(at, 'linked_id', r.linkedId, isEither, EITHER);
    checkId(at, 'org_id', r.orgId, isOrgId, "an organization's id");
    oneOf(at, 'relation', r.relation, ORG_RELATIONS);
    oneOf(at, 'verdict', r.verdict, ['is', 'is_not']);
    if (r.linkedId === r.orgId) problems.push(`${at}: an organization related to itself`);
  });
  files.mailDrops.forEach((m, i) => {
    if (m.addressKey.trim() === '') problems.push(`${lineOf('mailDrops', i)}: no address_key`);
  });
  files.formerIds.forEach((f, i) => {
    const at = lineOf('formerIds', i);
    if (f.formerId.trim() === '') problems.push(`${at}: no former_id`);
    checkId(at, 'linked_id', f.linkedId, isEither, EITHER);
  });
  return problems;
}

/** Replace the row about the same thing as `fact`, or add it. */
export function setFact<F extends FileName>(files: NameFiles, file: F, fact: NameFiles[F][number]): void {
  const about = (f: object) => {
    const row = toRow(f);
    return FILES[file].key.map((column) => row[column]).join('\t');
  };
  const facts = files[file] as object[];
  const at = facts.findIndex((f) => about(f) === about(fact));
  if (at === -1) facts.push(fact);
  else facts[at] = fact;
}

/**
 * Make every fact about `from` one about `into`, and `from` a former id.
 * Where `into` has a fact about the same thing, its own holds. `review` is how
 * the reviewer knows the two are one, kept with `into` if nothing is yet.
 */
export function mergeIds(files: NameFiles, from: string, into: string, review: Review): void {
  if (from === into) throw new Error(`${from} is the same id twice`);
  if (!Object.values(files).some((facts) => (facts as object[]).some((fact) => Object.values(fact).includes(from)))) {
    throw new Error(`nothing is recorded about ${from}`);
  }
  if (files.formerIds.some((f) => f.formerId === from)) throw new Error(`${from} is already a former id`);
  const move = <T extends object>(facts: T[], about: (fact: T) => string): T[] => {
    const moved = new Map<string, T>();
    for (const own of [true, false]) {
      for (const fact of facts) {
        const isMoved = Object.values(fact).includes(from);
        if (isMoved === own) continue;
        const now = isMoved ? (Object.fromEntries(Object.entries(fact).map(([k, v]) => [k, v === from ? into : v])) as T) : fact;
        if (!moved.has(about(now))) moved.set(about(now), now);
      }
    }
    return [...moved.values()];
  };
  files.people = files.people.filter((p) => p.personId !== from);
  files.orgs = files.orgs.filter((o) => o.orgId !== from);
  if (isPersonId(into) && !files.people.some((p) => p.personId === into)) files.people.push({ personId: into, name: '', ...review });
  if (isOrgId(into) && !files.orgs.some((o) => o.orgId === into)) files.orgs.push({ orgId: into, kind: '', name: '', ...review });
  files.hostLinks = move(files.hostLinks, (l) => `${l.hostId}\t${l.linkedId}`);
  files.cohostLinks = move(files.cohostLinks, (l) => `${l.hostProfileId}\t${l.linkedId}`);
  files.nameLinks = move(files.nameLinks, (l) => `${l.nameKey}\t${l.addressKey}\t${l.linkedId}`);
  // What was a relation between the two is none.
  files.orgRelations = move(files.orgRelations, (r) => `${r.linkedId}\t${r.relation}\t${r.orgId}`).filter((r) => r.linkedId !== r.orgId);
  files.formerIds = [...files.formerIds.map((f) => (f.linkedId === from ? { ...f, linkedId: into } : f)), { formerId: from, linkedId: into }];
}
