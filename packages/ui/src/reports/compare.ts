/** Dwellings or ads set side by side by area, for the reports that count them one by one. Counts of parcels that are alike are in `cells.ts`. */
import { int, pct1 } from '../format';
import { FEWEST, groupBy, type Dwelling } from '../owners/figures';
import type { Area, Areas } from './areas';
import type { BarRow } from './charts';

/** What one area has. */
export interface Group<T> {
  area: Area;
  /** None when there are too few to say anything of. */
  items: T[];
}

/** The items in each area, the one the report is about first. */
export const inAreas = <T>(items: T[], councilOf: (item: T) => string | null, { here, others }: Areas): Group<T>[] =>
  [here, ...others].map((area) => {
    const some = items.filter((item) => area.has(councilOf(item)));
    return { area, items: some.length >= FEWEST ? some : [] };
  });

/** The same areas with fewer of their items. */
export const narrowed = <T>(groups: Group<T>[], keep: (item: T) => boolean): Group<T>[] =>
  groups.map(({ area, items }) => {
    const some = items.filter(keep);
    return { area, items: some.length >= FEWEST ? some : [] };
  });

/** A kind, and those of it in each of the areas. */
export interface KindIn<T> {
  key: string;
  sets: T[][];
}

/** Every kind that some area has enough of to show: those in `order` first and in that order, or else those the first area has most of. */
export function kindsIn<T>(groups: Group<T>[], kind: (item: T) => string | null, order: readonly string[] = []): KindIn<T>[] {
  const sorted = groups.map((g) => groupBy(g.items, (item) => [kind(item)]));
  const place = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return [...new Set(sorted.flatMap((kinds) => [...kinds.keys()]))]
    .map((key) => ({ key, sets: sorted.map((kinds) => kinds.get(key) ?? []) }))
    .filter((k) => k.sets.some((set) => set.length >= FEWEST))
    .sort((a, b) => place(a.key) - place(b.key) || b.sets[0]!.length - a.sets[0]!.length || a.key.localeCompare(b.key));
}

/** What share of each area's dwellings are of each kind. */
export const kindShares = <D extends Dwelling>(groups: Group<D>[], kinds: KindIn<D>[], of: string): BarRow[] =>
  kinds.map(({ key, sets }) => ({
    key,
    name: key,
    dwellings: sets[0],
    marks: groups.map(({ area, items }, i) => {
      if (items.length === 0) return null;
      const [n, share] = [sets[i]!.length, sets[i]!.length / items.length];
      return { value: share, text: pct1(share), note: int(n), tip: `In ${area.name}, this is ${int(n)} of ${int(items.length)} ${of}, or ${pct1(share)}.` };
    }),
  }));
