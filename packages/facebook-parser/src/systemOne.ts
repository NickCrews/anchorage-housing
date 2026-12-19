/**
 * A parser on Cloudflare's System One models: Clairic extracts fields with
 * spans and confidences, and Clef answers classification questions with a
 * probability per option.
 *
 * Both models answer the same request shape wherever they run, so the parser
 * takes clients rather than a backend:
 *
 * - `clefHttpClient` posts to a `/v1/systemone` endpoint: `llama-server` with
 *   the Clef-Flash GGUF runs one locally (see the package README).
 * - `clairicMlxClient` (in `mlxClairic.ts`, Node on Apple Silicon only) runs
 *   Clairic-Flash in-process through `@mlx-node/lm`.
 * - `workersAiClient` posts to Cloudflare Workers AI, for either model.
 *
 * Every post is parsed by the rules parser first. Clef replaces its housing
 * probability and offer kind; Clairic replaces each field it answers with
 * confidence at least `minConfidence`. A post either model fails on keeps
 * the rules answer for that model's part, and is counted in `failures`.
 * The result is always one offer per post.
 */

import { mapWithConcurrency } from '@anchorage-housing/utils/concurrency';
import { HttpStatusError } from '@anchorage-housing/utils/http';
import { describeError, log } from '@anchorage-housing/utils/log';
import { MIN_HOUSING_PROBABILITY, RULES_VERSION, parseText } from './rules.ts';
import {
  BUILDING_KINDS,
  OFFER_KINDS,
  type BuildingKind,
  type Extracted,
  type OfferKind,
  type ParsedOffer,
  type ParsedPost,
  type ParsedPrice,
  type Parser,
  type PostText,
  type Span,
} from './types.ts';

/** Bump when the fields, questions or merge rules change, so cached results are not reused. */
export const SYSTEM_ONE_VERSION = '1';

export interface ClairicAnswer {
  value?: unknown;
  confidence?: number;
  span?: [number, number] | null;
}

export interface ClairicResponse {
  answers: Record<string, ClairicAnswer>;
}

export interface ClefAnswer {
  type: string;
  noul?: number;
  choice?: string;
  probabilities?: Record<string, number>;
  confidence?: number;
}

export interface ClefResponse {
  answers: Record<string, ClefAnswer>;
}

export interface ClairicClient {
  /** Names the model, e.g. `clairic-flash-q4`. */
  readonly name: string;
  extract(request: { state: string; fields: Record<string, unknown>; reference_date?: string }): Promise<ClairicResponse>;
}

export interface ClefClient {
  readonly name: string;
  decide(request: { state: string; questions: Record<string, unknown> }): Promise<ClefResponse>;
}

/** Clairic fields. Flat, one offer per post: the list-of-objects form returned no items on Clairic-Flash. */
export const CLAIRIC_FIELDS = {
  building_kind: {
    type: 'enum',
    enum: BUILDING_KINDS,
    instructions: 'What kind of place is offered or wanted. land is a lot with no dwelling.',
  },
  bedrooms: { type: 'number', instructions: 'Number of bedrooms; 0 for a studio.' },
  bathrooms: { type: 'number' },
  sqft: { type: 'number', instructions: 'Floor area in square feet.' },
  rent: { type: 'number', instructions: 'Rent asked, or offered by someone looking, in dollars.' },
  rent_period: { type: 'enum', enum: ['month', 'week', 'night'] },
  sale_price: { type: 'number', instructions: 'Asking price for a sale, in dollars.' },
  deposit: { type: 'number', instructions: 'Security deposit in dollars.' },
  address: { type: 'text', instructions: 'Street address, as written.' },
  place: { type: 'text', instructions: 'Town or neighborhood named.' },
  furnished: { type: 'boolean' },
  utilities_included: { type: 'boolean' },
} as const;

/** Clef questions. */
export const CLEF_QUESTIONS = {
  is_housing: {
    type: 'noul',
    instructions: 'Does this post offer, or ask for, a place to live in or a lot to buy?',
  },
  offer_kind: {
    type: 'choice',
    instructions: 'What is the poster doing?',
    criteria: {
      for_rent: 'Offering a whole dwelling (house, apartment, cabin, condo) for rent',
      room_for_rent: 'Offering a room in a shared dwelling for rent, or looking for a roommate',
      for_sale: 'Offering a dwelling or lot for sale',
      wanted_to_rent: 'Looking for a dwelling or room to rent',
      wanted_to_buy: 'Looking for a dwelling or lot to buy',
    },
  },
} as const;

function span(value: unknown): Span | null {
  return Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number')
    ? [value[0] as number, value[1] as number]
    : null;
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
const isBuildingKind = (v: unknown): v is BuildingKind => BUILDING_KINDS.includes(v as BuildingKind);

/** Apply Clef's answers to a rules result. Exported for tests. */
export function applyClef(post: ParsedPost, clef: ClefResponse): ParsedPost {
  const housing = clef.answers.is_housing?.noul;
  const kind = clef.answers.offer_kind;
  const probabilities = kind?.probabilities ?? {};
  const classifications = Object.entries(probabilities).map(([option, probability]) => ({
    question: 'offer_kind',
    option,
    probability,
  }));
  const offerKind = OFFER_KINDS.includes(kind?.choice as OfferKind) ? (kind!.choice as OfferKind) : null;
  const housingProbability = isNumber(housing) ? housing : post.housingProbability;
  const offers = post.offers.map((offer) =>
    offerKind
      ? { ...offer, offerKind, offerKindConfidence: kind?.confidence ?? probabilities[offerKind] ?? null, prices: rolePrices(offer.prices, offerKind) }
      : offer,
  );
  return {
    ...post,
    housingProbability,
    offers,
    classifications: classifications.length ? classifications : post.classifications,
  };
}

/** Re-label rules prices when Clef changes the offer kind: a wanted post's prices are budgets. */
function rolePrices(prices: ParsedPrice[], kind: OfferKind): ParsedPrice[] {
  const wanted = kind === 'wanted_to_rent' || kind === 'wanted_to_buy';
  return prices.map((p) => {
    if (p.role === 'deposit') return p;
    if (wanted) return { ...p, role: 'budget' };
    if (p.role === 'budget') return { ...p, role: kind === 'for_sale' ? 'sale' : 'rent' };
    return p;
  });
}

/** Apply Clairic's answers to an offer, keeping the rules value for any field Clairic leaves null or is unsure of. Exported for tests. */
export function applyClairic(offer: ParsedOffer, clairic: ClairicResponse, minConfidence: number): ParsedOffer {
  const a = clairic.answers;
  function pick<T>(name: string, isType: (v: unknown) => v is T, fallback: Extracted<T> | null): Extracted<T> | null {
    const answer = a[name];
    if (!answer || !isType(answer.value)) return fallback;
    const confidence = answer.confidence ?? null;
    if (confidence !== null && confidence < minConfidence) return fallback;
    return { value: answer.value, span: span(answer.span), confidence };
  }
  const confident = (name: string): ClairicAnswer | null => {
    const answer = a[name];
    return answer && isNumber(answer.value) && (answer.confidence ?? 1) >= minConfidence ? answer : null;
  };

  const wanted = offer.offerKind === 'wanted_to_rent' || offer.offerKind === 'wanted_to_buy';
  const prices: ParsedPrice[] = [];
  const rent = confident('rent');
  const sale = confident('sale_price');
  const deposit = confident('deposit');
  if (rent) {
    const period = a.rent_period?.value;
    prices.push({
      amount: rent.value as number,
      role: wanted ? 'budget' : 'rent',
      period: period === 'week' || period === 'night' ? period : 'month',
      span: span(rent.span),
    });
  }
  if (sale) prices.push({ amount: sale.value as number, role: wanted ? 'budget' : 'sale', period: null, span: span(sale.span) });
  if (deposit) prices.push({ amount: deposit.value as number, role: 'deposit', period: null, span: span(deposit.span) });

  return {
    ...offer,
    buildingKind: pick('building_kind', isBuildingKind, offer.buildingKind),
    bedrooms: pick('bedrooms', isNumber, offer.bedrooms),
    bathrooms: pick('bathrooms', isNumber, offer.bathrooms),
    sqft: pick('sqft', isNumber, offer.sqft),
    prices: prices.length ? prices : offer.prices,
    address: pick('address', isText, offer.address),
    placeHint: pick('place', isText, offer.placeHint),
    furnished: pick('furnished', isBoolean, offer.furnished),
    utilitiesIncluded: pick('utilities_included', isBoolean, offer.utilitiesIncluded),
  };
}

export interface SystemOneSettings {
  clef?: ClefClient;
  clairic?: ClairicClient;
  /** Clairic answers below this confidence keep the rules value. Default 0.6. */
  minConfidence?: number;
  /** Posts below this housing probability get no offer and skip Clairic. Default 0.3. */
  minHousingProbability?: number;
  /** Posts in flight at once. Default 1: a local model serves one request at a time. */
  concurrency?: number;
}

export interface SystemOneParser extends Parser {
  /** Posts a model failed on since the parser was made, by model. */
  readonly failures: { clef: number; clairic: number };
}

export function systemOneParser(settings: SystemOneSettings): SystemOneParser {
  const { clef, clairic } = settings;
  const minConfidence = settings.minConfidence ?? 0.6;
  const minHousing = settings.minHousingProbability ?? MIN_HOUSING_PROBABILITY;
  const failures = { clef: 0, clairic: 0 };
  const parts = ['rules', clef?.name, clairic?.name].filter(Boolean);
  return {
    name: parts.join('+'),
    version: `${SYSTEM_ONE_VERSION}.${RULES_VERSION}.${minConfidence}`,
    failures,
    async parse(posts: readonly PostText[]) {
      return mapWithConcurrency(posts, settings.concurrency ?? 1, async (post) => {
        // Every post gets a rules offer; it is dropped below if the post turns out not to be housing.
        let parsed = parseText(post, clef ? 0 : minHousing);
        if (clef) {
          try {
            parsed = applyClef(parsed, await clef.decide({ state: post.text, questions: CLEF_QUESTIONS }));
          } catch (err) {
            failures.clef += 1;
            log.warn(`${clef.name} failed on ${post.textKey}: ${describeError(err)}`);
          }
        }
        if (clairic && parsed.offers.length > 0 && parsed.housingProbability >= minHousing) {
          try {
            const answer = await clairic.extract({
              state: post.text,
              fields: CLAIRIC_FIELDS,
              ...(post.postedOn ? { reference_date: post.postedOn } : {}),
            });
            parsed = { ...parsed, offers: parsed.offers.map((o) => applyClairic(o, answer, minConfidence)) };
          } catch (err) {
            failures.clairic += 1;
            log.warn(`${clairic.name} failed on ${post.textKey}: ${describeError(err)}`);
          }
        }
        return parsed.housingProbability >= minHousing ? parsed : { ...parsed, offers: [] };
      });
    },
  };
}

async function postJson<T>(fetchFn: typeof fetch, url: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    await response.text();
    throw new HttpStatusError(response.status, url);
  }
  return (await response.json()) as T;
}

/** A Clef model behind a `/v1/systemone` endpoint, such as `llama-server` on `http://127.0.0.1:8931`. */
export function clefHttpClient(baseUrl: string, options: { name?: string; fetch?: typeof fetch } = {}): ClefClient {
  const fetchFn = options.fetch ?? globalThis.fetch;
  return {
    name: options.name ?? 'clef-flash',
    decide: (request) => postJson<ClefResponse>(fetchFn, `${baseUrl.replace(/\/$/, '')}/v1/systemone`, request),
  };
}

/**
 * Cloudflare Workers AI. `model` is e.g. `@cf/cloudflare/clairic` or
 * `@cf/cloudflare/clef-flash`.
 *
 * TODO: untested against the live API; the request shape follows
 * Cloudflare's model pages (read 2026-12-06).
 */
export function workersAiClient(settings: { accountId: string; apiToken: string; model: string; fetch?: typeof fetch }) {
  const fetchFn = settings.fetch ?? globalThis.fetch;
  const url = `https://api.cloudflare.com/client/v4/accounts/${settings.accountId}/ai/run/${settings.model}`;
  const run = async <T>(body: unknown): Promise<T> => {
    const json = await postJson<{ success?: boolean; result?: T; errors?: unknown }>(fetchFn, url, body, {
      authorization: `Bearer ${settings.apiToken}`,
    });
    if (json.success === false || json.result === undefined) {
      throw new Error(`${settings.model} returned no result: ${JSON.stringify(json.errors ?? json).slice(0, 300)}`);
    }
    return json.result;
  };
  const name = `workers-ai:${settings.model.split('/').pop()}`;
  return {
    clairic: { name, extract: (request) => run<ClairicResponse>(request) } satisfies ClairicClient,
    clef: { name, decide: (request) => run<ClefResponse>(request) } satisfies ClefClient,
  };
}
