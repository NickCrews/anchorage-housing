/**
 * How far off the models are, offer by offer and fact by fact, for a page that
 * explains them. Every estimate is for an offer the model did not see.
 */

import { median, type Example } from './prepare.ts';
import { KNOWN, type Feature, type RentModel } from './rent.ts';
import { crossValidateSale, saleExamples } from './sale.ts';
import type { ModelSettings } from './settings.ts';

export interface Miss {
  example: Example;
  estimate: number;
  /** |estimate - asking price| / asking price. */
  error: number;
}

const missesOf = (examples: readonly Example[], estimates: readonly number[]): Miss[] =>
  examples
    .map((example, i) => ({ example, estimate: estimates[i]!, error: Math.abs(estimates[i]! - example.price) / example.price }))
    .filter((m) => Number.isFinite(m.error));

/** On the offers matched to a parcel, the model told only `facts` of each. */
export const rentMisses = (model: RentModel, facts: readonly Feature[] = KNOWN.everything): Miss[] =>
  missesOf(model.examples, model.heldOut(facts)).filter((m) => m.example.appraisedValue !== null);

export const saleMisses = (examples: readonly Example[], settings: ModelSettings): Miss[] =>
  missesOf(saleExamples(examples, settings), crossValidateSale(examples, settings).map((e) => e.estimate));

export type LadderStep = 'nothing' | 'area' | 'building' | 'values' | 'year' | 'bedrooms' | 'bathrooms' | 'everything';

const LADDER: { step: LadderStep; adds: readonly Feature[] }[] = [
  { step: 'nothing', adds: [] },
  { step: 'area', adds: ['area'] },
  { step: 'building', adds: ['buildingKind', 'livingUnits'] },
  { step: 'values', adds: ['landValue', 'buildingValue'] },
  { step: 'year', adds: ['yearBuilt'] },
  { step: 'bedrooms', adds: ['bedrooms'] },
  { step: 'bathrooms', adds: ['bathrooms'] },
  { step: 'everything', adds: ['sqft', 'furnished', 'utilitiesIncluded'] },
];

/** The median error on offers matched to a parcel as the model is told one more thing at a time. */
export function errorByFact(model: RentModel): { step: LadderStep; error: number }[] {
  const facts: Feature[] = [];
  return LADDER.map(({ step, adds }) => {
    facts.push(...adds);
    return { step, error: median(rentMisses(model, facts).map((m) => m.error)) };
  });
}
