import { describe, expect, it } from 'vitest';

import { offerRowsSql, type OfferRow } from '@anchorage-housing/price-model/rows';

import { AD_POSTS_SQL, GROUPS_READ_SQL, prepareGroupsRead } from '../src/queries/offers';
import { adsOf, bandOf, bySize, fairRents, gridOf, NO_SIZE, OTHER_BUILDING, relativeBy, ROOM, sizeOfAd, stepsOf, totalsOf } from '../src/reports/rent/figures';
import { day, openSite } from './site';

let next = 0;
const offer = (changes: Partial<OfferRow> = {}): OfferRow => ({
  post_occurrence_id: `p${next++}`, offer_index: 0, offer_kind: 'for_rent', posted_on: '2026-06-01', normalized_text_key: null, building_kind: 'apartment',
  bedrooms: 2, bathrooms: 1, sqft: null, furnished: null, utilities_included: null, place_hint: 'Anchorage', group_place_hint: 'anchorage',
  community_council: null, geocoded_address: null, parcel_id: null, parcel_type: null, parcel_appraised_total_value: null, parcel_appraised_land_value: null,
  parcel_appraised_building_value: null, parcel_total_living_units: null, parcel_year_built: null, monthly_rent: 1500, sale_price: null, ...changes,
});
const many = (n: number, changes: Partial<OfferRow>) => Array.from({ length: n }, (_, i) => offer({ sqft: 500 + i, ...changes }));

describe('the advertisements', () => {
  it('counts reposts once, and leaves out other places and rents not to believe', () => {
    const { homes, rooms } = adsOf([
      offer({ normalized_text_key: 'same', posted_on: '2026-05-01', monthly_rent: 1600 }),
      offer({ normalized_text_key: 'same', monthly_rent: 1500 }),
      offer({ place_hint: 'Wasilla' }),
      offer({ monthly_rent: 5 }),
      offer({ monthly_rent: null }),
      offer({ offer_kind: 'room_for_rent', bedrooms: 1, monthly_rent: 800 }),
    ]);
    expect(homes.map((a) => a.rent)).toEqual([1500]);
    expect(rooms).toMatchObject([{ rent: 800, size: ROOM, relative: null }]);
  });

  it('counts what is left after each step, ending with the ads shown', () => {
    const rows = [
      offer({ normalized_text_key: 'same' }),
      offer({ normalized_text_key: 'same' }),
      offer({ place_hint: 'Wasilla' }),
      offer({ monthly_rent: 5 }),
      offer({ monthly_rent: null }),
      offer({ offer_kind: 'room_for_rent', monthly_rent: 800 }),
    ];
    expect(stepsOf(rows)).toEqual({ offered: 6, priced: 4, inMuni: 3, counted: 2 });
    const { homes, rooms } = adsOf(rows);
    expect(homes.length + rooms.length).toBe(2);
  });

  it('places an ad by its address, or else by the part of town it names', () => {
    const { homes } = adsOf([offer({ community_council: 'Spenard', place_hint: 'Midtown' }), offer({ place_hint: 'Midtown' }), offer()]);
    expect(homes.map((a) => a.place)).toEqual(['Spenard', 'Midtown', null]);
  });

  it('sorts by bedrooms, with those of 5 or more together', () => {
    expect([null, 0, 1, 2.5, 7].map(sizeOfAd)).toEqual([null, 'Studio', '1 bedroom', '2 bedrooms', '5 or more bedrooms']);
    const { homes, rooms } = adsOf([...many(10, { bedrooms: 3 }), ...many(9, { bedrooms: 1 }), ...many(10, { offer_kind: 'room_for_rent', monthly_rent: 800 })]);
    expect(bySize([...homes, ...rooms]).map((s) => [s.key, s.ads.length])).toEqual([[ROOM, 10], ['3 bedrooms', 10]]);
  });
});

describe('rents for the same number of bedrooms', () => {
  it('evens out how large the homes in a place are', () => {
    // Girdwood's homes are larger, but cost the same as others of their size; Spenard's cost 20% less.
    const { homes } = adsOf([
      ...many(30, { monthly_rent: 1500 }),
      ...many(30, { bedrooms: 3, monthly_rent: 2500 }),
      ...many(10, { bedrooms: 3, monthly_rent: 2500, community_council: 'Girdwood' }),
      ...many(10, { monthly_rent: 1200, community_council: 'Spenard' }),
      ...many(9, { monthly_rent: 3000, community_council: 'Hillside' }),
    ]);
    expect(relativeBy(homes, (a) => a.place).map((k) => [k.key, k.ads.length, k.relative])).toEqual([['Girdwood', 10, 1], ['Spenard', 10, 0.8]]);
  });
  it('has none for a size with too few ads', () => {
    expect(adsOf(many(9, {})).homes.every((a) => a.relative === null)).toBe(true);
  });
});

it('calls a rent more or less than usual from 10% away', () => {
  expect([0.9, 0.95, 1, 1.05, 1.2].map(bandOf)).toEqual(['less', 'near', 'near', 'near', 'more']);
});

it('has every ad once in the table, by size and building', () => {
  const { homes, rooms } = adsOf([
    offer(),
    offer({ building_kind: 'house' }),
    offer({ building_kind: 'other' }),
    offer({ building_kind: null, bedrooms: null }),
    offer({ offer_kind: 'room_for_rent', building_kind: 'house', monthly_rent: 800 }),
  ]);
  const { columns, rows } = gridOf([...homes, ...rooms]);
  expect(columns).toEqual(['House', 'Apartment', OTHER_BUILDING]);
  expect(rows.map((r) => [r.size, r.ads.length, r.cells.map((c) => c.length)])).toEqual([
    [ROOM, 1, [1, 0, 0]],
    ['2 bedrooms', 3, [1, 1, 1]],
    [NO_SIZE, 1, [0, 0, 1]],
  ]);
});

it('orders Fair Market Rents by year', () => {
  const row = (fiscal_year: number, bedrooms: number) => ({ fiscal_year, bedrooms, fair_market_rent: 1000 });
  expect(fairRents([row(2027, 2), row(2026, 2), row(2026, 1)], 2).map((r) => r.fiscal_year)).toEqual([2026, 2027]);
});

it('reads the offers from the site’s database', async () => {
  const site = await openSite();
  expect(await site.rows(offerRowsSql(['for_rent', 'room_for_rent']))).toEqual([]);
  expect(await site.read(AD_POSTS_SQL)).toEqual([]);
  await prepareGroupsRead(site);
  expect(await site.read(GROUPS_READ_SQL)).toEqual([]);
});

it('says what was read of each group, with Marketplace last and without those that had no posts', async () => {
  const site = await openSite(async (db) => {
    await db.run(`INSERT INTO facebook_groups BY NAME SELECT unnest(['1', '2']) AS group_id, unnest(['Rentals', 'Quiet']) AS name, unnest(['u1', 'u2']) AS url, 'juneau' AS place_hint`);
    await db.run(`INSERT INTO facebook_fetch_windows BY NAME SELECT unnest(['a', 'b']) AS fetch_window_id, unnest(['1', '2']) AS group_id, TIMESTAMP '2026-01-01' AS window_start,
      TIMESTAMP '2026-03-01' AS window_end, 'unknown' AS stop_reason, 'b1' AS bundle_id`);
    await db.run(`INSERT INTO facebook_post_occurrences BY NAME SELECT unnest(['p1', 'p2', 'p3', 'm1']) AS post_occurrence_id, unnest(['group', 'group', 'group', 'marketplace']) AS surface, 'a' AS fetch_window_id,
      unnest(['1', '1', '1', NULL]) AS group_id, unnest(['1', '2', '3', '4']) AS facebook_id, 'u' AS url,
      unnest([TIMESTAMP '2020-01-01', TIMESTAMP '2026-01-05', TIMESTAMP '2026-02-05', TIMESTAMP '2026-02-06']) AS posted_at, TIMESTAMP '2026-03-01' AS fetched_at, 0 AS photo_count, 'b1' AS bundle_id`);
    await db.run(`INSERT INTO facebook_offers BY NAME SELECT unnest(['p2', 'p2', 'p3']) AS post_occurrence_id, unnest([0, 1, 0]) AS offer_index, unnest(['for_rent', 'room_for_rent', 'for_sale']) AS offer_kind`);
  });
  await prepareGroupsRead(site);
  const [since, until] = [day('2026-01-01'), day('2026-03-01')];
  const groups = await site.read(GROUPS_READ_SQL);
  expect(groups).toEqual([
    { name: 'Rentals', url: 'u1', area: 'juneau', since, first: day('2026-01-05'), latest: day('2026-02-05'), until, posts: 3, wordless: 3, offered: 2 },
    { name: null, url: null, area: null, since: null, first: null, latest: null, until, posts: 1, wordless: 1, offered: 0 },
  ]);
  expect(totalsOf(groups)).toEqual({ groups: 1, posts: 4, marketplace: 1, wordless: 4, since, until });
});
