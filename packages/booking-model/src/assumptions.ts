/**
 * What the estimates of bookings and earnings assume, which a reader can
 * change in the estimates dialog (`estimates/EstimatesDialog.tsx`). Every
 * chart, map, table and card follows the choice.
 */

/** The three ways to count a closed night. */
export type Model = 'low' | 'middle' | 'high';

export interface Assumptions {
  /** How closed nights count. */
  model: Model;
  /** What a booked night earns, as a percentage of the listing's asking price. */
  pricePercent: number;
}

/**
 * A booked night is taken to earn the asking price: quotes seen
 * just before a night was booked match the listing's usual one.
 * The evidence is in docs/research/occupancy-backtest.
 */
export const DEFAULT_ASSUMPTIONS: Assumptions = { model: 'middle', pricePercent: 100 };

export const isDefault = (a: Assumptions): boolean =>
  (Object.keys(DEFAULT_ASSUMPTIONS) as (keyof Assumptions)[]).every((key) => a[key] === DEFAULT_ASSUMPTIONS[key]);

export const MODELS: { value: Model; label: string; summary: string }[] = [
  {
    value: 'low',
    label: 'Low estimate',
    summary: 'Counts only bookings we can see: up to a week of nights that were open, then closed together, and stays a guest reviewed. Misses most long stays and bookings made before we started watching.',
  },
  {
    value: 'middle',
    label: 'Middle estimate',
    summary: 'Counts stays that guests reviewed in full, and any other closed night by the chance that a guest booked it. Allows for last-minute bookings we did not see.',
  },
  {
    value: 'high',
    label: 'High estimate',
    summary: 'Counts every closing of up to 60 nights as a guest, unless it was too short to book. Some were the host closing the calendar, so it reads high.',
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
