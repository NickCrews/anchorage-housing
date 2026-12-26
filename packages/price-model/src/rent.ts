/**
 * The rent model: ridge regression on log monthly rent. Features are built
 * from the training examples: categories seen fewer than `minAreaCount`
 * times are pooled, and a missing number gets an indicator and the
 * training mean. The interval comes from cross-validated residuals, so it
 * reflects error on offers the model did not see.
 *
 * `fitRent` learns from every offer and prices a dwelling whose size is
 * known. `fitParcelRent` knows only what the Muni records of a parcel, which
 * leaves out bedrooms, so that any parcel can be priced.
 */

import { dot, fitRidge } from './ridge.ts';
import { foldOf, quantile, type Example } from './prepare.ts';
import type { ModelSettings } from './settings.ts';

export interface RentQuery {
  bedrooms: number | null;
  bathrooms?: number | null;
  sqft?: number | null;
  buildingKind?: string | null;
  /** A community council, or a market name. */
  area?: string | null;
  furnished?: boolean | null;
  utilitiesIncluded?: boolean | null;
  /** The parcel's facts; its values are for all its dwellings together. */
  landValue?: number | null;
  buildingValue?: number | null;
  livingUnits?: number | null;
  yearBuilt?: number | null;
  parcelType?: string | null;
  /** YYYY-MM-DD; defaults to the latest training offer. */
  postedOn?: string | null;
}

export interface Estimate {
  estimate: number;
  low: number;
  high: number;
}

type Feature = keyof ModelSettings['features'];

/**
 * What a column is explained as. `parcel` is the parcel's type and whether there is a
 * record at all: a parcel's numbers are all missing together, so how the model splits
 * their indicators between them means nothing.
 */
export type FactorName = Feature | 'parcel';

interface Design {
  names: string[];
  /** What each column is explained as; null for the intercept. */
  factors: (FactorName | null)[];
  row(q: RentQuery): number[];
}

const bedroomLabel = (b: number | null | undefined) => (b === null || b === undefined ? 'unknown' : b >= 4 ? '4+' : String(Math.round(b)));

/** A parcel's dwellings; null when the Muni counts none, as on a parcel of shops or a mobile home park. */
const dwellings = (q: RentQuery) => (q.livingUnits ? q.livingUnits : null);

/** The parcel's numbers as the model reads them, null where it has none. */
const PARCEL_NUMBERS: { feature: keyof ModelSettings['features']; name: string; value(q: RentQuery): number | null }[] = [
  { feature: 'landValue', name: 'log_land_value_per_dwelling', value: (q) => perDwelling(q.landValue, q) },
  { feature: 'buildingValue', name: 'log_building_value_per_dwelling', value: (q) => perDwelling(q.buildingValue, q) },
  { feature: 'livingUnits', name: 'log_dwellings', value: (q) => (dwellings(q) ? Math.log(dwellings(q)!) : null) },
  { feature: 'yearBuilt', name: 'decades_since_1980', value: (q) => (q.yearBuilt ? (q.yearBuilt - 1980) / 10 : null) },
];

function perDwelling(value: number | null | undefined, q: RentQuery): number | null {
  return value && value > 1000 && dwellings(q) ? Math.log(value / dwellings(q)!) : null;
}

function design(train: readonly Example[], settings: ModelSettings): Design {
  const f = settings.features;
  const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
  const baths = train.map((e) => e.bathrooms).filter((v): v is number => v !== null);
  const logSqft = train.map((e) => e.sqft).filter((v): v is number => v !== null && v > 100).map(Math.log);
  const meanBaths = mean(baths);
  const meanLogSqft = mean(logSqft);
  const years = train.map((e) => Number(e.postedOn.slice(0, 4)));
  const meanYear = mean(years);

  const counts = (values: string[]) => values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<string, number>());
  const areaCounts = counts(train.map((e) => e.area));
  const areas = [...areaCounts].filter(([, n]) => n >= settings.minAreaCount).map(([a]) => a).sort();
  const kinds = [...counts(train.map((e) => e.buildingKind ?? 'unknown'))].filter(([, n]) => n >= 5).map(([k]) => k).sort();
  const parcelTypes = [...counts(train.map((e) => e.parcelType ?? 'unknown'))].filter(([, n]) => n >= 5).map(([t]) => t).sort();
  const numbers = PARCEL_NUMBERS.filter((p) => f[p.feature]).map((p) => {
    const known = train.map((e) => p.value(e)).filter((v): v is number => v !== null);
    return { ...p, mean: mean(known) };
  });
  const bedrooms = ['0', '1', '2', '3', '4+', 'unknown'];

  const names = ['intercept'];
  const factors: (FactorName | null)[] = [null];
  const add = (feature: Feature, ...columns: string[]) => {
    if (!f[feature]) return;
    names.push(...columns);
    const ofParcel = (column: string) => feature === 'parcelType' || (column.endsWith('_missing') && PARCEL_NUMBERS.some((p) => p.feature === feature));
    factors.push(...columns.map((c) => (ofParcel(c) ? 'parcel' : feature)));
  };
  add('bedrooms', ...bedrooms.map((b) => `bedrooms=${b}`));
  add('bathrooms', 'bathrooms', 'bathrooms_missing');
  add('sqft', 'log_sqft', 'sqft_missing');
  add('buildingKind', ...kinds.map((k) => `building_kind=${k}`));
  add('area', ...areas.map((a) => `area=${a}`));
  add('furnished', 'furnished', 'furnished_missing');
  add('utilitiesIncluded', 'utilities_included');
  add('postedYear', 'posted_year');
  add('parcelType', ...parcelTypes.map((t) => `parcel_type=${t}`));
  for (const p of numbers) add(p.feature, p.name, `${p.name}_missing`);

  const row = (q: RentQuery): number[] => {
    const x = [1];
    if (f.bedrooms) x.push(...bedrooms.map((b) => (bedroomLabel(q.bedrooms) === b ? 1 : 0)));
    if (f.bathrooms) x.push(q.bathrooms ?? meanBaths, q.bathrooms == null ? 1 : 0);
    if (f.sqft) {
      const ok = q.sqft != null && q.sqft > 100;
      x.push(ok ? Math.log(q.sqft!) - meanLogSqft : 0, ok ? 0 : 1);
    }
    if (f.buildingKind) x.push(...kinds.map((k) => ((q.buildingKind ?? 'unknown') === k ? 1 : 0)));
    if (f.area) x.push(...areas.map((a) => (q.area === a ? 1 : 0)));
    if (f.furnished) x.push(q.furnished ? 1 : 0, q.furnished == null ? 1 : 0);
    if (f.utilitiesIncluded) x.push(q.utilitiesIncluded ? 1 : 0);
    if (f.postedYear) x.push(q.postedOn ? Number(q.postedOn.slice(0, 4)) - meanYear : Math.max(...years) - meanYear);
    if (f.parcelType) x.push(...parcelTypes.map((t) => ((q.parcelType ?? 'unknown') === t ? 1 : 0)));
    for (const p of numbers) {
      const v = p.value(q);
      x.push(v === null ? 0 : v - p.mean, v === null ? 1 : 0);
    }
    return x;
  };
  return { names, factors, row };
}

const toQuery = (e: Example): RentQuery => e;

export interface RentModel {
  coefficients: { name: string; value: number }[];
  /** Log-scale residual quantiles from cross-validation. */
  residualLow: number;
  residualHigh: number;
  n: number;
  predict(q: RentQuery): Estimate;
  /**
   * How `predict` reaches its estimate: the training offers' typical rent (their
   * geometric mean), and what each fact multiplies it by, against the average
   * training offer. Their product is the estimate.
   */
  explain(q: RentQuery): { typical: number; factors: { name: FactorName; factor: number }[] };
}

function fitPoint(train: readonly Example[], settings: ModelSettings) {
  const d = design(train, settings);
  const beta = fitRidge(train.map((e) => d.row(toQuery(e))), train.map((e) => Math.log(e.price)), settings.ridgeLambda);
  return { d, beta, predictLog: (q: RentQuery) => dot(d.row(q), beta) };
}

/** Out-of-fold predictions on the log scale, in example order. */
export function crossValidate(examples: readonly Example[], settings: ModelSettings): number[] {
  const predictions = new Array<number>(examples.length).fill(NaN);
  for (let fold = 0; fold < settings.folds; fold++) {
    const train = examples.filter((e) => foldOf(e.group, settings.folds) !== fold);
    if (train.length < 10) continue;
    const { predictLog } = fitPoint(train, settings);
    examples.forEach((e, i) => {
      if (foldOf(e.group, settings.folds) === fold) predictions[i] = predictLog(toQuery(e));
    });
  }
  return predictions;
}

export function fitRent(examples: readonly Example[], settings: ModelSettings): RentModel {
  if (examples.length < 10) throw new Error(`only ${examples.length} rent examples; loosen the settings`);
  const oof = crossValidate(examples, settings);
  const residuals = examples.map((e, i) => Math.log(e.price) - oof[i]!).filter(Number.isFinite).sort((a, b) => a - b);
  const tail = (1 - settings.intervalCoverage) / 2;
  const residualLow = quantile(residuals, tail);
  const residualHigh = quantile(residuals, 1 - tail);
  const { d, beta, predictLog } = fitPoint(examples, settings);
  const rows = examples.map((e) => d.row(e));
  const average = d.names.map((_, j) => rows.reduce((sum, row) => sum + row[j]!, 0) / rows.length);
  return {
    coefficients: d.names.map((name, i) => ({ name, value: beta[i]! })),
    residualLow,
    residualHigh,
    n: examples.length,
    predict(q) {
      const log = predictLog(q);
      return { estimate: Math.exp(log), low: Math.exp(log + residualLow), high: Math.exp(log + residualHigh) };
    },
    explain(q) {
      const effects = new Map<FactorName, number>();
      d.row(q).forEach((x, j) => {
        const name = d.factors[j];
        if (name) effects.set(name, (effects.get(name) ?? 0) + beta[j]! * (x - average[j]!));
      });
      return { typical: Math.exp(dot(average, beta)), factors: [...effects].map(([name, log]) => ({ name, factor: Math.exp(log) })) };
    },
  };
}

/** `settings` with only the features the Muni's records give for any parcel. */
export function parcelSettings(settings: ModelSettings): ModelSettings {
  const f = settings.features;
  return {
    ...settings,
    features: { ...f, bedrooms: false, bathrooms: false, sqft: false, buildingKind: false, furnished: false, utilitiesIncluded: false },
  };
}

/** The offers `fitParcelRent` learns from: those matched to a parcel. */
export function parcelExamples(examples: readonly Example[]): Example[] {
  return examples.filter((e) => e.appraisedValue !== null);
}

/** Rent from a parcel's facts alone, fitted on the offers matched to one. */
export function fitParcelRent(examples: readonly Example[], settings: ModelSettings): RentModel {
  return fitRent(parcelExamples(examples), parcelSettings(settings));
}
