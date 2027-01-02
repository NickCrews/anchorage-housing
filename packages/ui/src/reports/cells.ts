/** Figures summed from counts of dwellings or parcels that are alike (`queries/stock.ts`, `queries/taxes.ts`). */
import { int, pct1 } from '../format';
import { FEWEST } from '../owners/figures';
import type { Area, Areas } from './areas';
import type { Bar, BarRow } from './charts';
import { total } from './dwellings';

interface Cell {
  council: string | null;
}

/** The cells in each of the areas. */
export const cellsIn = <C extends Cell>(cells: C[], { here, others }: Areas): { mine: C[]; theirs: C[][] } => {
  const within = (area: Area) => cells.filter((c) => area.has(c.council));
  return { mine: within(here), theirs: others.map(within) };
};

/** The sum of `amount` for each value of `key`. */
export function sumBy<C, K>(cells: C[], key: (c: C) => K, amount: (c: C) => number): Map<K, number> {
  const sums = new Map<K, number>();
  for (const c of cells) sums.set(key(c), (sums.get(key(c)) ?? 0) + amount(c));
  return sums;
}

/** The councils with enough of `amount` to show, by name. */
export const councilsOf = <C extends Cell>(cells: C[], amount: (c: C) => number): string[] =>
  [...sumBy(cells, (c) => c.council, amount)].flatMap(([council, n]) => (council !== null && n >= FEWEST ? [council] : [])).sort((a, b) => a.localeCompare(b));

/** A share as a percent, with a decimal where a whole one would hide the difference. */
export const share = (n: number) => (Number.isNaN(n) ? '—' : n !== 0 && Math.abs(n) < 0.095 ? `${(100 * n).toFixed(1)}%` : pct1(n));

/** `28th highest of 35`, for the place of a row in a list sorted from the highest. */
export function rankOf(index: number, of: number): string {
  const n = index + 1;
  const end = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
  return n === 1 ? `highest of ${of}` : `${n}${end} highest of ${of}`;
}

/** `Condos`, `condos`: a name inside a sentence. */
export const lower = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

/** ` In Girdwood, it is 45%; in the rest of the Muni, 50%.`, a sentence to follow the one about the area. It leaves out the areas without a text. */
export function compared(others: { name: string }[], texts: (string | null | undefined)[], says = 'it is'): string {
  const parts = others.flatMap((area, i) => (texts[i] ? [{ name: area.name, text: texts[i] }] : []));
  return parts.length === 0 ? '' : ` ${parts.map(({ name, text }, i) => (i === 0 ? `In ${name}, ${says && `${says} `}${text}` : `in ${name}, ${text}`)).join('; ')}.`;
}

/** `45% in Girdwood, 50% in the rest of the Muni`, a note under a figure, or nothing when no area is compared. */
export const beside = (others: { name: string }[], texts: (string | null | undefined)[]): string | undefined => others.flatMap((area, i) => (texts[i] ? [`${texts[i]} in ${area.name}`] : [])).join(', ') || undefined;

/** The texts of a row's marks for the areas compared with. */
export const theirTexts = (row: BarRow | undefined): (string | undefined)[] => row?.marks.slice(1).map((m) => m?.text) ?? [];

/** A row that has a mark for the area itself, whatever the others have. */
export type AreaRow = Omit<BarRow, 'marks'> & { marks: readonly [Bar, ...(Bar | null)[]] };

/** Rows from the highest, by their first mark. */
export const ranked = <R extends BarRow>(rows: R[]): R[] => rows.toSorted((a, b) => b.marks[0]!.value - a.marks[0]!.value);

/** Each kind's share of the whole in every area. Kinds that no area has are left out. */
export function shareRows<C extends Cell, K extends string>(
  cells: C[],
  areas: Areas,
  kinds: readonly { key: K; name: string; about?: string }[],
  parts: (c: C) => Partial<Record<K, number>>,
  words: { amount?: (n: number) => string; of: string },
): AreaRow[] {
  const { mine, theirs } = cellsIn(cells, areas);
  const { amount = int, of } = words;
  const amounts = [mine, ...theirs].map((some) => {
    const sums = new Map(kinds.map((k) => [k.key, total(some, (c) => parts(c)[k.key] ?? 0)]));
    return { sums, all: total([...sums.values()], (n) => n) };
  });
  return kinds.flatMap(({ key, name, about }): AreaRow[] => {
    if (amounts.every((a) => a.sums.get(key) === 0)) return [];
    const markOf = ({ sums, all }: (typeof amounts)[number], area: Area): Bar => {
      const n = sums.get(key)!;
      const value = all > 0 ? n / all : 0;
      return { value, text: share(value), note: amount(n), tip: `In ${area.name}, this is ${amount(n)} of ${amount(all)} ${of}, or ${share(value)}.` };
    };
    const [first, ...rest] = amounts as [(typeof amounts)[number], ...typeof amounts];
    return [{ key, name, help: about, marks: [markOf(first, areas.here), ...rest.map((a, i) => (a.all > 0 ? markOf(a, areas.others[i]!) : null))] }];
  });
}
