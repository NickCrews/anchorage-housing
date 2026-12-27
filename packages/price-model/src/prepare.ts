/**
 * Offers into examples: which offers count, which values to believe, and
 * how reposts combine, each decided by `ModelSettings`.
 */

import { marketOf } from './markets.ts';
import type { OfferRow } from './rows.ts';
import type { ModelSettings } from './settings.ts';

export interface Example {
  id: string;
  /** The same for posts with the same words. */
  text: string;
  /**
   * Cross-validation keeps a group in one fold: offers at one street address,
   * else reposts of the same text. Were an address in two folds, the model
   * would be scored on parcels it had seen the price of.
   */
  group: string;
  price: number;
  postedOn: string;
  market: string;
  /** The community council when geocoded, else the market. */
  area: string;
  bedrooms: number | null;
  bathrooms: number | null;
  sqft: number | null;
  buildingKind: string | null;
  furnished: boolean | null;
  utilitiesIncluded: boolean | null;
  /** The one parcel offered, when it could be singled out. */
  parcelId: string | null;
  parcelType: string | null;
  /** The parcel's, or the median of its condo building's. */
  appraisedValue: number | null;
  landValue: number | null;
  buildingValue: number | null;
  livingUnits: number | null;
  yearBuilt: number | null;
}

export interface Prepared {
  examples: Example[];
  /** Offers left out, by reason. */
  dropped: Record<string, number>;
}

export function prepare(rows: readonly OfferRow[], kind: 'for_rent' | 'for_sale', settings: ModelSettings): Prepared {
  const dropped: Record<string, number> = {};
  const drop = (reason: string) => {
    dropped[reason] = (dropped[reason] ?? 0) + 1;
  };
  const [lo, hi] = kind === 'for_rent' ? settings.rentRange : settings.saleRange;
  const kept: Example[] = [];
  for (const row of rows) {
    if (row.offer_kind !== kind) continue;
    const price = kind === 'for_rent' ? row.monthly_rent : row.sale_price;
    if (price === null) {
      drop('no price');
      continue;
    }
    if (price < lo || price > hi) {
      drop('price out of range');
      continue;
    }
    // Not from the parcel: an address in another town can match a street here.
    const market = marketOf(row.place_hint, row.group_place_hint);
    if (settings.markets.length && !settings.markets.includes(market)) {
      drop('other market');
      continue;
    }
    if (settings.postedSince && row.posted_on < settings.postedSince) {
      drop('posted too early');
      continue;
    }
    const text = row.normalized_text_key ?? row.post_occurrence_id;
    kept.push({
      id: `${row.post_occurrence_id}-${row.offer_index}`,
      // One text can offer several dwellings.
      text: `${text}-${row.offer_index}`,
      group: row.geocoded_address?.split(',')[0]!.toUpperCase() ?? text,
      price,
      postedOn: row.posted_on,
      market,
      area: row.community_council ?? market,
      bedrooms: row.bedrooms,
      bathrooms: row.bathrooms,
      sqft: row.sqft,
      buildingKind: row.building_kind,
      furnished: row.furnished,
      utilitiesIncluded: row.utilities_included,
      parcelId: row.parcel_id,
      parcelType: row.parcel_type,
      appraisedValue: row.parcel_appraised_total_value,
      landValue: row.parcel_appraised_land_value,
      buildingValue: row.parcel_appraised_building_value,
      livingUnits: row.parcel_total_living_units,
      yearBuilt: row.parcel_year_built,
    });
  }
  if (settings.dedupe === 'none') return { examples: kept, dropped };
  // A parcel is sold as one, but can hold several dwellings to rent, told
  // apart by their bedrooms and rent.
  const parcelKey = (e: Example) => {
    if (e.parcelId === null) return e.id;
    return kind === 'for_sale' ? e.parcelId : `${e.parcelId}|${e.bedrooms}|${e.price}`;
  };
  const examples = withoutTwins(latestOfEach(latestOfEach(kept, (e) => e.text), parcelKey));
  if (examples.length < kept.length) dropped.repost = kept.length - examples.length;
  return { examples, dropped };
}

/** The latest posted example for each key. */
function latestOfEach(examples: readonly Example[], keyOf: (e: Example) => string): Example[] {
  const latest = new Map<string, Example>();
  for (const example of examples) {
    const seen = latest.get(keyOf(example));
    if (!seen || example.postedOn > seen.postedOn) latest.set(keyOf(example), example);
  }
  return [...latest.values()];
}

const TWIN_DAYS = 7;

/**
 * Without the offers that matched no parcel and say all the same as a later one posted
 * within `TWIN_DAYS`: one ad, reworded for the next group.
 */
function withoutTwins(examples: readonly Example[]): Example[] {
  const kept: Example[] = [];
  const next = new Map<string, number>();
  for (const e of [...examples].sort((a, b) => b.postedOn.localeCompare(a.postedOn))) {
    if (e.appraisedValue === null) {
      const facts = [e.area, e.buildingKind, e.bedrooms, e.bathrooms, e.sqft, e.furnished, e.utilitiesIncluded, e.price].join('|');
      const day = Date.parse(e.postedOn) / 86_400_000;
      const later = next.get(facts);
      next.set(facts, day);
      if (later !== undefined && later - day <= TWIN_DAYS) continue;
    }
    kept.push(e);
  }
  return kept;
}

/** Assign each group to a fold, deterministically, so reposts never straddle train and test. */
export function foldOf(group: string, folds: number): number {
  let h = 2166136261;
  for (let i = 0; i < group.length; i++) h = Math.imul(h ^ group.charCodeAt(i), 16777619);
  return (h >>> 0) % folds;
}

export function quantile(sorted: readonly number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export function median(values: readonly number[]): number {
  return quantile([...values].sort((a, b) => a - b), 0.5);
}
