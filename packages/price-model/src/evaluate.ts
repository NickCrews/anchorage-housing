/**
 * How well the models do on offers they did not see, against simple
 * baselines: the median rent for the bedroom count, and HUD's Fair Market
 * Rent for it. Asking prices are what is measured; what a dwelling rents
 * or sells for can differ.
 */

import { crossValidate, fitRent, parcelExamples, parcelSettings } from './rent.ts';
import { crossValidateSale, saleExamples } from './sale.ts';
import { foldOf, median, prepare, type Example } from './prepare.ts';
import type { FmrRow, OfferRow } from './rows.ts';
import type { ModelSettings } from './settings.ts';

export interface Metrics {
  n: number;
  /** Median of |estimate - actual| / actual. */
  medianAbsPctError: number;
  /** Mean of the same. */
  meanAbsPctError: number;
  /** Share of actual prices inside the interval; NaN for a baseline without one. */
  intervalCoverage: number;
}

function metrics(actual: readonly number[], estimate: readonly number[], low?: readonly number[], high?: readonly number[]): Metrics {
  const idx = actual.map((_, i) => i).filter((i) => Number.isFinite(estimate[i]!));
  const errors = idx.map((i) => Math.abs(estimate[i]! - actual[i]!) / actual[i]!);
  const inside = low && high ? idx.filter((i) => actual[i]! >= low[i]! && actual[i]! <= high[i]!).length / idx.length : NaN;
  return {
    n: idx.length,
    medianAbsPctError: median(errors),
    meanAbsPctError: errors.reduce((a, b) => a + b, 0) / errors.length,
    intervalCoverage: inside,
  };
}

const bedroomKey = (b: number | null) => (b === null ? 'unknown' : String(Math.min(4, Math.round(b))));

export interface Evaluation {
  rent: {
    model: Metrics;
    /** `model` on the offers matched to a parcel. */
    modelOnParcels: Metrics;
    /** The model that knows only the parcel's facts, on the same offers. Null with too few to fit. */
    parcelOnly: Metrics | null;
    bedroomMedian: Metrics; hudFmr: Metrics | null;
    dropped: Record<string, number>;
  };
  sale: { model: Metrics; dropped: Record<string, number>; offersWithParcel: number };
}

/** Fewest offers matched to a parcel that the parcel-only model is scored on. */
const MIN_PARCEL_OFFERS = 50;

/** Out-of-fold rents, with the interval a fit on every example gives. */
function rentPredictions(examples: readonly Example[], settings: ModelSettings) {
  const oof = crossValidate(examples, settings).map(Math.exp);
  const { residualLow, residualHigh } = fitRent(examples, settings);
  return {
    actual: examples.map((e) => e.price),
    oof,
    low: oof.map((p) => p * Math.exp(residualLow)),
    high: oof.map((p) => p * Math.exp(residualHigh)),
  };
}

export function evaluate(rows: readonly OfferRow[], fmr: readonly FmrRow[], settings: ModelSettings): Evaluation {
  const rent = prepare(rows, 'for_rent', settings);
  const ex = rent.examples;
  const { actual, oof, low, high } = rentPredictions(ex, settings);
  const onParcel = ex.map((e, i) => [e, i] as const).filter(([e]) => e.appraisedValue !== null).map(([, i]) => i);
  const pick = (values: readonly number[]) => onParcel.map((i) => values[i]!);
  const matched = parcelExamples(ex);
  const parcel = matched.length >= MIN_PARCEL_OFFERS ? rentPredictions(matched, parcelSettings(settings)) : null;

  const baseline = ex.map((e) => {
    const train = ex.filter((t) => foldOf(t.group, settings.folds) !== foldOf(e.group, settings.folds));
    const same = train.filter((t) => bedroomKey(t.bedrooms) === bedroomKey(e.bedrooms)).map((t) => t.price);
    return median(same.length ? same : train.map((t) => t.price));
  });

  let hud: Metrics | null = null;
  if (fmr.length) {
    const latest = Math.max(...fmr.map((r) => r.fiscal_year));
    const byBed = new Map(fmr.filter((r) => r.fiscal_year === latest).map((r) => [r.bedrooms, r.fair_market_rent]));
    const withBeds = ex.map((e, i) => [e, i] as [Example, number]).filter(([e]) => e.bedrooms !== null);
    hud = metrics(
      withBeds.map(([e]) => e.price),
      withBeds.map(([e]) => byBed.get(Math.min(4, Math.round(e.bedrooms!))) ?? NaN),
    );
  }

  const sale = prepare(rows, 'for_sale', settings);
  const usable = saleExamples(sale.examples, settings);
  const saleOof = crossValidateSale(sale.examples, settings);
  return {
    rent: {
      model: metrics(actual, oof, low, high),
      modelOnParcels: metrics(pick(actual), pick(oof), pick(low), pick(high)),
      parcelOnly: parcel && metrics(parcel.actual, parcel.oof, parcel.low, parcel.high),
      bedroomMedian: metrics(actual, baseline),
      hudFmr: hud,
      dropped: rent.dropped,
    },
    sale: {
      model: metrics(
        usable.map((e) => e.price),
        saleOof.map((o) => o.estimate),
        saleOof.map((o) => o.low),
        saleOof.map((o) => o.high),
      ),
      dropped: sale.dropped, offersWithParcel: usable.length },
  };
}

