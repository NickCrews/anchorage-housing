/**
 * Readings: what a reader found in each distinct post text, kept in the
 * package's `readings.jsonl`, one JSON object per line, by text key. The
 * file is committed, so it holds nothing the import does not publish: no
 * text, and no address of someone looking for a place.
 *
 * A reader follows `INSTRUCTIONS.md` and is given posts by number, in batch
 * files; see `batch.ts`.
 */

import { fileURLToPath } from 'node:url';

import { PLACES, zipPlace } from './places.ts';
import {
  BUILDING_KINDS,
  OFFER_KINDS,
  type BuildingKind,
  type Extracted,
  type OfferKind,
  type ParsedOffer,
  type ParsedPost,
  type ParsedPrice,
  type Span,
} from './types.ts';

export const READINGS_PATH = fileURLToPath(new URL('../readings.jsonl', import.meta.url));

/** One offer, in the short names `INSTRUCTIONS.md` defines. */
export interface ReadOffer {
  kind: OfferKind;
  building?: BuildingKind;
  beds?: number;
  baths?: number;
  sqft?: number;
  rent?: number;
  period?: 'month' | 'week' | 'night';
  price?: number;
  deposit?: number;
  address?: string;
  place?: string;
  furnished?: boolean;
  utilities?: boolean;
}

export interface Reading {
  text_key: string;
  /** Who read it, and the version of the instructions they followed: `claude@1`. */
  reader: string;
  offers: ReadOffer[];
}

const isAmount = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isCount = (max: number) => (v: unknown) => typeof v === 'number' && v >= 0 && v <= max;
const isBoolean = (v: unknown) => typeof v === 'boolean';
const oneOf = (values: readonly string[]) => (v: unknown) => values.includes(v as string);

const FIELD_CHECKS: Record<keyof ReadOffer, (v: unknown) => boolean> = {
  kind: oneOf(OFFER_KINDS),
  building: oneOf(BUILDING_KINDS),
  beds: isCount(60),
  baths: isCount(60),
  sqft: isAmount,
  rent: isAmount,
  period: oneOf(['month', 'week', 'night']),
  price: isAmount,
  deposit: isAmount,
  address: (v) => typeof v === 'string' && v.trim() !== '',
  place: oneOf(PLACES),
  furnished: isBoolean,
  utilities: isBoolean,
};

const ADVERTISES_ADDRESS: readonly OfferKind[] = ['for_rent', 'for_sale'];

/** What is wrong with the form of an offer, or an empty list. */
export function offerProblems(offer: unknown): string[] {
  if (typeof offer !== 'object' || offer === null) return ['an offer is not an object'];
  const problems = Object.entries(offer).flatMap(([field, value]) => {
    const check = Object.hasOwn(FIELD_CHECKS, field) ? FIELD_CHECKS[field as keyof ReadOffer] : null;
    if (!check) return [`unknown field ${field}`];
    return check(value) ? [] : [`${field}: ${JSON.stringify(value)}`];
  });
  if (!('kind' in offer)) problems.push('no kind');
  return problems;
}

const comparable = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Values in an offer that its text does not contain: a sign the reader
 * mixed up two posts or made something up. A correct reading can have one,
 * such as a price the text spells in words.
 */
export function unsupportedValues(text: string, offer: ReadOffer): string[] {
  const missing: string[] = [];
  for (const field of ['rent', 'price', 'deposit', 'sqft'] as const) {
    const amount = offer[field];
    if (amount !== undefined && !amountSpan(text, amount)) missing.push(`${field} ${amount}`);
  }
  if (offer.address && !comparable(text).includes(comparable(offer.address))) missing.push(`address ${offer.address}`);
  return missing;
}

/** An offer as it may be committed: with an address only on an advertisement for a dwelling. */
export function publishable(offer: ReadOffer): ReadOffer {
  if (offer.address === undefined || ADVERTISES_ADDRESS.includes(offer.kind)) return offer;
  const { address: _, ...rest } = offer;
  return rest;
}

/** The first place `text` writes `amount` (`$1,450`, `1450.00`, `$385k`), with its dollar sign. */
export function amountSpan(text: string, amount: number): Span | null {
  const forms = [amount.toLocaleString('en-US'), String(amount)].map((form) => form.replace('.', '\\.'));
  const thousands = String(amount / 1000).replace('.', '\\.');
  const match = new RegExp(`\\$?\\s?(?<![\\d.,])(?:(?:${forms.join('|')})(?!\\d|,\\d{3})|${thousands}\\s?k\\b)`, 'i').exec(text);
  if (!match) return null;
  const leading = match[0].length - match[0].trimStart().length;
  return [match.index + leading, match.index + match[0].length];
}

function wordSpan(text: string, value: string): Span | null {
  const at = text.toLowerCase().indexOf(value.toLowerCase());
  return at < 0 ? null : [at, at + value.length];
}

/**
 * The import's form of a reading, with the place in `text` of each value
 * that can be found there. An offer whose reading names no place is in the
 * town of the ZIP code the text gives.
 */
export function parsedPost(reading: Reading, text: string): ParsedPost {
  const value = <T>(v: T | undefined, span: Span | null = null): Extracted<T> | null => (v === undefined ? null : { value: v, span, confidence: null });
  const zip = zipPlace(text);
  const offers = reading.offers.map((offer): ParsedOffer => {
    const wanted = offer.kind === 'wanted_to_rent' || offer.kind === 'wanted_to_buy';
    const prices: ParsedPrice[] = [];
    const add = (amount: number | undefined, role: ParsedPrice['role'], period: ParsedPrice['period']) => {
      if (amount !== undefined) prices.push({ amount, role, period, span: amountSpan(text, amount) });
    };
    add(offer.rent, wanted ? 'budget' : 'rent', offer.period ?? 'month');
    add(offer.price, wanted ? 'budget' : 'sale', null);
    add(offer.deposit, 'deposit', null);
    return {
      offerKind: offer.kind,
      offerKindConfidence: null,
      buildingKind: value(offer.building, offer.building ? wordSpan(text, offer.building) : null),
      bedrooms: value(offer.beds),
      bathrooms: value(offer.baths),
      sqft: value(offer.sqft, offer.sqft ? amountSpan(text, offer.sqft) : null),
      prices,
      address: value(offer.address, offer.address ? wordSpan(text, offer.address) : null),
      placeHint: offer.place ? value(offer.place, wordSpan(text, offer.place)) : value(zip?.place, zip?.span),
      furnished: value(offer.furnished),
      utilitiesIncluded: value(offer.utilities),
    };
  });
  return { textKey: reading.text_key, parser: reading.reader, housingProbability: offers.length ? 1 : 0, offers, classifications: [] };
}

export function readReadings(jsonl: string): Map<string, Reading> {
  const readings = jsonl.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line) as Reading);
  return new Map(readings.map((r) => [r.text_key, r]));
}

/** Sorted by text key, so two branches that add readings merge cleanly. */
export function writeReadings(readings: ReadonlyMap<string, Reading>): string {
  return [...readings.values()]
    .sort((a, b) => (a.text_key < b.text_key ? -1 : 1))
    .map((r) => `${JSON.stringify(r)}\n`)
    .join('');
}
