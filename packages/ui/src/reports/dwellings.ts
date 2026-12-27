import { rentQueryOf, type ParcelRow } from '@anchorage-housing/price-model/parcel';
import type { RentModel } from '@anchorage-housing/price-model/rent';

import { FEWEST, groupBy, type Data, type Dwelling } from '../owners/figures';
import type { CouncilMonth, Facts } from '../queries/dwellings';

/** One listed dwelling: whose it is, what it is, and what it earns. */
export type Listed = Dwelling &
  Omit<Facts, 'id'> & {
    /** Estimated earnings in 30 nights, over the finished months on record. Null with too few nights to say. */
    monthly: number | null;
  };

export interface Listings {
  owners: Data;
  dwellings: Listed[];
}

/** A month over some councils. */
export type Month = Omit<CouncilMonth, 'council'>;

/** An amount over some nights as the amount in 30 of them. */
export const inMonth = (amount: number, nights: number) => (30 * amount) / nights;

/** The value a share `q` of `values` are at or under, 0 with none. */
export function quantile(values: number[], q: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  const at = q * (sorted.length - 1);
  const [low, high] = [sorted[Math.floor(at)] ?? 0, sorted[Math.ceil(at)] ?? 0];
  return low + (high - low) * (at - Math.floor(at));
}

/** The low quarter, the middle and the high quarter of `values`. */
export const spread = (values: number[]) => ({ low: quantile(values, 0.25), middle: quantile(values, 0.5), high: quantile(values, 0.75) });

export const total = <T>(items: T[], value: (item: T) => number) => items.reduce((sum, item) => sum + value(item), 0);

/** The part of all the money that the top `share` of `amounts` bring in. */
export function topShare(amounts: number[], share: number): number {
  const sorted = amounts.toSorted((a, b) => b - a);
  const all = total(sorted, (n) => n);
  return all ? total(sorted.slice(0, Math.round(share * sorted.length)), (n) => n) / all : 0;
}

/** Items in bins of `step` from `from`, with everything past `bins` of them in the last one. */
export function binned<T>(items: T[], value: (item: T) => number, { from, step, bins }: { from: number; step: number; bins: number }): { at: number; items: T[] }[] {
  const out = Array.from({ length: bins }, (_, i) => ({ at: from + i * step, items: [] as T[] }));
  for (const item of items) out[Math.min(bins - 1, Math.max(0, Math.floor((value(item) - from) / step)))]!.items.push(item);
  return out;
}

/** Those of each kind, the kinds in `order` first and in that order, or else the largest first. Kinds with too few to show are left out. */
export function kindsOf(dwellings: Listed[], kind: (d: Listed) => string | null, order: readonly string[] = []): { key: string; dwellings: Listed[] }[] {
  const place = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return [...groupBy(dwellings, (d) => [kind(d)])]
    .map(([key, dwellings]) => ({ key, dwellings }))
    .filter((k) => k.dwellings.length >= FEWEST)
    .sort((a, b) => place(a.key) - place(b.key) || b.dwellings.length - a.dwellings.length || a.key.localeCompare(b.key));
}

export const SIZES = ['Studio', '1 bedroom', '2 bedrooms', '3 bedrooms', '4 bedrooms', '5 or more bedrooms', 'Rooms only'];
export const sizeOf = ({ isWhole, bedrooms }: Listed) =>
  !isWhole ? 'Rooms only' : bedrooms === null ? null : bedrooms >= 5 ? SIZES[5]! : SIZES[bedrooms]!;

export function monthsOf(rows: CouncilMonth[]): Month[] {
  const months = new Map<number, Month>();
  for (const row of rows) {
    const sum = months.get(row.month);
    if (!sum) months.set(row.month, { ...row });
    else for (const key of ['dwellings', 'revenue', 'low', 'high', 'nights', 'booked', 'offered'] as const) sum[key] += row[key];
  }
  return [...months.values()].sort((a, b) => a.month - b.month);
}

export function rentsOf(model: Pick<RentModel, 'predict'>, dwellings: Listed[], parcels: (ParcelRow & { id: string })[]): Map<string, number> {
  const parcelOf = new Map(parcels.map((p) => [p.id, p]));
  return new Map(
    dwellings.flatMap((d) => {
      const parcel = parcelOf.get(d.id);
      return parcel && d.isWhole && d.bedrooms !== null ? [[d.id, model.predict({ ...rentQueryOf(parcel), bedrooms: d.bedrooms }).estimate]] : [];
    }),
  );
}

/** Months with calendars for most of their nights. The first on record can hold only its last few. */
export const isCovered = (month: Month) => month.nights >= 20 * month.dwellings;

/** Whether any of June to August, the busiest season, is among these months. */
export const hasSummer = (months: Month[]) => months.some((m) => [5, 6, 7].includes(new Date(m.month).getUTCMonth()));

/** Each share of what guests pay that dwellings in a kind bring in, largest first. Every kind is kept. */
export function moneyBy<K extends string>(dwellings: Listed[], kind: (d: Listed) => K): { key: K; dwellings: Listed[]; share: number }[] {
  const all = total(dwellings, (d) => d.revenue);
  return [...groupBy(dwellings, (d) => [kind(d)])]
    .map(([key, dwellings]) => ({ key: key as K, dwellings, share: all ? total(dwellings, (d) => d.revenue) / all : 0 }))
    .sort((a, b) => b.share - a.share);
}
