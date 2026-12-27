import { evaluate, type Evaluation } from '@anchorage-housing/price-model/evaluate';
import { errorByFact, rentMisses, saleMisses, type LadderStep, type Miss } from '@anchorage-housing/price-model/misses';
import { prepare, type Example } from '@anchorage-housing/price-model/prepare';
import { fitRent, KNOWN, type RentModel } from '@anchorage-housing/price-model/rent';
import type { FmrRow, OfferRow } from '@anchorage-housing/price-model/rows';
import { fitSale, saleExamples, type SaleModel } from '@anchorage-housing/price-model/sale';
import type { ModelSettings } from '@anchorage-housing/price-model/settings';

/** Everything the page shows, fitted and tested on the published offers under one set of settings. */
export interface Fitted {
  settings: ModelSettings;
  rent: RentModel;
  sale: SaleModel;
  evaluation: Evaluation;
  /** `rent`: told the bedrooms and bathrooms, as is known of a short-term rental. `parcel`: told only the Muni's record. */
  misses: { rent: Miss[]; parcel: Miss[]; sale: Miss[] };
  ladder: { step: LadderStep; error: number }[];
  /** The sale offers matched to a parcel. */
  sales: Example[];
}

export function fitAll(offers: readonly OfferRow[], fmr: readonly FmrRow[], settings: ModelSettings): Fitted {
  const rent = fitRent(prepare(offers, 'for_rent', settings).examples, settings);
  if (!rent.matched) throw new Error('No rent post is matched to a parcel with these settings.');
  const forSale = prepare(offers, 'for_sale', settings).examples;
  return {
    settings,
    rent,
    sale: fitSale(forSale, settings),
    evaluation: evaluate(offers, fmr, settings, [], rent),
    misses: { rent: rentMisses(rent, KNOWN.bathrooms), parcel: rentMisses(rent, KNOWN.parcel), sale: saleMisses(forSale, settings) },
    ladder: errorByFact(rent),
    sales: saleExamples(forSale, settings),
  };
}
