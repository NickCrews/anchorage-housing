/** A made-up month of estimates, small enough to add up by hand, put straight into the `est_*` tables the site built. */
import { MODELS } from '@anchorage-housing/booking-model/assumptions';

import { buildXfTableSql } from '../../src/queries/story/table';
import type { Selection } from '../../src/queries/story/listings';
import { openSite, type Site } from '../site';

/** The month with the six listings below. */
export const OCTOBER = '2026-10-01';
/** One host with six listings that earned $1,000 each, and one with a single listing that earned $2,000. */
export const SEPTEMBER = '2026-09-01';
/** A hundred listings that earned $1, $2 … $100. */
export const AUGUST = '2026-08-01';

export const ALL: Selection = { table: 'xf', predicate: 'true' };
export const only = (predicate: string): Selection => ({ table: 'xf', predicate });

const ACME = { owner_name: 'ACME LLC', owner_kind: 'Company', owner_mailing: 'Outside Alaska', owner_city: 'SEATTLE', owner_state: 'WA', owner_occupied_exemption: false };
const UNKNOWN = { owner_name: null, owner_kind: 'Unknown', owner_mailing: 'Unknown', owner_occupied_exemption: false };

const LISTINGS = [
  { listing_id: 1, name: 'Studio', listing_kind: 'Entire home', bedrooms: 'Studio', bedroom_count: null, guest_capacity: 2, area: 'Girdwood', community_council: 'Girdwood', parcel_id: 'P1',
    owner_name: 'SMITH JOHN', owner_kind: 'Individual', owner_mailing: 'In the Muni', owner_city: 'GIRDWOOD', owner_state: 'AK', owner_occupied_exemption: true,
    registration_id: 'STR1', registration_is_active: true },
  { listing_id: 2, name: 'Condo', listing_kind: 'Entire home', bedrooms: '2 bedrooms', bedroom_count: 2, guest_capacity: 4, area: 'Anchorage Bowl', community_council: 'Downtown', parcel_id: 'P2', ...ACME,
    matched_registration_id: 'STR2', matched_registration_is_active: true },
  { listing_id: 3, name: 'House', listing_kind: 'Entire home', bedrooms: '5 bedrooms', bedroom_count: 5, guest_capacity: 8, area: 'Eagle River–Chugiak', community_council: 'Eagle River', parcel_id: 'P3', ...ACME,
    registration_id: 'STR3', registration_is_active: false },
  { listing_id: 4, name: 'Spare room', listing_kind: 'Room', bedrooms: '1 bedroom', bedroom_count: 1, guest_capacity: 2, area: 'Anchorage Bowl', community_council: 'Downtown', ...UNKNOWN,
    claims_exempt: true },
  { listing_id: 5, name: 'Suite', listing_kind: 'Entire home', bedrooms: null, bedroom_count: null, guest_capacity: 3, area: 'Anchorage Bowl', community_council: 'Downtown', ...UNKNOWN,
    lodging_kind: 'hotel' },
  { listing_id: 6, name: 'Den', listing_kind: 'Room', bedrooms: '1 bedroom', bedroom_count: 1, guest_capacity: 1, area: 'Anchorage Bowl', community_council: 'Downtown', ...UNKNOWN },
].map((l) => ({ is_active: true, claims_exempt: false, ...l }));

/** Low, middle and high revenue; Airbnb quoted no price for the fourth. */
const EARNED: Record<number, [low: number, middle: number, high: number] | null> = {
  1: [500, 1000, 2000],
  2: [1500, 3000, 4000],
  3: [3000, 6000, 9000],
  4: null,
  5: [0, 0, 100],
  6: [1000, 2000, 3000],
};
/** Nights booked and offered of the month's 30, of which the host closed the rest. */
const NIGHTS: Record<number, [booked: number, offered: number]> = { 1: [15, 30], 2: [15, 20], 3: [18, 24], 4: [3, 12], 5: [0.3, 15], 6: [12, 15] };

/** Whether each entire home is FREHM under the low, middle and high models; the last has too few nights to say. */
const FREHM: Record<number, (boolean | null)[]> = { 1: [true, true, true], 2: [false, true, true], 3: [false, false, true], 5: [null, null, null] };

const monthOf = (month: string, listing_id: number, [low, middle, high]: number[] | null[], [booked, offered]: [number, number]) => ({
  listing_id, month, is_past: true, nights: 30, nights_offered: offered, nights_offered_high: offered, nights_blocked: 30 - offered,
  nights_booked_low: booked / 2, nights_booked: booked, nights_booked_high: Math.min(offered, booked * 1.5), nightly_rate: 100,
  occupancy_low: booked / offered / 2, occupancy: booked / offered, occupancy_high: Math.min(1, (booked / offered) * 1.5),
  revenue_low: low ?? null, revenue: middle ?? null, revenue_high: high ?? null,
});

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const SIX = range(11, 16);
const HUNDRED = range(1001, 1100);

/** The site with those months, and October's cross-filter table as `xf`. */
export async function openMonths(): Promise<Site> {
  const site = await openSite();
  await site.run(`UPDATE est_run_dates SET first_run_date = DATE '2026-07-15', latest_run_date = DATE '2026-11-10'`);
  await site.add('est_listings', LISTINGS);
  await site.add('est_listings', [...SIX, ...HUNDRED].map((listing_id) => ({ listing_id, is_active: false, listing_kind: 'Room', owner_kind: 'Unknown', owner_mailing: 'Unknown' })));
  await site.add('est_listing_managers', [
    { listing_id: 1, manager: 'ann', name: 'Ann' },
    { listing_id: 2, manager: 'ann', name: 'Ann' },
    // Bob co-hosts the second and runs the third.
    { listing_id: 2, manager: 'bob', name: 'Bob' },
    { listing_id: 3, manager: 'bob', name: 'Bob' },
    { listing_id: 4, manager: 'cat', name: null },
    { listing_id: 5, manager: 'cat', name: null },
    { listing_id: 6, manager: "o'dee", name: "O'Dee" },
    ...SIX.map((listing_id) => ({ listing_id, manager: 'six', name: 'Six' })),
  ]);
  await site.add('est_listing_months', [
    ...LISTINGS.map(({ listing_id: id }) => monthOf(OCTOBER, id, EARNED[id] ?? [], NIGHTS[id]!)),
    monthOf(SEPTEMBER, 6, [2000, 2000, 2000], [10, 30]),
    ...SIX.map((id) => monthOf(SEPTEMBER, id, [1000, 1000, 1000], [10, 30])),
    ...HUNDRED.map((id) => monthOf(AUGUST, id, [id - 1000, id - 1000, id - 1000], [10, 30])),
  ]);
  await site.add('est_listing_frehm', LISTINGS.flatMap(({ listing_id }) =>
    MODELS.map(({ value: model }, i) => ({ listing_id, model, nights: 90, is_entire_home: listing_id in FREHM, is_frehm: listing_id in FREHM ? FREHM[listing_id]![i]! : false })),
  ));
  await site.run(buildXfTableSql(ALL.table, OCTOBER, 'middle'));
  return site;
}
