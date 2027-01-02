/**
 * What a sample of Vrbo listings showed when it was matched to ours, for the page on
 * coverage and the reports that quote it. The site has no Vrbo data, so these come from
 * `docs/research/vrbo`. When a new sample is read, update all of them together.
 */

export const SAMPLE_DATES = 'December 28 to 31, 2026';

/** The Vrbo listings read, by whether we have the same place on Airbnb. `withId` show the Muni's registration id on Vrbo. */
export const SAMPLE = {
  now: { count: 22, withId: 9 },
  earlier: { count: 10, withId: 0 },
  never: { count: 13, withId: 1 },
} as const;

export const SAMPLED = SAMPLE.now.count + SAMPLE.earlier.count + SAMPLE.never.count;

/** Listings on Vrbo in and near Anchorage: the middle of the 1,150 to 1,200 its own pages give. */
export const VRBO_LISTINGS = 1175;
/** Active Airbnb listings when the sample was read, and those of a whole dwelling. Kept at that date to match the sample, so not a live count. */
export const AIRBNB_LISTINGS = 2253;
export const AIRBNB_WHOLE_HOMES = 1934;

/** Airbnb's share of the listings on either site, when `both` of Vrbo's are on Airbnb too. */
export const airbnbShare = (both: number, airbnb = AIRBNB_LISTINGS) => airbnb / (airbnb + VRBO_LISTINGS * (1 - both));

/** That share in words, for a report. Always beside a link to the page on coverage. */
export const ABOUT_SHARE = 'about four in five';
/** The range the share could be in: a judgment that allows for the sample's size and an uncertain Vrbo count. */
export const SHARE_RANGE = 'roughly 70% to 90%';
