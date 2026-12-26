/**
 * The sale model: asking price as a multiple of the Muni's appraised value,
 * from sale offers whose address matched a parcel or a condo building. The multiple
 * is the median for the parcel's type and community council when that cell
 * has `minAreaCount` offers, else for its type, else overall; the interval
 * is that cell's spread of multiples. An estimate for any parcel is its
 * appraised value times the multiple.
 */

import { foldOf, quantile, type Example } from './prepare.ts';
import type { ModelSettings } from './settings.ts';

export interface SaleQuery {
  appraisedValue: number;
  parcelType: string | null;
  area: string | null;
}

export interface SaleModel {
  /** The multiples behind each cell, keyed `type|area`, `type|` and `|`. */
  cells: { key: string; n: number; median: number; low: number; high: number }[];
  n: number;
  predict(q: SaleQuery): { estimate: number; low: number; high: number; cell: string };
}

/** Sale examples whose parcel's appraisal stands for the dwelling offered. */
export function saleExamples(examples: readonly Example[], settings: ModelSettings): Example[] {
  return examples.filter(
    (e) => e.appraisedValue !== null && e.appraisedValue > 10_000 && e.parcelType !== null && settings.saleParcelTypes.includes(e.parcelType),
  );
}

export function fitSale(examples: readonly Example[], settings: ModelSettings): SaleModel {
  const usable = saleExamples(examples, settings);
  const tail = (1 - settings.intervalCoverage) / 2;
  const groups = new Map<string, number[]>();
  for (const e of usable) {
    const ratio = e.price / e.appraisedValue!;
    for (const key of [`${e.parcelType ?? ''}|${e.area}`, `${e.parcelType ?? ''}|`, '|']) {
      groups.set(key, [...(groups.get(key) ?? []), ratio]);
    }
  }
  const cells = [...groups].map(([key, ratios]) => {
    const sorted = ratios.sort((a, b) => a - b);
    return { key, n: sorted.length, median: quantile(sorted, 0.5), low: quantile(sorted, tail), high: quantile(sorted, 1 - tail) };
  });
  const byKey = new Map(cells.map((c) => [c.key, c]));
  return {
    cells: cells.sort((a, b) => b.n - a.n),
    n: usable.length,
    predict(q) {
      for (const key of [`${q.parcelType ?? ''}|${q.area ?? ''}`, `${q.parcelType ?? ''}|`, '|']) {
        const cell = byKey.get(key);
        if (cell && cell.n >= (key === '|' ? 1 : settings.minAreaCount)) {
          return { estimate: q.appraisedValue * cell.median, low: q.appraisedValue * cell.low, high: q.appraisedValue * cell.high, cell: key };
        }
      }
      throw new Error('no sale offers to estimate from');
    },
  };
}

/** Out-of-fold sale estimates for `saleExamples(examples)`, in order; NaN where a fold had no training data. */
export function crossValidateSale(examples: readonly Example[], settings: ModelSettings): { estimate: number; low: number; high: number }[] {
  const usable = saleExamples(examples, settings);
  return usable.map((e) => {
    const fold = foldOf(e.group, settings.folds);
    const train = usable.filter((t) => foldOf(t.group, settings.folds) !== fold);
    if (!train.length) return { estimate: NaN, low: NaN, high: NaN };
    return fitSale(train, settings).predict({ appraisedValue: e.appraisedValue!, parcelType: e.parcelType, area: e.area });
  });
}
