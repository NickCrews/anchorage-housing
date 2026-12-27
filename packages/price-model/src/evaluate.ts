/**
 * How well the models do on offers they did not see, against simple
 * baselines: the median rent for the bedroom count, and HUD's Fair Market
 * Rent for it. Asking prices are what is measured; what a dwelling rents
 * or sells for can differ.
 *
 * Every rent figure is for the offers matched to a parcel, since a parcel is what
 * is known of every dwelling. The model is told of each only what the figure is
 * named for, whatever its post said.
 */

import { conversionQuery, convertible, mixWeights, type StrDwellingRow } from './conversions.ts';
import { foldOf, median, prepare, type Example } from './prepare.ts';
import { fitRent, KNOWN, type Known, type RentModel } from './rent.ts';
import type { FmrRow, OfferRow } from './rows.ts';
import { crossValidateSale, saleExamples } from './sale.ts';
import type { ModelSettings } from './settings.ts';

export interface Metrics {
  n: number;
  /** Median of |estimate - actual| / actual. */
  medianAbsPctError: number;
  /** Mean of the same. */
  meanAbsPctError: number;
  /**
   * The sum of the estimates over the sum of the actual prices, less 1: how far off
   * an average over many dwellings is.
   */
  bias: number;
}

/** `weights`: how much each counts; the same by default. An estimate that is NaN is left out. */
export function metrics(actual: readonly number[], estimate: readonly number[], weights?: readonly number[]): Metrics {
  const scored = actual
    .map((a, i) => ({ actual: a, estimate: estimate[i]!, error: Math.abs(estimate[i]! - a) / a, weight: weights?.[i] ?? 1 }))
    .filter((s) => Number.isFinite(s.estimate) && s.weight > 0)
    .sort((a, b) => a.error - b.error);
  const sum = (value: (s: (typeof scored)[number]) => number) => scored.reduce((total, s) => total + s.weight * value(s), 0);
  const total = sum(() => 1);
  return {
    n: scored.length,
    medianAbsPctError: weightedMedian(scored.map((s) => [s.error, s.weight]), total),
    meanAbsPctError: sum((s) => s.error) / total,
    bias: sum((s) => s.estimate) / sum((s) => s.actual) - 1,
  };
}

/** Of `[value, weight]` pairs sorted by value. The middle two are averaged when they split the weight evenly. */
function weightedMedian(sorted: readonly (readonly [number, number])[], total: number): number {
  let below = 0;
  for (let i = 0; i < sorted.length; i++) {
    const [value, weight] = sorted[i]!;
    below += weight;
    if (Math.abs(below - total / 2) < 1e-9 * total && i + 1 < sorted.length) return (value + sorted[i + 1]![0]) / 2;
    if (below > total / 2) return value;
  }
  return NaN;
}

export interface Scores {
  /** The model, by what it is told of each dwelling. */
  model: Record<Known, Metrics>;
  bedroomMedian: Metrics;
  hudFmr: Metrics | null;
}

export interface Evaluation {
  rent: {
    /** On the offers matched to a parcel, each counted once. */
    matched: Scores;
    /** The same offers, counted so they are of the kinds and sizes short-term rentals are. Null without any. */
    likeStrs: Scores | null;
    /** The model on the offers that matched no parcel, told all they say. */
    unmatched: Metrics;
    examples: number;
    dropped: Record<string, number>;
  };
  sale: { model: Metrics; intervalCoverage: number; dropped: Record<string, number>; offersWithParcel: number };
}

const bedroomKey = (b: number | null) => (b === null ? 'unknown' : String(Math.min(4, Math.round(b))));

/** The median rent of the offers in other folds with as many bedrooms. */
function bedroomMedians(examples: readonly Example[], scored: readonly Example[], folds: number): number[] {
  return scored.map((e) => {
    const train = examples.filter((t) => foldOf(t.group, folds) !== foldOf(e.group, folds));
    const same = train.filter((t) => bedroomKey(t.bedrooms) === bedroomKey(e.bedrooms));
    return median((same.length ? same : train).map((t) => t.price));
  });
}

const knownLevels = Object.keys(KNOWN) as Known[];
const byKnown = <T>(value: (known: Known) => T) => Object.fromEntries(knownLevels.map((k) => [k, value(k)])) as Record<Known, T>;

export function evaluate(
  rows: readonly OfferRow[],
  fmr: readonly FmrRow[],
  settings: ModelSettings,
  strs: readonly StrDwellingRow[] = [],
  /** The rent model of these rows and settings, when it is already fitted. */
  fitted?: RentModel,
): Evaluation {
  const rent = prepare(rows, 'for_rent', settings);
  const model = fitted ?? fitRent(rent.examples, settings);
  const on = model.examples.map((e, i) => [e, i] as const).filter(([e]) => e.appraisedValue !== null);
  const scored = on.map(([e]) => e);
  const actual = scored.map((e) => e.price);
  const estimates = byKnown((known) => {
    const all = model.heldOut(KNOWN[known]);
    return on.map(([, i]) => all[i]!);
  });
  const medians = bedroomMedians(model.examples, scored, settings.folds);
  const latest = Math.max(...fmr.map((r) => r.fiscal_year));
  const byBedrooms = new Map(fmr.filter((r) => r.fiscal_year === latest).map((r) => [r.bedrooms, r.fair_market_rent]));
  const hud = scored.map((e) => (e.bedrooms === null ? NaN : (byBedrooms.get(Math.min(4, Math.round(e.bedrooms))) ?? NaN)));
  const scores = (weights?: readonly number[]): Scores => ({
    model: byKnown((known) => metrics(actual, estimates[known], weights)),
    bedroomMedian: metrics(actual, medians, weights),
    hudFmr: fmr.length ? metrics(actual, hud, weights) : null,
  });
  const queries = convertible(strs).map(conversionQuery);

  const loose = model.examples.map((e, i) => [e, i] as const).filter(([e]) => e.appraisedValue === null);
  const told = model.heldOut();

  const sale = prepare(rows, 'for_sale', settings);
  const usable = saleExamples(sale.examples, settings);
  const saleOof = crossValidateSale(sale.examples, settings);
  return {
    rent: {
      matched: scores(),
      likeStrs: queries.length && scored.length ? scores(mixWeights(scored, queries)) : null,
      unmatched: metrics(loose.map(([e]) => e.price), loose.map(([, i]) => told[i]!)),
      examples: model.examples.length,
      dropped: rent.dropped,
    },
    sale: {
      model: metrics(usable.map((e) => e.price), saleOof.map((o) => o.estimate)),
      intervalCoverage: shareInside(usable.map((e) => e.price), saleOof.map((o) => o.low), saleOof.map((o) => o.high)),
      dropped: sale.dropped,
      offersWithParcel: usable.length,
    },
  };
}

function shareInside(actual: readonly number[], low: readonly number[], high: readonly number[]): number {
  const tested = actual.map((a, i) => ({ a, low: low[i]!, high: high[i]! })).filter((t) => Number.isFinite(t.low));
  return tested.filter((t) => t.a >= t.low && t.a <= t.high).length / tested.length;
}
