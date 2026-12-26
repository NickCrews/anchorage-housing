import { evaluate, type Evaluation } from '@anchorage-housing/price-model/evaluate';
import { errorByFact, parcelRentMisses, rentMisses, saleMisses, type LadderStep, type Miss } from '@anchorage-housing/price-model/misses';
import { prepare, type Example } from '@anchorage-housing/price-model/prepare';
import { fitParcelRent, fitRent, type RentModel } from '@anchorage-housing/price-model/rent';
import type { FmrRow, OfferRow } from '@anchorage-housing/price-model/rows';
import { fitSale, saleExamples, type SaleModel } from '@anchorage-housing/price-model/sale';
import type { ModelSettings } from '@anchorage-housing/price-model/settings';

/** Everything the page shows, fitted and tested on the published offers under one set of settings. */
export interface Fitted {
  settings: ModelSettings;
  rent: RentModel;
  /** Null with too few offers matched to a parcel. */
  parcelRent: RentModel | null;
  sale: SaleModel;
  evaluation: Evaluation;
  misses: { rent: Miss[]; parcel: Miss[]; sale: Miss[] };
  ladder: { step: LadderStep; error: number }[];
  /** The sale offers matched to a parcel. */
  sales: Example[];
  /** The areas with a rent of their own. */
  areas: string[];
}

export function fitAll(offers: readonly OfferRow[], fmr: readonly FmrRow[], settings: ModelSettings): Fitted {
  const rents = prepare(offers, 'for_rent', settings).examples;
  const forSale = prepare(offers, 'for_sale', settings).examples;
  const rent = fitRent(rents, settings);
  let parcelRent: RentModel | null = null;
  try {
    parcelRent = fitParcelRent(rents, settings);
  } catch {
    // Too few offers matched to a parcel.
  }
  return {
    settings,
    rent,
    parcelRent,
    sale: fitSale(forSale, settings),
    evaluation: evaluate(offers, fmr, settings),
    misses: { rent: rentMisses(rents, settings), parcel: parcelRent ? parcelRentMisses(rents, settings) : [], sale: saleMisses(forSale, settings) },
    ladder: errorByFact(rents, settings),
    sales: saleExamples(forSale, settings),
    areas: rent.coefficients.filter((c) => c.name.startsWith('area=')).map((c) => c.name.slice('area='.length)),
  };
}
