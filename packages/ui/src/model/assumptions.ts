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
  /** A run of consecutive closed nights longer than this is the host's, not guests'. */
  blockRunNights: number;
  /** What a booked night earns, as a percentage of the listing's asking price. */
  pricePercent: number;
}

/**
 * 14 nights is longer than nearly any vacation, so a longer closed stretch
 * is more likely a season closed, an owner's stay or a long-term tenant.
 * What guests pay is not known, so a night is taken to earn the asking price.
 */
export const DEFAULT_ASSUMPTIONS: Assumptions = { model: 'middle', blockRunNights: 14, pricePercent: 100 };

export const isDefault = (a: Assumptions): boolean =>
  (Object.keys(DEFAULT_ASSUMPTIONS) as (keyof Assumptions)[]).every((key) => a[key] === DEFAULT_ASSUMPTIONS[key]);

export const MODELS: { value: Model; label: string; summary: string }[] = [
  {
    value: 'low',
    label: 'Low estimate',
    summary:
      'Counts a night as booked only if we saw it open earlier and then saw it close. Misses bookings made before we started watching, so it reads low.',
  },
  {
    value: 'middle',
    label: 'Middle estimate',
    summary:
      'Also counts nights that were already closed when we first looked, unless they are part of a long closed stretch, which looks like the host blocking dates rather than guests booking.',
  },
  {
    value: 'high',
    label: 'High estimate',
    summary: 'Counts every closed night as booked, including dates the host blocked for themselves. Reads high.',
  },
];

export const modelLabel = (m: Model) => MODELS.find((x) => x.value === m)?.label ?? m;

/** The `est_listing_months` columns behind each model. */
export const MODEL_COLUMNS: Record<Model, { revenue: string; booked: string; occupancy: string }> = {
  low: { revenue: 'revenue_low', booked: 'nights_booked_low', occupancy: 'occupancy_low' },
  middle: { revenue: 'revenue', booked: 'nights_booked', occupancy: 'occupancy' },
  high: { revenue: 'revenue_high', booked: 'nights_booked_high', occupancy: 'occupancy_high' },
};

/** The est_listing_months revenue column for a model. */
export const revenueCol = (m: Model) => MODEL_COLUMNS[m].revenue;

/** An `est_nights` condition for a night the model counts as booked, over alias `n`. */
export const bookedNightSql = (m: Model) =>
  m === 'low' ? `n.state = 'booked_observed'` : m === 'high' ? `n.state <> 'available'` : `n.state LIKE 'booked%'`;
