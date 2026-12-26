/**
 * How far off the models are, offer by offer and fact by fact, for a page that
 * explains them. Every estimate is for an offer the model did not see.
 */

import { median, type Example } from './prepare.ts';
import { crossValidate, parcelExamples, parcelSettings } from './rent.ts';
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

export const rentMisses = (examples: readonly Example[], settings: ModelSettings): Miss[] =>
  missesOf(examples, crossValidate(examples, settings).map(Math.exp));

export const parcelRentMisses = (examples: readonly Example[], settings: ModelSettings): Miss[] =>
  rentMisses(parcelExamples(examples), parcelSettings(settings));

export const saleMisses = (examples: readonly Example[], settings: ModelSettings): Miss[] =>
  missesOf(saleExamples(examples, settings), crossValidateSale(examples, settings).map((e) => e.estimate));

export type LadderStep = 'nothing' | 'area' | 'dwellings' | 'values' | 'year' | 'bedrooms';

const LADDER: { step: LadderStep; adds: (keyof ModelSettings['features'])[] }[] = [
  { step: 'nothing', adds: [] },
  { step: 'area', adds: ['area'] },
  { step: 'dwellings', adds: ['parcelType', 'livingUnits'] },
  { step: 'values', adds: ['landValue', 'buildingValue'] },
  { step: 'year', adds: ['yearBuilt'] },
  { step: 'bedrooms', adds: ['bedrooms'] },
];

/** The median error on offers matched to a parcel as the model is told one more thing at a time. */
export function errorByFact(examples: readonly Example[], settings: ModelSettings): { step: LadderStep; error: number }[] {
  const matched = parcelExamples(examples);
  const features = Object.fromEntries(Object.keys(settings.features).map((f) => [f, false])) as ModelSettings['features'];
  return LADDER.map(({ step, adds }) => {
    for (const f of adds) features[f] = true;
    return { step, error: median(rentMisses(matched, { ...settings, features: { ...features } }).map((m) => m.error)) };
  });
}
