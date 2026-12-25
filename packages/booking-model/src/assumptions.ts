/**
 * What the estimates of bookings and earnings assume, which a reader can
 * change in the estimates dialog (`estimates/EstimatesDialog.tsx`). Every
 * chart, map, table and card follows the choice.
 */

/** The three ways to count a closed night. */
export type Model = 'low' | 'middle' | 'high';

export interface Assumptions {
  /** Which closed nights count as booked. */
  model: Model;
  /** Nights that closed together are one stay if there are at most this many, else the host's. */
  stayNights: number;
  /** What a booked night earns, as a percentage of the listing's asking price. */
  pricePercent: number;
}

/**
 * Closings of up to 7 nights are followed by reviews as stays are; longer ones
 * mostly are not. A booked night is taken to earn the asking price: quotes seen
 * just before a night was booked match the listing's usual one.
 * The evidence is in docs/research/occupancy-backtest.
 */
export const DEFAULT_ASSUMPTIONS: Assumptions = { model: 'middle', stayNights: 7, pricePercent: 100 };

export const isDefault = (a: Assumptions): boolean =>
  (Object.keys(DEFAULT_ASSUMPTIONS) as (keyof Assumptions)[]).every((key) => a[key] === DEFAULT_ASSUMPTIONS[key]);

export const MODELS: { value: Model; label: string; summary: string }[] = [
  {
    value: 'low',
    label: 'Low estimate',
    summary: 'Counts only bookings we watched happen: nights that were open, then closed together the way a stay does. Misses bookings made before we started watching.',
  },
  {
    value: 'middle',
    label: 'Middle estimate',
    summary: 'Also counts nights already closed when we first looked, if the stretch is short enough to be guests, and allows for last-minute bookings on days we did not look.',
  },
  {
    value: 'high',
    label: 'High estimate',
    summary: 'Also counts closings up to twice as long. Some are long stays, but most look like the host closing the calendar, so it reads high.',
  },
];

export const modelLabel = (m: Model) => MODELS.find((x) => x.value === m)?.label ?? m;

/** The `est_listing_months` columns behind each model. */
export const MODEL_COLUMNS: Record<Model, { revenue: string; booked: string; occupancy: string; offered: string }> = {
  low: { revenue: 'revenue_low', booked: 'nights_booked_low', occupancy: 'occupancy_low', offered: 'nights_offered' },
  middle: { revenue: 'revenue', booked: 'nights_booked', occupancy: 'occupancy', offered: 'nights_offered' },
  high: { revenue: 'revenue_high', booked: 'nights_booked_high', occupancy: 'occupancy_high', offered: 'nights_offered_high' },
};

/** The est_listing_months revenue column for a model. */
export const revenueCol = (m: Model) => MODEL_COLUMNS[m].revenue;

/** The `est_nights` column with how much of a booked night the model counts a night as. */
export const bookedNightCol = (m: Model) => ({ low: 'booked_low', middle: 'booked', high: 'booked_high' })[m];
