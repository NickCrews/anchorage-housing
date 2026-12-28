/**
 * Every judgement the model makes, in one object. The defaults are the
 * repo's current choices; the browser page lets a reader change any of
 * them and see the estimates and their error change.
 */

export interface ModelSettings {
  /**
   * How reposts are combined. `reposts`: the same text with a changed price
   * or date, or the same parcel or rental advertised again in other words, counts once,
   * at its latest price. `none`: every
   * post counts.
   */
  dedupe: 'reposts' | 'none';
  /** Which markets to train on; see `markets.ts`. Empty for all. */
  markets: string[];
  /** Offers posted before this date are dropped. */
  postedSince: string | null;
  /** Monthly rents outside this range are dropped as typos or other kinds of offer. */
  rentRange: [number, number];
  /** Sale prices outside this range are dropped. */
  saleRange: [number, number];
  /**
   * Parcel types whose appraisal stands for the one dwelling offered. A dwelling
   * in a manufactured-home park matches the whole park's parcel, so 'MH
   * PARK' is left out.
   */
  saleParcelTypes: string[];
  /** Ridge penalty on the rent model's coefficients, intercept excluded. */
  ridgeLambda: number;
  /** A community council or market with fewer offers than this is pooled into its market or 'other'. */
  minAreaCount: number;
  /** Cross-validation folds; reposts stay in one fold. */
  folds: number;
  /** The interval's coverage, e.g. 0.8 for the 10th to 90th percentile. */
  intervalCoverage: number;
  /** Rent model features to use. */
  features: {
    bedrooms: boolean;
    bathrooms: boolean;
    sqft: boolean;
    buildingKind: boolean;
    area: boolean;
    furnished: boolean;
    utilitiesIncluded: boolean;
    postedYear: boolean;
    /** The parcel's appraised land and building values, each per dwelling. */
    landValue: boolean;
    buildingValue: boolean;
    livingUnits: boolean;
    yearBuilt: boolean;
    parcelType: boolean;
  };
}

export const DEFAULT_SETTINGS: ModelSettings = {
  dedupe: 'reposts',
  markets: ['anchorage'],
  postedSince: '2024-01-01',
  rentRange: [300, 8000],
  saleRange: [30_000, 3_000_000],
  saleParcelTypes: ['RESIDENTIAL', 'CONDO'],
  ridgeLambda: 1,
  minAreaCount: 15,
  folds: 5,
  intervalCoverage: 0.8,
  features: {
    bedrooms: true,
    bathrooms: true,
    sqft: true,
    buildingKind: true,
    area: true,
    furnished: true,
    utilitiesIncluded: true,
    postedYear: true,
    landValue: true,
    buildingValue: true,
    livingUnits: true,
    yearBuilt: true,
    parcelType: true,
  },
};

export function withDefaults(partial: Partial<ModelSettings> = {}): ModelSettings {
  return { ...DEFAULT_SETTINGS, ...partial, features: { ...DEFAULT_SETTINGS.features, ...partial.features } };
}
