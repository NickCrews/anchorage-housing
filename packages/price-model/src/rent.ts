/**
 * The rent model: what a dwelling rents for, from what the Muni records of its
 * parcel and whatever else is known of it.
 *
 * It learns how log rent, the parcel's facts and the dwelling's details vary
 * together (`gaussian.ts`). A detail that is not known is left out, and what the
 * parcel suggests of it is already in the estimate: a dearer building has more
 * bedrooms. So the parcel alone gives an estimate, and each detail refines it.
 *
 * An offer that matched no parcel has details but few facts. It counts for
 * `unmatchedWeight` of one that did.
 */

import { fitGaussian, slopes, type Gaussian, type Row } from './gaussian.ts';
import { foldOf, quantile, type Example } from './prepare.ts';
import type { ModelSettings } from './settings.ts';

export interface RentQuery {
  /** The parcel's facts; its values are for all its dwellings together. */
  parcelType?: string | null;
  livingUnits?: number | null;
  landValue?: number | null;
  buildingValue?: number | null;
  yearBuilt?: number | null;
  /** A community council, or a market when the council is not known. */
  area?: string | null;
  /** Read only without a `parcelType`, which says it better. */
  buildingKind?: string | null;
  /** The dwelling's details. */
  bedrooms?: number | null;
  bathrooms?: number | null;
  sqft?: number | null;
  furnished?: boolean | null;
  utilitiesIncluded?: boolean | null;
  /** YYYY-MM-DD; defaults to the latest training offer. */
  postedOn?: string | null;
}

export interface Estimate {
  /** As likely to be too high as too low. */
  estimate: number;
  low: number;
  high: number;
  /** For adding up or averaging over many dwellings: the few dear ones pull an average above the middle. */
  mean: number;
}

export type Feature = keyof ModelSettings['features'];

export const PARCEL_FEATURES = ['area', 'buildingKind', 'livingUnits', 'landValue', 'buildingValue', 'yearBuilt'] as const satisfies readonly Feature[];
export const DETAIL_FEATURES = ['bedrooms', 'bathrooms', 'sqft', 'furnished', 'utilitiesIncluded'] as const satisfies readonly Feature[];

/** How much is known of a dwelling. Each has an interval of its own. */
export const KNOWN = {
  parcel: PARCEL_FEATURES,
  bedrooms: [...PARCEL_FEATURES, 'bedrooms'],
  bathrooms: [...PARCEL_FEATURES, 'bedrooms', 'bathrooms'],
  everything: [...PARCEL_FEATURES, ...DETAIL_FEATURES],
} as const satisfies Record<string, readonly Feature[]>;
export type Known = keyof typeof KNOWN;

const KINDS = ['house', 'multiplex', 'apartment', 'condo', 'townhouse', 'manufactured_home', 'cabin', 'other'];
/** The one council an offer without a geocode still gets, so an offer with no council is not there. */
const GIRDWOOD = 'Girdwood';
const ITERATIONS = 20;
/** Enough when starting from a fit to most of the same offers. */
const REFIT_ITERATIONS = 5;
/** With fewer offers matched to a parcel, the intervals come from every offer. */
const MIN_PARCEL_OFFERS = 50;

/** A parcel's dwellings; null when the Muni counts none, as on a parcel of shops or a mobile home park. */
const dwellings = (q: RentQuery) => (q.livingUnits ? q.livingUnits : null);

/** What kind of building the dwelling is in: by the parcel's type and dwellings, else as the post says. */
export function buildingKindOf(q: RentQuery): string | null {
  const units = dwellings(q);
  switch (q.parcelType) {
    case null:
    case undefined:
      return q.buildingKind ?? null;
    case 'CONDO':
      return 'condo';
    case 'APARTMENT':
      return 'apartment';
    case 'MOBILE HOME':
    case 'MH PARK':
      return 'manufactured_home';
    case 'RESIDENTIAL':
      if (units === 1) return 'house';
  }
  if (units === null || units === 1) return null;
  return units <= 4 ? 'multiplex' : 'apartment';
}

function logPerDwelling(value: number | null | undefined, q: RentQuery): number | null {
  return value && value > 1000 && dwellings(q) ? Math.log(value / dwellings(q)!) : null;
}

interface Column {
  /** null for the rent itself. */
  feature: Feature | null;
  value(q: RentQuery): number | null;
}

/** An offer as the model learns from it. What a post would boast of and does not say is taken as no. */
const queryOf = (e: Example): RentQuery => ({ ...e, furnished: e.furnished ?? false, utilitiesIncluded: e.utilitiesIncluded ?? false });

const yearOf = (date: string) => Number(date.slice(0, 4));

/** The columns the model reads a dwelling as, the rent first. */
function columnsFor(train: readonly Example[], settings: ModelSettings): Column[] {
  const counts = new Map<string, number>();
  for (const e of train) counts.set(e.area, (counts.get(e.area) ?? 0) + 1);
  const markets = new Set(train.map((e) => e.market));
  const areas = [...counts].filter(([area, n]) => n >= settings.minAreaCount && !(markets.size === 1 && markets.has(area))).map(([area]) => area).sort();
  const latestYear = Math.max(...train.map((e) => yearOf(e.postedOn)));

  /** Past the values the offers have, the rent is taken to stop rising. */
  const withinSeen = (value: (q: RentQuery) => number | null) => {
    const seen = train.map(value).filter((v) => v !== null).sort((a, b) => a - b);
    if (!seen.length) return value;
    const [least, most] = [quantile(seen, 0.01), quantile(seen, 0.99)];
    return (q: RentQuery) => {
      const v = value(q);
      return v === null ? null : Math.min(most, Math.max(least, v));
    };
  };
  const flag = (yes: boolean | null | undefined) => (yes == null ? null : Number(yes));
  const inArea = (area: string) => (q: RentQuery) => {
    if (q.area == null) return null;
    if (q.area === area) return 1;
    return q.area === 'anchorage' && !markets.has(area) && area !== GIRDWOOD ? null : 0;
  };

  const columns: Column[] = [
    ...KINDS.map((kind): Column => ({ feature: 'buildingKind', value: (q) => { const k = buildingKindOf(q); return k === null ? null : Number(k === kind); } })),
    ...areas.map((area): Column => ({ feature: 'area', value: inArea(area) })),
    { feature: 'livingUnits', value: withinSeen((q) => (dwellings(q) ? Math.log(dwellings(q)!) : null)) },
    { feature: 'landValue', value: withinSeen((q) => logPerDwelling(q.landValue, q)) },
    { feature: 'buildingValue', value: withinSeen((q) => logPerDwelling(q.buildingValue, q)) },
    { feature: 'yearBuilt', value: withinSeen((q) => (q.yearBuilt ? (q.yearBuilt - 1980) / 10 : null)) },
    { feature: 'bedrooms', value: (q) => (q.bedrooms == null ? null : Math.min(5, q.bedrooms)) },
    { feature: 'bedrooms', value: (q) => (q.bedrooms == null ? null : Number(q.bedrooms === 0)) },
    { feature: 'bedrooms', value: (q) => (q.bedrooms == null ? null : Number(q.bedrooms >= 4)) },
    { feature: 'bathrooms', value: withinSeen((q) => q.bathrooms ?? null) },
    { feature: 'sqft', value: withinSeen((q) => (q.sqft && q.sqft > 100 ? Math.log(q.sqft) : null)) },
    { feature: 'furnished', value: (q) => flag(q.furnished) },
    { feature: 'utilitiesIncluded', value: (q) => flag(q.utilitiesIncluded) },
    { feature: 'postedYear', value: (q) => (q.postedOn ? yearOf(q.postedOn) : latestYear) - latestYear },
  ];
  return [{ feature: null, value: () => null }, ...columns.filter((c) => settings.features[c.feature!])];
}

/** Whether an offer matched a parcel, or a condo building. */
const isMatched = (e: Example) => e.appraisedValue !== null;

/** The offers matched to a parcel, which the model is scored on. */
export const parcelExamples = (examples: readonly Example[]): Example[] => examples.filter(isMatched);

interface Point {
  gaussian: Gaussian;
  /** The middle rent, on the log scale, given those of `facts` that are known; given all, without `facts`. */
  predictLog(q: RentQuery, facts?: readonly Feature[]): number;
}

function fitPoint(train: readonly Example[], settings: ModelSettings, start?: { columns: Column[]; gaussian: Gaussian }): Point & { columns: Column[] } {
  const columns = start?.columns ?? columnsFor(train, settings);
  const rows = train.map((e): Row => {
    const q = queryOf(e);
    return columns.map((c) => (c.feature === null ? Math.log(e.price) : c.value(q)));
  });
  const weights = train.map((e) => (isMatched(e) ? 1 : settings.unmatchedWeight));
  // Few offers matched to a parcel, or none, leave the others to learn from at full weight.
  const usable = weights.some((w) => w > 0) ? weights : weights.map(() => 1);
  const ridge = settings.ridgeLambda / usable.reduce((a, b) => a + b, 0);
  const gaussian = fitGaussian(rows, usable, ridge, start ? REFIT_ITERATIONS : ITERATIONS, start?.gaussian);
  const slopesFor = new Map<string, number[]>();
  return {
    columns,
    gaussian,
    predictLog(q, facts) {
      const x = columns.map((c) => (c.feature === null || (facts && c.feature !== 'postedYear' && !facts.includes(c.feature)) ? null : c.value(q)));
      const known = x.flatMap((v, j) => (v === null ? [] : [j]));
      const key = known.join();
      if (!slopesFor.has(key)) slopesFor.set(key, slopes(gaussian, [0], known, ridge)[0]!);
      const slope = slopesFor.get(key)!;
      return known.reduce((log, j, i) => log + slope[i]! * (x[j]! - gaussian.mean[j]!), gaussian.mean[0]!);
    },
  };
}

export interface RentModel {
  /** The offers it learned from, and how many matched a parcel. */
  examples: readonly Example[];
  matched: number;
  /** The areas with a rent of their own. */
  areas: string[];
  predict(q: RentQuery): Estimate;
  /**
   * How `predict` reaches its estimate: the middle rent of all offers, then what
   * learning each known fact in turn multiplies it by, the parcel's first. Their
   * product is the estimate.
   */
  explain(q: RentQuery): { typical: number; factors: { name: Feature; factor: number }[] };
  /**
   * The rent of each of `examples` as estimated without it, its address or its
   * reposts, from those of `facts` that are known.
   */
  heldOut(facts?: readonly Feature[]): number[];
  /** What to multiply an estimate by for the ends of its interval, by how much is known. */
  intervals: Record<Known, { low: number; high: number }>;
  /** The average rent of `queries`, and the range that 95 in 100 sets of posts like these would put it in. */
  average(queries: readonly RentQuery[]): { average: number; low: number; high: number };
}

const EXPLAINED: readonly Feature[] = ['postedYear', ...KNOWN.everything];

/** How much of a dwelling is known, for its interval. */
function knownOf(q: RentQuery): Known {
  if (q.bedrooms == null) return 'parcel';
  if (q.bathrooms == null) return 'bedrooms';
  return q.sqft == null && q.furnished == null && q.utilitiesIncluded == null ? 'bathrooms' : 'everything';
}

/** Groups of addresses left out in turn to see how much an average depends on which were advertised. */
const JACKKNIFE_GROUPS = 20;

export function fitRent(examples: readonly Example[], settings: ModelSettings): RentModel {
  if (examples.length < 10) throw new Error(`only ${examples.length} rent examples; loosen the settings`);
  const full = fitPoint(examples, settings);
  const folds = Array.from({ length: settings.folds }, (_, fold) => {
    const train = examples.filter((e) => foldOf(e.group, settings.folds) !== fold);
    return train.length < 10 ? null : fitPoint(train, settings);
  });
  const heldOut = (facts?: readonly Feature[]) =>
    examples.map((e) => {
      const point = folds[foldOf(e.group, settings.folds)];
      return point ? Math.exp(point.predictLog(queryOf(e), facts)) : NaN;
    });

  const tail = (1 - settings.intervalCoverage) / 2;
  const matched = examples.filter(isMatched).length;
  const spreadOf = (facts: readonly Feature[]) => {
    const pairs = heldOut(facts)
      .map((estimate, i) => ({ estimate, example: examples[i]! }))
      .filter(({ estimate, example }) => Number.isFinite(estimate) && (matched < MIN_PARCEL_OFFERS || isMatched(example)));
    const ratios = pairs.map((p) => p.example.price / p.estimate).sort((a, b) => a - b);
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    return { low: quantile(ratios, tail), high: quantile(ratios, 1 - tail), mean: sum(pairs.map((p) => p.example.price)) / sum(pairs.map((p) => p.estimate)) };
  };
  const spreads = Object.fromEntries(Object.entries(KNOWN).map(([known, facts]) => [known, spreadOf(facts)])) as Record<Known, ReturnType<typeof spreadOf>>;

  const predict = (q: RentQuery): Estimate => {
    const estimate = Math.exp(full.predictLog(q));
    const { low, high, mean } = spreads[knownOf(q)];
    return { estimate, low: estimate * low, high: estimate * high, mean: estimate * mean };
  };
  /** Fits that each leave out a group of addresses, made when first needed. */
  let leftOut: Point[] | undefined;
  const counts = new Map<string, number>();
  for (const e of examples) counts.set(e.area, (counts.get(e.area) ?? 0) + 1);

  return {
    examples,
    matched,
    areas: [...counts].filter(([area, n]) => n >= settings.minAreaCount && !examples.some((e) => e.market === area)).map(([area]) => area).sort(),
    predict,
    heldOut,
    intervals: spreads,
    explain(q) {
      const typical = Math.exp(full.gaussian.mean[0]!);
      let before = full.gaussian.mean[0]!;
      const factors = EXPLAINED.map((name, i) => {
        const log = full.predictLog(q, EXPLAINED.slice(0, i + 1));
        const factor = Math.exp(log - before);
        before = log;
        return { name, factor };
      });
      return { typical, factors };
    },
    average(queries) {
      const averageOf = (predictLog: Point['predictLog']) =>
        queries.reduce((sum, q) => sum + Math.exp(predictLog(q)) * spreads[knownOf(q)].mean, 0) / queries.length;
      const average = averageOf(full.predictLog);
      leftOut ??= Array.from({ length: JACKKNIFE_GROUPS }, (_, group) => fitPoint(examples.filter((e) => foldOf(e.group, JACKKNIFE_GROUPS) !== group), settings, full));
      const without = leftOut.map((point) => averageOf(point.predictLog));
      const center = without.reduce((a, b) => a + b, 0) / without.length;
      const error = Math.sqrt(((JACKKNIFE_GROUPS - 1) / JACKKNIFE_GROUPS) * without.reduce((sum, a) => sum + (a - center) ** 2, 0));
      return { average, low: average - 1.96 * error, high: average + 1.96 * error };
    },
  };
}
