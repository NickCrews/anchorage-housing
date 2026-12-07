/**
 * The rent model: ridge regression on log monthly rent. Features are built
 * from the training examples: categories seen fewer than `minAreaCount`
 * times are pooled, and a missing number gets an indicator and the
 * training mean. The interval comes from cross-validated residuals, so it
 * reflects error on offers the model did not see.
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
  /** YYYY-MM-DD; defaults to the latest training offer. */
  postedOn?: string | null;
}

export interface Estimate {
  estimate: number;
  low: number;
  high: number;
}

interface Design {
  names: string[];
  row(q: RentQuery): number[];
}

const bedroomLabel = (b: number | null | undefined) => (b === null || b === undefined ? 'unknown' : b >= 4 ? '4+' : String(Math.round(b)));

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
  const bedrooms = ['0', '1', '2', '3', '4+', 'unknown'];

  const names = ['intercept'];
  if (f.bedrooms) names.push(...bedrooms.map((b) => `bedrooms=${b}`));
  if (f.bathrooms) names.push('bathrooms', 'bathrooms_missing');
  if (f.sqft) names.push('log_sqft', 'sqft_missing');
  if (f.buildingKind) names.push(...kinds.map((k) => `building_kind=${k}`));
  if (f.area) names.push(...areas.map((a) => `area=${a}`));
  if (f.furnished) names.push('furnished', 'furnished_missing');
  if (f.utilitiesIncluded) names.push('utilities_included');
  if (f.postedYear) names.push('posted_year');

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
    return x;
  };
  return { names, row };
}

const toQuery = (e: Example): RentQuery => e;

export interface RentModel {
  coefficients: { name: string; value: number }[];
  /** Log-scale residual quantiles from cross-validation. */
  residualLow: number;
  residualHigh: number;
  n: number;
  predict(q: RentQuery): Estimate;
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
  return {
    coefficients: d.names.map((name, i) => ({ name, value: beta[i]! })),
    residualLow,
    residualHigh,
    n: examples.length,
    predict(q) {
      const log = predictLog(q);
      return { estimate: Math.exp(log), low: Math.exp(log + residualLow), high: Math.exp(log + residualHigh) };
    },
  };
}
