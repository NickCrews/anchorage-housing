import { FEWEST, groupBy } from '../../owners/figures';
import type { Band, HomesRow } from '../../queries/ownership';

export const homesIn = (rows: HomesRow[]): number => rows.reduce((sum, r) => sum + r.homes, 0);
export const livedIn = (rows: HomesRow[]): number => rows.reduce((sum, r) => sum + r.lived_in, 0);
/** The share of the dwellings that `has` keeps. */
export const shareOf = (rows: HomesRow[], has: (row: HomesRow) => boolean): number => homesIn(rows.filter(has)) / Math.max(homesIn(rows), 1);

export interface Group {
  key: string;
  rows: HomesRow[];
  homes: number;
}
/** The dwellings of each kind, those with most first. Without those that have no kind. */
export function groupsBy(rows: HomesRow[], kind: (row: HomesRow) => string | null): Group[] {
  return [...groupBy(rows, (r) => [kind(r)])]
    .map(([key, rows]) => ({ key, rows, homes: homesIn(rows) }))
    .sort((a, b) => b.homes - a.homes);
}

export const BAND_NAMES: Record<Band, string> = { 1: '1 home', 2: '2 to 4 homes', 5: '5 to 19 homes', 20: '20 to 99 homes', 100: '100 or more homes' };

export const KIND_NAMES: Record<string, string> = { person: 'A person or couple', trust: 'A trust', company: 'A company', nonprofit: 'A nonprofit', government: 'A government' };

/** What the neighborhoods can be compared by. */
export const MEASURES = [
  { value: 'lived', label: 'Lived in by the owner', of: (rows: HomesRow[]) => livedIn(rows) / Math.max(homesIn(rows), 1) },
  { value: 'large', label: 'Owner has 20 or more homes', of: (rows: HomesRow[]) => shareOf(rows, (r) => r.band >= 20) },
  { value: 'company', label: 'Owned by a company', of: (rows: HomesRow[]) => shareOf(rows, (r) => r.kind === 'company') },
  { value: 'outside', label: "Owner's mail goes outside Alaska", of: (rows: HomesRow[]) => shareOf(rows, (r) => r.mail === 'outside') },
] as const;
export type Measure = (typeof MEASURES)[number]['value'];

/** Each neighborhood with enough dwellings, by a measure, highest first. */
export function placesBy(rows: HomesRow[], measure: Measure): (Group & { share: number })[] {
  const { of } = MEASURES.find((m) => m.value === measure)!;
  return groupsBy(rows, (r) => r.council)
    .filter((g) => g.homes >= FEWEST)
    .map((g) => ({ ...g, share: of(g.rows) }))
    .sort((a, b) => b.share - a.share);
}

const KEEP = new Set(['LLC', 'LP', 'LLP', 'VOA', 'DBA', 'NHT', 'CAF', 'AK', 'II', 'III', 'IV', 'IT', 'LS']);
/** An owner's name as the Muni writes it, 'BIRCH HOMES LLC  % LEE ANN', in ordinary capitals and without what follows a gap: 'Birch Homes LLC'. */
export function ownerName(name: string): string {
  // The records cut long names, some within LLC.
  const main = name.split(/\s{2,}/)[0]!.replace(/\sLL?$/, '');
  if (/[a-z]{2}/.test(main)) return main;
  return main.replace(/[A-Z']+/g, (word) => (KEEP.has(word) || word.length === 1 ? word : word[0]! + word.slice(1).toLowerCase()));
}
