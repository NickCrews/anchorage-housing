import { describe, expect, it } from 'vitest';

import { evaluate, metrics } from '../src/evaluate.ts';
import { marketOf } from '../src/markets.ts';
import { median, prepare } from '../src/prepare.ts';
import { conversionQuery, conversionRents, convertible, mixWeights, type StrDwellingRow } from '../src/conversions.ts';
import { fitGaussian, slopes } from '../src/gaussian.ts';
import { errorByFact, rentMisses } from '../src/misses.ts';
import { hasDwelling, rentQueryOf, saleQueryOf, type ParcelRow } from '../src/parcel.ts';
import { buildingKindOf, fitRent, KNOWN } from '../src/rent.ts';
import type { OfferRow } from '../src/rows.ts';
import { fitSale } from '../src/sale.ts';
import { withDefaults } from '../src/settings.ts';

/** A synthetic offer; every number here is made up. */
function offer(overrides: Partial<OfferRow> = {}): OfferRow {
  return {
    post_occurrence_id: `p${Math.random()}`,
    offer_index: 0,
    offer_kind: 'for_rent',
    posted_on: '2026-06-01',
    normalized_text_key: null,
    building_kind: 'apartment',
    bedrooms: 2,
    bathrooms: 1,
    sqft: null,
    furnished: null,
    utilities_included: null,
    place_hint: 'Anchorage',
    group_place_hint: 'anchorage',
    community_council: null,
    geocoded_address: null,
    parcel_id: null,
    parcel_type: null,
    parcel_appraised_total_value: null,
    parcel_appraised_land_value: null,
    parcel_appraised_building_value: null,
    parcel_total_living_units: null,
    parcel_year_built: null,
    monthly_rent: 1500,
    sale_price: null,
    ...overrides,
  };
}

/** Rent = 900 * 1.3^bedrooms, with deterministic noise of up to ±5%. */
function syntheticRents(n: number): OfferRow[] {
  return Array.from({ length: n }, (_, i) => {
    const bedrooms = i % 4;
    const noise = 1 + 0.05 * Math.sin(i * 12.9898);
    return offer({ post_occurrence_id: `p${i}`, normalized_text_key: `t${i}`, bedrooms, monthly_rent: Math.round(900 * 1.3 ** bedrooms * noise) });
  });
}

describe('fitGaussian', () => {
  const ones = (n: number) => new Array<number>(n).fill(1);

  it('recovers an exact linear relation', () => {
    const rows = [1, 2, 3, 4, 5].map((v) => [3 + 2 * v, v]);
    const fit = fitGaussian(rows, ones(5), 0, 5);
    expect(slopes(fit, [0], [1], 0)[0]![0]).toBeCloseTo(2, 3);
    expect(fit.mean[0]).toBeCloseTo(9, 6);
  });

  it('fills a missing value from the ones it moves with', () => {
    // The second column is only missing where the first is high, so its own mean is too low.
    const rows = Array.from({ length: 100 }, (_, i) => [i / 100, i < 70 ? (2 * i) / 100 + 0.01 * Math.sin(i * 7) : null]);
    expect(fitGaussian(rows, ones(100), 0, 100).mean[1]).toBeCloseTo(0.99, 1);
  });

  it('counts a row as many times as its weight', () => {
    expect(fitGaussian([[0], [4]], [3, 1], 0, 1).mean[0]).toBeCloseTo(1, 9);
  });
});

describe('prepare', () => {
  it('keeps the latest of a repost and counts what it dropped', () => {
    const rows = [
      offer({ normalized_text_key: 'same', posted_on: '2026-05-01', monthly_rent: 1500 }),
      offer({ normalized_text_key: 'same', posted_on: '2026-06-01', monthly_rent: 1450 }),
      offer({ monthly_rent: 50 }),
      // Its street address matched a parcel in Anchorage.
      offer({ place_hint: 'Juneau', parcel_id: '9', parcel_appraised_total_value: 300_000 }),
    ];
    const { examples, dropped } = prepare(rows, 'for_rent', withDefaults());
    expect(examples.map((e) => e.price)).toEqual([1450]);
    expect(dropped).toEqual({ repost: 1, 'price out of range': 1, 'other market': 1 });
  });

  it('keeps each dwelling one post offers, and counts its reposts once', () => {
    const rows = ['2026-01-01', '2026-02-01'].flatMap((posted_on) =>
      [900, 1100].map((monthly_rent, offer_index) => offer({ post_occurrence_id: posted_on, posted_on, normalized_text_key: 'k', offer_index, monthly_rent })),
    );
    const { examples, dropped } = prepare(rows, 'for_rent', withDefaults());
    expect(examples.map((e) => [e.price, e.postedOn])).toEqual([[900, '2026-02-01'], [1100, '2026-02-01']]);
    expect(dropped).toEqual({ repost: 2 });
    expect(examples[0]!.group).toBe(examples[1]!.group);
  });
});

describe('prepare, on an ad reworded', () => {
  const ad = (key: string, posted_on: string, overrides: Partial<OfferRow> = {}) => offer({ normalized_text_key: key, posted_on, ...overrides });

  it('counts offers that say all the same within a week once, and the rest apart', () => {
    const { examples, dropped } = prepare(
      [
        ad('a', '2026-06-01'),
        ad('b', '2026-06-01'),
        ad('c', '2026-06-05'),
        ad('d', '2026-06-20'),
        ad('e', '2026-06-01', { monthly_rent: 1600 }),
        // Two dwellings the Muni's record tells apart.
        ...['1', '2'].map((parcel_id) => ad(parcel_id, '2026-06-01', { parcel_id, parcel_appraised_total_value: 300_000 })),
      ],
      'for_rent',
      withDefaults(),
    );
    expect(examples.map((e) => e.text).sort()).toEqual(['1-0', '2-0', 'c-0', 'd-0', 'e-0']);
    expect(dropped).toEqual({ repost: 2 });
  });
});

describe('prepare, on parcels', () => {
  const at = (overrides: Partial<OfferRow>) =>
    offer({ geocoded_address: '1 Example St, Anchorage, AK, 99501', parcel_id: '1', parcel_appraised_total_value: 300_000, ...overrides });

  it('counts a home advertised for sale in other words once, at its latest price', () => {
    const sale = { offer_kind: 'for_sale' as const, monthly_rent: null };
    const { examples, dropped } = prepare(
      [
        at({ ...sale, normalized_text_key: 'a', posted_on: '2026-05-01', sale_price: 400_000 }),
        at({ ...sale, normalized_text_key: 'b', posted_on: '2026-06-01', sale_price: 390_000 }),
      ],
      'for_sale',
      withDefaults(),
    );
    expect(examples.map((e) => e.price)).toEqual([390_000]);
    expect(dropped).toEqual({ repost: 1 });
  });

  it('keeps the different dwellings a parcel rents, in one fold', () => {
    const rows = [at({ normalized_text_key: 'a', bedrooms: 1, monthly_rent: 1200 }), at({ normalized_text_key: 'b', bedrooms: 2, monthly_rent: 1600 })];
    const { examples } = prepare(rows, 'for_rent', withDefaults());
    expect(examples).toHaveLength(2);
    expect(new Set(examples.map((e) => e.group)).size).toBe(1);
  });
});

describe('fitRent, on parcels', () => {
  /** Each dwelling has a bedroom for each $100k of building; rent = 500 + 0.5% of the building, and $300 more or less by a bedroom more or fewer. */
  const matched = Array.from({ length: 240 }, (_, i) => {
    const units = 1 + (i % 4);
    const usual = 1 + (Math.floor(i / 4) % 4);
    const extra = [0, 1, 0, -1, 0][i % 5]!;
    const building = usual * 100_000 + 500 * ((i * 37) % 60);
    return offer({
      post_occurrence_id: `m${i}`,
      normalized_text_key: `m${i}`,
      geocoded_address: `${i} Example St, Anchorage`,
      bedrooms: usual + extra,
      monthly_rent: Math.round(500 + building * 0.005 + 300 * extra),
      parcel_id: String(i),
      parcel_type: 'RESIDENTIAL',
      parcel_appraised_total_value: units * building * 1.25,
      parcel_appraised_land_value: units * building * 0.25,
      parcel_appraised_building_value: units * building,
      parcel_total_living_units: units,
      parcel_year_built: 1980,
    });
  });
  const parcel: ParcelRow = {
    parcel_id: '1', parcel_address: '1 EXAMPLE ST', condo_unit_number: null, parcel_type: 'RESIDENTIAL', community_council: null,
    total_living_units: 2, year_built: 1980, appraised_total_value: 750_000, appraised_land_value: 150_000, appraised_building_value: 600_000,
  };
  const settings = withDefaults();
  const examples = prepare([...matched, ...syntheticRents(100)], 'for_rent', settings).examples;
  const model = fitRent(examples, settings);
  const str = (overrides: Partial<StrDwellingRow> = {}): StrDwellingRow => ({ ...parcel, dwelling_id: 'd', bedrooms: 3, bathrooms: null, ...overrides });

  it('prices a dwelling from its parcel alone, by the value of each dwelling there', () => {
    expect(model.predict(rentQueryOf(parcel)).estimate / 2000).toBeCloseTo(1, 0);
    expect(Math.abs(model.predict(rentQueryOf(parcel)).estimate - 2000)).toBeLessThan(200);
  });

  it('barely moves when told the bedrooms such a parcel usually has, and moves when told others', () => {
    const alone = model.predict(rentQueryOf(parcel)).estimate;
    const withBedrooms = (bedrooms: number) => model.predict({ ...rentQueryOf(parcel), bedrooms }).estimate;
    expect(Math.abs(withBedrooms(3) / alone - 1)).toBeLessThan(0.05);
    expect(withBedrooms(4)).toBeGreaterThan(alone * 1.05);
    expect(withBedrooms(2)).toBeLessThan(alone * 0.95);
  });

  it('has a narrower interval with bedrooms than without', () => {
    const width = ({ low, high }: { low: number; high: number }) => high / low;
    expect(width(model.intervals.bedrooms)).toBeLessThan(width(model.intervals.parcel));
  });

  it('does not raise the rent of a parcel worth more than any advertised', () => {
    const worth = (building: number) => model.predict(rentQueryOf({ ...parcel, appraised_building_value: building })).estimate;
    expect(worth(50_000_000)).toBeCloseTo(worth(5_000_000), 6);
  });

  it('averages dwellings to about what each is, inside its interval', () => {
    const queries = [2, 3, 4].map((bedrooms) => conversionQuery(str({ bedrooms })));
    const { average, low, high } = model.average(queries);
    expect(average).toBeCloseTo(queries.reduce((sum, q) => sum + model.predict(q).mean, 0) / 3, 6);
    expect(low).toBeLessThan(average);
    expect(high).toBeGreaterThan(average);
  });

  it('gives each group of short-term rentals its rent, leaving out parcels with no dwelling', () => {
    const rows = [str(), str({ community_council: 'Girdwood', bedrooms: 2 }), str({ total_living_units: 0 })];
    expect(convertible(rows)).toHaveLength(2);
    expect(conversionRents(model, rows).map((g) => [g.name, g.dwellings])).toEqual([
      ['All', 2], ['Girdwood', 1], ['Rest of the Muni', 1], ['2 bedrooms', 1], ['3 bedrooms', 1],
    ]);
  });

  it('weights offers to the mix asked for', () => {
    const some = examples.filter((e) => e.appraisedValue !== null);
    const weights = mixWeights(some, [conversionQuery(str({ total_living_units: 1, bedrooms: 2 })), conversionQuery(str({ total_living_units: 1, bedrooms: 2 }))]);
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(2, 9);
    some.forEach((e, i) => expect(weights[i]! > 0).toBe(e.livingUnits === 1 && e.bedrooms === 2));
  });

  it('scores with and without the short-term rental mix, better the more it is told', () => {
    const e = evaluate(matched, [], settings, [str()]);
    expect(e.rent.matched.model.bedrooms.meanAbsPctError).toBeLessThan(e.rent.matched.model.parcel.meanAbsPctError);
    expect(e.rent.likeStrs!.model.bedrooms.n).toBeLessThan(e.rent.matched.model.bedrooms.n);
    expect(evaluate(matched, [], settings).rent.likeStrs).toBeNull();
  });

  it('gives the error evaluate reports, and less of it as more is known', () => {
    const errors = rentMisses(model, KNOWN.bedrooms).map((m) => m.error);
    expect(errors).toHaveLength(matched.length);
    expect(median(errors)).toBeCloseTo(evaluate([...matched, ...syntheticRents(100)], [], settings).rent.matched.model.bedrooms.medianAbsPctError, 9);
    const steps = errorByFact(model);
    expect(steps.at(-1)!.error).toBeLessThan(steps[0]!.error);
  });

  it('knows a parcel without a dwelling or a value', () => {
    expect(hasDwelling({ ...parcel, total_living_units: 0 })).toBe(false);
    expect(saleQueryOf({ ...parcel, appraised_total_value: 0 })).toBeNull();
  });
});

describe('buildingKindOf', () => {
  it("goes by the parcel, else the post, and is unknown where the Muni's type does not say", () => {
    expect(buildingKindOf({ parcelType: 'RESIDENTIAL', livingUnits: 1, buildingKind: 'apartment' })).toBe('house');
    expect(buildingKindOf({ parcelType: 'RESIDENTIAL', livingUnits: 3 })).toBe('multiplex');
    expect(buildingKindOf({ parcelType: 'COMMERCIAL', livingUnits: 12 })).toBe('apartment');
    expect(buildingKindOf({ parcelType: 'COMMERCIAL', livingUnits: 0 })).toBeNull();
    expect(buildingKindOf({ buildingKind: 'cabin' })).toBe('cabin');
  });
});

describe('metrics', () => {
  it('weights the errors, and reports how far off the total is', () => {
    const m = metrics([100, 100, 100], [110, 80, 100], [1, 1, 2]);
    expect(m.medianAbsPctError).toBeCloseTo(0.05, 9);
    expect(m.meanAbsPctError).toBeCloseTo(0.075, 9);
    expect(m.bias).toBeCloseTo(-0.025, 9);
  });
});

describe('marketOf', () => {
  it("uses the post's place, then the group's", () => {
    expect(marketOf('Eagle River', 'juneau')).toBe('anchorage');
    expect(marketOf('Sitka', 'anchorage')).toBe('other');
    expect(marketOf(null, 'juneau')).toBe('juneau');
    expect(marketOf(null, null)).toBe('other');
  });
});

describe('fitRent', () => {
  it('learns the effect of bedrooms and gives an interval around it', () => {
    const settings = withDefaults({ features: { ...withDefaults().features, postedYear: false } });
    const model = fitRent(prepare(syntheticRents(200), 'for_rent', settings).examples, settings);
    const two = model.predict({ bedrooms: 2 });
    expect(two.estimate).toBeGreaterThan(900 * 1.69 * 0.95);
    expect(two.estimate).toBeLessThan(900 * 1.69 * 1.05);
    expect(two.low).toBeLessThan(two.estimate);
    expect(two.high).toBeGreaterThan(two.estimate);
  });
});

describe('explain', () => {
  it('multiplies the typical rent by each feature into the estimate', () => {
    const model = fitRent(prepare(syntheticRents(200), 'for_rent', withDefaults()).examples, withDefaults());
    const query = { bedrooms: 3, bathrooms: 1 };
    const { typical, factors } = model.explain(query);
    expect(factors.reduce((rent, f) => rent * f.factor, typical)).toBeCloseTo(model.predict(query).estimate, 6);
    expect(factors.find((f) => f.name === 'bedrooms')!.factor).toBeGreaterThan(1.3);
  });
});

describe('fitSale', () => {
  it("prices a parcel at its type's median multiple of appraised value", () => {
    const rows = [1.0, 1.1, 1.2].flatMap((ratio, i) =>
      Array.from({ length: 6 }, (_, j) =>
        offer({
          post_occurrence_id: `s${i}${j}`,
          normalized_text_key: `s${i}${j}`,
          offer_kind: 'for_sale',
          monthly_rent: null,
          sale_price: 300_000 * ratio,
          parcel_type: 'RESIDENTIAL',
          parcel_appraised_total_value: 300_000,
        }),
      ),
    );
    const settings = withDefaults({ minAreaCount: 5 });
    const model = fitSale(prepare(rows, 'for_sale', settings).examples, settings);
    const estimate = model.predict({ appraisedValue: 400_000, parcelType: 'RESIDENTIAL', area: null });
    expect(estimate.estimate).toBeCloseTo(440_000, 6);
    expect(estimate.cell).toBe('RESIDENTIAL|');
  });
});

describe('evaluate', () => {
  it('scores the model and the baselines on the same offers, those matched to a parcel', () => {
    const rows = syntheticRents(300).map((r, i) => ({
      ...r,
      furnished: i % 2 === 0,
      monthly_rent: r.monthly_rent! * (i % 2 === 0 ? 1.3 : 1),
      ...(i % 3 === 0 && { parcel_type: 'RESIDENTIAL', parcel_total_living_units: 1, parcel_appraised_total_value: 300_000 }),
    }));
    const { rent } = evaluate(rows, [{ fiscal_year: 2026, bedrooms: 2, fair_market_rent: 1600 }], withDefaults({ dedupe: 'none' }));
    expect(rent.matched.model.everything.n).toBe(100);
    expect(rent.unmatched.n).toBe(200);
    expect(rent.matched.model.everything.medianAbsPctError).toBeLessThan(rent.matched.bedroomMedian.medianAbsPctError);
    // HUD's rent is given only for 2 bedrooms here.
    expect(rent.matched.hudFmr!.n).toBe(25);
  });
});
