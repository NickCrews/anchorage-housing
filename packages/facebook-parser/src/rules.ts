/**
 * A deterministic parser built from regular expressions and keyword lists.
 *
 * It needs no network, so it runs offline, in tests and in the browser, and
 * gives a baseline to measure a model parser against. It returns at most one
 * offer per post: the first bedroom count, bathroom count and square footage
 * it finds, and every dollar amount, each given a role from the words around
 * it. Confidences are fixed per rule, not calibrated.
 */

import type {
  BuildingKind,
  Classification,
  Extracted,
  OfferKind,
  ParsedOffer,
  ParsedPost,
  ParsedPrice,
  Parser,
  PostText,
  PricePeriod,
  Span,
} from './types.ts';

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
};

/** Sale prices start here; a smaller dollar amount in a sale post is a deposit, fee or rent. */
const MIN_SALE_PRICE = 20_000;
/** Rents and budgets above this are sale prices or noise. */
const MAX_MONTHLY_RENT = 15_000;

const WANTED =
  /\b(iso|in search of|looking for|searching for|seeking|need(?:ing)? (?:a|an|to find)|in need of|wanting to (?:rent|buy)|we are looking|i am looking|i'm looking|hoping to find)\b/i;
const BUDGET_WORDS = /\b(budget|afford|pre-?approved|up to|max(?:imum)?|cash buyer)\b/i;
const BUY_WORDS = /\b(buy|purchase|for sale|own(?:ing)? a home|mortgage|owner financ\w*|asking price|listed at|sold|pending|price (?:reduced|drop|improvement)|mls|realtor|real estate|acre(?:s|age)?|lot for sale)\b/i;
const RENT_WORDS =
  /\b(for rent|rent(?:al|ing)?|lease|leasing|tenant|per month|a month|\/mo(?:nth)?|monthly|deposit|move[- ]in|landlord|utilities|sublet|sublease|available (?:now|immediately|on|starting|for))\b/i;
const ROOM_WORDS =
  /\b(room for rent|room available|rooms? (?:for rent|available)|roommate|room ?mate|house ?mate|private room|share (?:a|the|my) (?:house|home|apartment)|shared (?:house|home|kitchen|bath)|renting (?:a|out a|out my) room)\b/i;
const HOUSING_WORDS =
  /\b(bed(?:room)?s?|br|bd|bath(?:room)?s?|ba|sq\.? ?ft|sqft|square feet|apartment|apt|house|home|condo|duplex|triplex|fourplex|townhouse|cabin|studio|rent|lease|tenant|landlord|room|for sale|acres?|lot|mobile home|manufactured|trailer|dry cabin|move[- ]in|deposit|housing|place to (?:live|stay))\b/gi;

const BUILDING_PATTERNS: [BuildingKind, RegExp][] = [
  ['manufactured_home', /\b(manufactured home|mobile home|trailer|single[- ]wide|double[- ]wide)\b/i],
  ['cabin', /\b(dry cabin|cabin)\b/i],
  ['multiplex', /\b(duplex|triplex|tri-plex|fourplex|4-plex|four-plex|multiplex|multi-family)\b/i],
  ['townhouse', /\b(townhouse|town house|townhome)\b/i],
  ['condo', /\b(condo|condominium)\b/i],
  ['apartment', /\b(apartment|apt|studio|efficiency|basement unit|mother[- ]in[- ]law)\b/i],
  ['land', /\b(lot for sale|vacant lot|vacant land|acres? of land|raw land|land for sale|building lot)\b/i],
  ['house', /\b(house|home|single[- ]family|ranch|cottage|bungalow)\b/i],
];

/** The places inside the Muni, as the rules parser spells them. */
export const MUNI_PLACES: ReadonlySet<string> = new Set([
  'Anchorage',
  'Eagle River',
  'Chugiak',
  'Girdwood',
  'Indian',
  'Peters Creek',
  'Birchwood',
  'Muldoon',
  'Mountain View',
  'Midtown',
  'Downtown',
  'Spenard',
  'Fairview',
  'Government Hill',
  'Airport Heights',
  'Rogers Park',
  'Turnagain',
  'Sand Lake',
  'Huffman',
  'Hillside',
  'South Anchorage',
  'East Anchorage',
  'West Anchorage',
  'JBER',
]);

/** Every place the rules parser recognizes. */
const PLACES = [
  ...MUNI_PLACES,
  'Wasilla',
  'Palmer',
  'Big Lake',
  'Houston',
  'Willow',
  'Talkeetna',
  'Sutton',
  'Butte',
  'Knik',
  'Mat-Su',
  'Juneau',
  'Douglas',
  'Mendenhall Valley',
  'Auke Bay',
  'Fairbanks',
  'North Pole',
  'Ester',
  'Sitka',
  'Ketchikan',
  'Kodiak',
  'Kenai',
  'Soldotna',
  'Sterling',
  'Nikiski',
  'Homer',
  'Seward',
  'Valdez',
  'Cordova',
  'Bethel',
  'Nome',
  'Kotzebue',
  'Dillingham',
  'Petersburg',
  'Wrangell',
  'Haines',
  'Skagway',
  'Delta Junction',
  'Tok',
  'Glennallen',
];
const PLACE_PATTERN = new RegExp(`\\b(${PLACES.map((p) => p.replace(/[-]/g, '[- ]?')).join('|')})\\b`, 'i');

const STREET_SUFFIX =
  'St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Cir|Circle|Pl|Place|Blvd|Boulevard|Way|Loop|Hwy|Highway|Pkwy|Parkway|Ter|Terrace|Trl|Trail|Pt|Point|Ridge|Run|Spur|Hts|Heights';
// Spaces, not \\s: an address never spans a line break, and a ZIP code on the line above is not part of it.
const ADDRESS_PATTERN = new RegExp(
  `\\b\\d{2,6} +(?:[NSEW]\\.? +)?(?:[A-Z0-9][A-Za-z0-9'.]* +){1,4}(?:${STREET_SUFFIX})\\b\\.?(?: +(?:N|S|E|W|NE|NW|SE|SW)\\b)?(?:,? *(?:Unit|Apt|#) *[A-Za-z0-9-]+)?`,
);

const BEDROOM_PATTERN =
  /\b(\d{1,2}|one|two|three|four|five|six|seven|eight)\s*(?:-|\s)?\s*(?:bed(?:room)?s?|bd(?:rm)?s?|br|bdr)\b|\b(studio|efficiency)\b/i;
const BATHROOM_PATTERN = /\b(\d(?:\.\d)?|one|two|three|four)\s*(?:-|\s)?\s*(?:full\s+)?(?:bath(?:room)?s?|ba)\b/i;
const SQFT_PATTERN = /\b(\d{1,2},\d{3}|\d{3,5})\s*(?:\+\s*)?(?:sq\.?\s*f(?:ee)?t\.?|sqft|square\s+f(?:ee|oo)t|sf)\b/i;
const PRICE_PATTERN = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?(\s?[kK]\b)?/g;
const FURNISHED = /\b(fully furnished|furnished)\b/i;
const UNFURNISHED = /\b(unfurnished|not furnished)\b/i;
const UTILITIES_INCLUDED = /\b(utilities (?:are |is )?included|all utilities|utilities paid|includes (?:all )?utilities|util(?:ities|s)? incl)/i;

function spanOf(match: RegExpExecArray | RegExpMatchArray): Span {
  const start = match.index ?? 0;
  return [start, start + match[0].length];
}

function extracted<T>(value: T, match: RegExpExecArray | RegExpMatchArray, confidence: number): Extracted<T> {
  return { value, span: spanOf(match), confidence };
}

function wordNumber(text: string): number {
  return NUMBER_WORDS[text.toLowerCase()] ?? Number(text);
}

/** A rough probability that a post is about housing, from how many housing words it uses. */
export function housingProbability(text: string): number {
  const hits = text.match(HOUSING_WORDS)?.length ?? 0;
  if (hits === 0) return 0.05;
  return Math.min(0.97, 0.3 + 0.15 * hits);
}

function classifyOffer(text: string, prices: number[]): { kind: OfferKind; confidence: number; probabilities: Record<OfferKind, number> } {
  // An advertisement with a sale price can say "looking for space"; a buyer states a budget instead.
  const bigPrice = prices.some((p) => p >= MIN_SALE_PRICE);
  const wanted = WANTED.test(text.slice(0, 400)) && (!bigPrice || BUDGET_WORDS.test(text));
  const buy = BUY_WORDS.test(text);
  const rent = RENT_WORDS.test(text);
  const room = ROOM_WORDS.test(text);
  const scores: Record<OfferKind, number> = {
    for_rent: 0.1 + (rent ? 0.5 : 0) + (!bigPrice && prices.length > 0 ? 0.2 : 0),
    room_for_rent: 0.05 + (room ? 0.8 : 0),
    for_sale: 0.05 + (buy ? 0.4 : 0) + (bigPrice ? 0.5 : 0) - (rent && !bigPrice ? 0.3 : 0),
    wanted_to_rent: wanted ? 0.6 + (rent || room ? 0.3 : 0) : 0.02,
    wanted_to_buy: wanted && (buy || bigPrice) ? 0.8 : 0.01,
  };
  if (wanted) {
    scores.for_rent *= 0.3;
    scores.room_for_rent *= 0.3;
    scores.for_sale *= 0.3;
  }
  const total = Object.values(scores).reduce((a, b) => a + Math.max(b, 0.001), 0);
  const probabilities = Object.fromEntries(
    Object.entries(scores).map(([k, v]) => [k, Math.max(v, 0.001) / total]),
  ) as Record<OfferKind, number>;
  const [kind, confidence] = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0] as [OfferKind, number];
  return { kind, confidence, probabilities };
}

function periodAfter(text: string, end: number): PricePeriod {
  const after = text.slice(end, end + 24).toLowerCase();
  if (/^\s*(?:\/|per|a|each|every)?\s*(?:mo\b|month|mth)/.test(after) || /^\s*monthly/.test(after)) return 'month';
  if (/^\s*(?:\/|per|a)?\s*(?:wk|week)/.test(after) || /^\s*weekly/.test(after)) return 'week';
  if (/^\s*(?:\/|per|a)?\s*(?:night|nt|day)/.test(after) || /^\s*nightly/.test(after)) return 'night';
  return null;
}

function findPrices(text: string, offerKind: OfferKind): ParsedPrice[] {
  const prices: ParsedPrice[] = [];
  for (const match of text.matchAll(PRICE_PATTERN)) {
    let amount = Number(match[1]!.replace(/,/g, ''));
    if (match[2]) amount *= 1000;
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const span = spanOf(match);
    const before = text.slice(Math.max(0, span[0] - 30), span[0]).toLowerCase();
    let period = periodAfter(text, span[1]);
    let role: ParsedPrice['role'];
    const after = text.slice(span[1], span[1] + 16).toLowerCase();
    // "$40k price reduction", "$500 off": a change in price, not a price.
    if (/^\s*(?:price )?(?:reduction|drop|decrease|off\b|reduced|lower)/.test(after)) continue;
    if (/deposit|security|pet fee|application fee|down payment|down\s*$/.test(before) || /^\s*(?:security )?deposit|^\s*down\b/.test(after)) {
      role = 'deposit';
      period = null;
    } else if (offerKind === 'wanted_to_rent' || offerKind === 'wanted_to_buy') {
      role = 'budget';
    } else if (amount >= MIN_SALE_PRICE || (offerKind === 'for_sale' && period === null && amount >= 1000)) {
      role = 'sale';
      period = null;
    } else {
      role = 'rent';
      if (period === null && amount >= 200 && amount <= MAX_MONTHLY_RENT) period = 'month';
    }
    if (role === 'rent' && period === 'month' && amount > MAX_MONTHLY_RENT) continue;
    prices.push({ amount, role, period, span });
  }
  return prices;
}

/** Below this housing probability the rules parser makes no offer. */
export const MIN_HOUSING_PROBABILITY = 0.3;

/**
 * Parse one post's text. A post below `minHousing` gets no offer; pass 0 to
 * always get one, when another model decides whether the post is housing.
 */
export function parseText(post: PostText, minHousing = MIN_HOUSING_PROBABILITY): ParsedPost {
  const { text } = post;
  const probability = housingProbability(text);
  const rawAmounts = [...text.matchAll(PRICE_PATTERN)].map((m) => Number(m[1]!.replace(/,/g, '')) * (m[2] ? 1000 : 1));
  const offerKind = classifyOffer(text, rawAmounts);
  const classifications: Classification[] = Object.entries(offerKind.probabilities).map(([option, p]) => ({
    question: 'offer_kind',
    option,
    probability: p,
  }));
  if (probability < minHousing) return { textKey: post.textKey, housingProbability: probability, offers: [], classifications };

  const bedroomMatch = text.match(BEDROOM_PATTERN);
  const bathroomMatch = text.match(BATHROOM_PATTERN);
  const sqftMatch = text.match(SQFT_PATTERN);
  const addressMatch = text.match(ADDRESS_PATTERN);
  const placeMatch = text.match(PLACE_PATTERN);

  let buildingKind: Extracted<BuildingKind> | null = null;
  for (const [kind, pattern] of BUILDING_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      buildingKind = extracted(kind, match, 0.7);
      break;
    }
  }

  const furnished = text.match(UNFURNISHED) ?? text.match(FURNISHED);
  const utilities = text.match(UTILITIES_INCLUDED);

  const offer: ParsedOffer = {
    offerKind: offerKind.kind,
    offerKindConfidence: offerKind.confidence,
    buildingKind,
    bedrooms: bedroomMatch
      ? extracted(bedroomMatch[2] ? 0 : wordNumber(bedroomMatch[1]!), bedroomMatch, 0.85)
      : null,
    bathrooms: bathroomMatch ? extracted(wordNumber(bathroomMatch[1]!), bathroomMatch, 0.8) : null,
    sqft: sqftMatch ? extracted(Number(sqftMatch[1]!.replace(/,/g, '')), sqftMatch, 0.85) : null,
    prices: findPrices(text, offerKind.kind),
    address: addressMatch ? extracted(addressMatch[0].trim().replace(/[.,]$/, ''), addressMatch, 0.6) : null,
    placeHint: placeMatch ? extracted(canonicalPlace(placeMatch[1]!), placeMatch, 0.7) : null,
    furnished: furnished ? extracted(!/un|not/i.test(furnished[0]), furnished, 0.8) : null,
    utilitiesIncluded: utilities ? extracted(true, utilities, 0.7) : null,
  };
  return { textKey: post.textKey, housingProbability: probability, offers: [offer], classifications };
}

function canonicalPlace(found: string): string {
  const key = found.toLowerCase().replace(/[- ]/g, '');
  return PLACES.find((p) => p.toLowerCase().replace(/[- ]/g, '') === key) ?? found;
}

/** Bump when a rule changes, so cached results from the old rules are not reused. */
export const RULES_VERSION = '2';

export const rulesParser: Parser = {
  name: 'rules',
  version: RULES_VERSION,
  async parse(posts) {
    return posts.map((post) => parseText(post));
  },
};
