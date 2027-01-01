/** Figures summed from counts of dwellings or parcels that are alike (`queries/stock.ts`, `queries/taxes.ts`). */
import { int, pct1 } from '../format';
import { FEWEST } from '../owners/figures';
import type { Area, Areas } from './areas';
import type { BarRow } from './charts';
import { total } from './dwellings';

interface Cell {
  council: string | null;
}

/** The cells in each of the two areas. */
export const cellsIn = <C extends Cell>(cells: C[], { here, there }: Areas): { mine: C[]; theirs: C[] | null } => ({
  mine: cells.filter((c) => here.has(c.council)),
  theirs: there && cells.filter((c) => there.has(c.council)),
});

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

/** ` In the rest of the Muni, it is 45%.`, a sentence to follow the one about the area, or nothing when no area is compared. */
export const compared = (there: Area | null, text: string | null, says = 'it is') => (there && text !== null ? ` In ${there.name}, ${says} ${text}.` : '');

/** The key to a chart's marks for the other area. */
export const sameIn = (there: Area | null, what = 'share') => (there ? `The same ${what} in ${there.name}` : undefined);

/** Each kind's share of the whole in one area, beside its share in the other. Kinds that neither has are left out. */
export function shareRows<C extends Cell, K extends string>(
  cells: C[],
  areas: Areas,
  kinds: readonly { key: K; name: string; about?: string }[],
  parts: (c: C) => Partial<Record<K, number>>,
  words: { amount?: (n: number) => string; of: string },
): BarRow[] {
  const { mine, theirs } = cellsIn(cells, areas);
  const { amount = int, of } = words;
  const amounts = (some: C[]) => {
    const sums = new Map(kinds.map((k) => [k.key, total(some, (c) => parts(c)[k.key] ?? 0)]));
    return { sums, all: total([...sums.values()], (n) => n) };
  };
  const a = amounts(mine);
  const b = theirs && amounts(theirs);
  return kinds.flatMap(({ key, name, about }): BarRow[] => {
    const n = a.sums.get(key)!;
    const other = b && b.all > 0 ? b.sums.get(key)! / b.all : undefined;
    if (n === 0 && !other) return [];
    const mineShare = a.all > 0 ? n / a.all : 0;
    return [
      {
        key,
        name,
        value: mineShare,
        text: share(mineShare),
        note: amount(n),
        other,
        help: about,
        tip: `In ${areas.here.name}, this is ${amount(n)} of ${amount(a.all)} ${of}, or ${share(mineShare)}.${compared(areas.there, other === undefined ? null : share(other))}`,
      },
    ];
  });
}
