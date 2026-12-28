import { describe, expect, it } from 'vitest';

import { evaluate } from '../src/evaluate.ts';
import { marketOf } from '../src/markets.ts';
import { median, prepare } from '../src/prepare.ts';
import { errorByFact, rentMisses } from '../src/misses.ts';
import { hasDwelling, rentQueryOf, saleQueryOf, type ParcelRow } from '../src/parcel.ts';
import { fitParcelRent, fitRent } from '../src/rent.ts';
import { fitRidge } from '../src/ridge.ts';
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

describe('fitRidge', () => {
  it('recovers the coefficients of an exact linear relation when unpenalized', () => {
    const x = [1, 2, 3, 4, 5].map((v) => [1, v]);
    const y = x.map(([, v]) => 3 + 2 * v!);
    const [a, b] = fitRidge(x, y, 0);
    expect(a).toBeCloseTo(3, 4);
    expect(b).toBeCloseTo(2, 4);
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

  it('counts a rental in other words once where the post names a place', () => {
    const same = { place_hint: 'Girdwood', monthly_rent: 4150 };
    const rows = [
      offer({ ...same, normalized_text_key: 'a', posted_on: '2026-05-01' }),
      offer({ ...same, normalized_text_key: 'b' }),
      offer({ ...same, bathrooms: 2 }),
      offer({ ...same, geocoded_address: '1 Example St' }),
      offer(),
      offer(),
    ];
    const { examples, dropped } = prepare(rows, 'for_rent', withDefaults());
    expect(examples.map((e) => [e.place, e.postedOn])).toEqual([['Girdwood', '2026-06-01'], ['Girdwood', '2026-06-01'], ['Girdwood', '2026-06-01'], [null, '2026-06-01'], [null, '2026-06-01']]);
    expect(dropped).toEqual({ repost: 1 });
    expect(prepare(rows, 'for_rent', withDefaults({ dedupe: 'none' })).examples).toHaveLength(6);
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

describe('fitParcelRent', () => {
  /** Rent = 1% of the value of each dwelling. */
  const rows = Array.from({ length: 200 }, (_, i) => {
    const units = 1 + (i % 4);
    const each = 100_000 + 1_000 * ((i * 37) % 200);
    return offer({
      post_occurrence_id: `p${i}`,
      normalized_text_key: `t${i}`,
      bedrooms: null,
      monthly_rent: each * 0.01,
      parcel_type: 'RESIDENTIAL',
      parcel_appraised_total_value: units * each * 1.25,
      parcel_appraised_land_value: units * each * 0.25,
      parcel_appraised_building_value: units * each,
      parcel_total_living_units: units,
      parcel_year_built: 1980,
    });
  });
  const parcel: ParcelRow = {
    parcel_id: '1', parcel_address: '1 EXAMPLE ST', condo_unit_number: null, parcel_type: 'RESIDENTIAL', community_council: null,
    total_living_units: 2, year_built: 1980, appraised_total_value: 500_000, appraised_land_value: 100_000, appraised_building_value: 400_000,
  };

  it('prices one dwelling of a parcel it never saw, from the value of each', () => {
    const settings = withDefaults();
    const unmatched = syntheticRents(50);
    const model = fitParcelRent(prepare([...rows, ...unmatched], 'for_rent', settings).examples, settings);
    expect(model.n).toBe(200);
    const { estimate } = model.predict(rentQueryOf(parcel));
    expect(estimate).toBeGreaterThan(1900);
    expect(estimate).toBeLessThan(2100);
  });

  it('knows a parcel without a dwelling or a value', () => {
    expect(hasDwelling({ ...parcel, total_living_units: 0 })).toBe(false);
    expect(saleQueryOf({ ...parcel, appraised_total_value: 0 })).toBeNull();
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

describe('misses', () => {
  it('gives the median error that evaluate reports, and less of it once bedrooms are known', () => {
    const rows = syntheticRents(200).map((r) => ({ ...r, parcel_type: 'RESIDENTIAL', parcel_appraised_total_value: 300_000 }));
    const { examples } = prepare(rows, 'for_rent', withDefaults());
    const errors = rentMisses(examples, withDefaults()).map((m) => m.error);
    expect(median(errors)).toBeCloseTo(evaluate(rows, [], withDefaults()).rent.model.medianAbsPctError, 9);
    const steps = errorByFact(examples, withDefaults());
    expect(steps.at(-1)!.error).toBeLessThan(steps[0]!.error);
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
  it('beats the bedroom median on data that depends on more than bedrooms', () => {
    const rows = syntheticRents(300).map((r, i) => ({ ...r, furnished: i % 2 === 0, monthly_rent: r.monthly_rent! * (i % 2 === 0 ? 1.3 : 1) }));
    const e = evaluate(rows, [{ fiscal_year: 2026, bedrooms: 2, fair_market_rent: 1600 }], withDefaults());
    expect(e.rent.model.medianAbsPctError).toBeLessThan(e.rent.bedroomMedian.medianAbsPctError);
    // HUD's rent is given only for 2 bedrooms here, so only the 2-bedroom quarter of the offers is compared.
    expect(e.rent.hudFmr!.n).toBe(75);
  });
});
