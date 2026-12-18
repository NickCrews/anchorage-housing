/**
 * What a parser reads from a Facebook post and what it returns.
 *
 * A post can make several offers ("2BR for $1,400, 3BR for $1,800"), so a
 * parser returns a list. Every extracted value carries the span of post text
 * it came from, so the import can publish a short excerpt as evidence instead
 * of the post, and the parser's confidence, so the model can weigh it.
 */

/** What the poster is doing. */
export type OfferKind =
  /** Offering a whole dwelling for rent. */
  | 'for_rent'
  /** Offering a room inside a dwelling for rent, roommate posts included. */
  | 'room_for_rent'
  /** Offering a dwelling or lot for sale. */
  | 'for_sale'
  /** Looking for a dwelling or room to rent. */
  | 'wanted_to_rent'
  /** Looking for a dwelling or lot to buy. */
  | 'wanted_to_buy';

export const OFFER_KINDS: readonly OfferKind[] = [
  'for_rent',
  'room_for_rent',
  'for_sale',
  'wanted_to_rent',
  'wanted_to_buy',
];

/** What is offered, in the post's words, grouped by us. `land` is a lot with no dwelling. */
export type BuildingKind =
  | 'house'
  | 'apartment'
  | 'condo'
  | 'townhouse'
  | 'multiplex'
  | 'manufactured_home'
  | 'cabin'
  | 'land'
  | 'other';

export const BUILDING_KINDS: readonly BuildingKind[] = [
  'house',
  'apartment',
  'condo',
  'townhouse',
  'multiplex',
  'manufactured_home',
  'cabin',
  'land',
  'other',
];

/** What a price in a post is for. `budget` is what a poster looking for a place says they will pay. */
export type PriceRole = 'rent' | 'sale' | 'deposit' | 'budget';

/** The period a rent or budget covers; null for a sale price or deposit. */
export type PricePeriod = 'month' | 'week' | 'night' | null;

/** Character offsets into `PostText.text`, end exclusive. */
export type Span = readonly [number, number];

export interface Extracted<T> {
  value: T;
  /** Where in the text the value was read; null when the parser inferred it. */
  span: Span | null;
  /** The parser's probability that the value is right, 0 to 1; null when it gives none. */
  confidence: number | null;
}

export interface ParsedPrice {
  amount: number;
  role: PriceRole;
  period: PricePeriod;
  span: Span | null;
}

export interface ParsedOffer {
  offerKind: OfferKind;
  /** The parser's probability for `offerKind`. */
  offerKindConfidence: number | null;
  buildingKind: Extracted<BuildingKind> | null;
  /** 0 for a studio. */
  bedrooms: Extracted<number> | null;
  bathrooms: Extracted<number> | null;
  sqft: Extracted<number> | null;
  prices: ParsedPrice[];
  /** A street address as the post writes it. */
  address: Extracted<string> | null;
  /** A town or neighborhood the post names, such as "Eagle River" or "Midtown". */
  placeHint: Extracted<string> | null;
  furnished: Extracted<boolean> | null;
  utilitiesIncluded: Extracted<boolean> | null;
}

/** One answer to a classification question, kept with its probability. */
export interface Classification {
  question: string;
  option: string;
  probability: number;
}

export interface ParsedPost {
  textKey: string;
  /** Probability that the post offers or seeks housing at all. */
  housingProbability: number;
  offers: ParsedOffer[];
  classifications: Classification[];
}

/** The text of one post, as the parser sees it. */
export interface PostText {
  /** A stable key for the text, used for caching; the import uses an HMAC of the text. */
  textKey: string;
  text: string;
  /** When the post was made, for resolving relative dates. */
  postedOn: string | null;
}

/**
 * Extracts offers from a batch of posts. A parser takes many posts per call
 * so a remote backend can batch requests; results come back in input order.
 */
export interface Parser {
  /** Names the backend and model, e.g. `rules` or `workers-ai:clairic+clef-flash`. */
  readonly name: string;
  /** Changes whenever the parser's output for the same text could change. */
  readonly version: string;
  parse(posts: readonly PostText[]): Promise<ParsedPost[]>;
}

/**
 * The text a parser reads for a post: the title, then the body unless the
 * body repeats the title, then each line shown apart from the body (price,
 * beds, lease, other details, and a marketplace listing's location) that the
 * body lacks.
 */
export function postText(post: {
  title: string | null;
  body: string | null;
  price_text: string | null;
  beds_text?: string | null;
  lease_text?: string | null;
  other_details?: string | null;
  location_text?: string | null;
  surface?: string;
}): string {
  const parts: string[] = [];
  const title = post.title?.trim() ?? '';
  const body = post.body?.trim() ?? '';
  if (title && !body.startsWith(title)) parts.push(title);
  if (body) parts.push(body);
  const joined = parts.join('\n\n');
  const location = post.surface === 'marketplace' ? post.location_text : null;
  for (const line of [post.price_text, post.beds_text, post.lease_text, post.other_details, location]) {
    const text = line?.trim();
    if (text && !joined.includes(text)) parts.push(text);
  }
  return parts.join('\n\n');
}
