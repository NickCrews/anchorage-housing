import { describe, expect, it } from 'vitest';

import { evaluate } from '../src/evaluate.ts';
import { marketOf } from '../src/markets.ts';
import { prepare } from '../src/prepare.ts';
import { fitRent } from '../src/rent.ts';
import { fitRidge } from '../src/ridge.ts';
import type { OfferRow } from '../src/rows.ts';
import { fitSale } from '../src/sale.ts';
import { withDefaults } from '../src/settings.ts';

/** A synthetic offer; every number here is made up. */
function offer(overrides: Partial<OfferRow> = {}): OfferRow {
  return {
    post_occurrence_id: `p${Math.random()}`,
    offer_kind: 'for_rent',
    posted_on: '2026-06-01',
    normalized_text_key: null,
    housing_probability: 0.9,
    building_kind: 'apartment',
    building_kind_confidence: 0.9,
    bedrooms: 2,
    bedrooms_confidence: 0.9,
    bathrooms: 1,
    bathrooms_confidence: 0.9,
    sqft: null,
    sqft_confidence: null,
    furnished: null,
    utilities_included: null,
    place_hint: 'Anchorage',
    group_place_hint: 'anchorage',
    community_council: null,
    parcel_id: null,
    parcel_type: null,
    parcel_appraised_total_value: null,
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
      offer({ place_hint: 'Juneau' }),
    ];
    const { examples, dropped } = prepare(rows, 'for_rent', withDefaults());
    expect(examples.map((e) => e.price)).toEqual([1450]);
    expect(dropped).toEqual({ repost: 1, 'price out of range': 1, 'other market': 1 });
  });

  it('treats a value below the confidence threshold as missing', () => {
    const { examples } = prepare([offer({ bedrooms: 5, bedrooms_confidence: 0.2 })], 'for_rent', withDefaults());
    expect(examples[0]!.bedrooms).toBeNull();
  });
});

describe('marketOf', () => {
  it("uses the post's place, then the group's", () => {
    expect(marketOf('Eagle River', 'juneau')).toBe('anchorage');
    expect(marketOf('Downtown', 'juneau')).toBe('juneau');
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
