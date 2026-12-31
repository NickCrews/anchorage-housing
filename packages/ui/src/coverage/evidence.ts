/**
 * What a sample of Vrbo listings showed when it was matched to ours, for the page on
 * coverage. The site has no Vrbo data, so these come from `docs/research/vrbo`.
 */

export const SAMPLE_DATES = 'December 28 to 31, 2026';

/** The Vrbo listings read, by what we have of the same place on Airbnb. `withId` show the Muni's registration id on Vrbo. */
export const SAMPLE = {
  now: { count: 22, withId: 9 },
  until: { count: 10, withId: 0 },
  never: { count: 13, withId: 1 },
} as const;

export const SAMPLED = SAMPLE.now.count + SAMPLE.until.count + SAMPLE.never.count;

/** Rentals on Vrbo in and near Anchorage: the middle of the 1,150 to 1,200 its own pages give. */
export const VRBO_LISTINGS = 1175;
/** Active Airbnb listings when the sample was read. */
export const AIRBNB_LISTINGS = 2253;

/** The last day Airbnb showed a few hundred listings without a registration id. */
export const DROPPED_AFTER = '2026-09-30';

/** The 95% range of a share seen in `hits` of `n` (Wilson's interval). */
export function shareRange(hits: number, n: number): [number, number] {
  const z = 1.96;
  const p = hits / n;
  const middle = p + z ** 2 / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + z ** 2 / (4 * n ** 2));
  return [middle - half, middle + half].map((x) => x / (1 + z ** 2 / n)) as [number, number];
}

/** Airbnb's share of the listings on either site, when `both` of Vrbo's are on Airbnb too. */
export const airbnbShare = (both: number) => AIRBNB_LISTINGS / (AIRBNB_LISTINGS + VRBO_LISTINGS * (1 - both));
