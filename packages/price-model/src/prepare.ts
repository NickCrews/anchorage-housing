/**
 * Offers into examples: which offers count, which values to believe, and
 * how reposts combine, each decided by `ModelSettings`.
 */

import { marketOf } from './markets.ts';
import type { OfferRow } from './rows.ts';
import type { ModelSettings } from './settings.ts';

export interface Example {
  id: string;
  /** Cross-validation keeps a group in one fold: reposts of the same text. */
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
  parcelType: string | null;
  appraisedValue: number | null;
}

export interface Prepared {
  examples: Example[];
  /** Offers left out, by reason. */
  dropped: Record<string, number>;
}

function believed<T>(value: T | null, confidence: number | null, settings: ModelSettings): T | null {
  return value !== null && (confidence === null || confidence >= settings.minFieldConfidence) ? value : null;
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
    if ((row.housing_probability ?? 0) < settings.minHousingProbability) {
      drop('probably not housing');
      continue;
    }
    if (price < lo || price > hi) {
      drop('price out of range');
      continue;
    }
    const market = marketOf(row.place_hint, row.group_place_hint);
    if (settings.markets.length && !settings.markets.includes(market)) {
      drop('other market');
      continue;
    }
    if (settings.postedSince && row.posted_on < settings.postedSince) {
      drop('posted too early');
      continue;
    }
    kept.push({
      id: row.post_occurrence_id,
      group: row.normalized_text_key ?? row.post_occurrence_id,
      price,
      postedOn: row.posted_on,
      market,
      area: row.community_council ?? market,
      bedrooms: believed(row.bedrooms, row.bedrooms_confidence, settings),
      bathrooms: believed(row.bathrooms, row.bathrooms_confidence, settings),
      sqft: believed(row.sqft, row.sqft_confidence, settings),
      buildingKind: believed(row.building_kind, row.building_kind_confidence, settings),
      furnished: row.furnished,
      utilitiesIncluded: row.utilities_included,
      parcelType: row.parcel_type,
      appraisedValue: row.parcel_appraised_total_value,
    });
  }
  if (settings.dedupe === 'none') return { examples: kept, dropped };
  const latest = new Map<string, Example>();
  for (const example of kept) {
    const seen = latest.get(example.group);
    if (!seen || example.postedOn > seen.postedOn) {
      if (seen) drop('repost');
      latest.set(example.group, example);
    } else drop('repost');
  }
  return { examples: [...latest.values()], dropped };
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
