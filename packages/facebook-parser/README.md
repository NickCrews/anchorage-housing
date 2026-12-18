# `@anchorage-housing/facebook-parser`

Turns the text of a Facebook housing post into **offers**: what is offered
or wanted, in what building, how big, at what **asking price**, where. Both
words are defined in [TERMINOLOGY.md](TERMINOLOGY.md). The Facebook import
(`packages/facebook-import`) calls a parser once per distinct text.

Everything but `cache.ts` runs in the browser too.

## Interface

A parser takes a batch of post texts and returns one `ParsedPost` per text,
in the same order (`src/types.ts`):

```ts
interface Parser {
  readonly name: string;    // 'rules'
  readonly version: string; // changes whenever the output for the same text could change
  parse(posts: readonly PostText[]): Promise<ParsedPost[]>;
}
```

### Input

```ts
interface PostText {
  textKey: string;         // a stable key for the text; the import passes the HMAC text_key
  text: string;            // what the parser reads; build it with postText()
  postedOn: string | null; // 'YYYY-MM-DD'
}
```

`postText({ title, body, price_text, location_text, surface })` builds
`text` from a bundle's post row, joining these parts with a blank line:

- the title, unless the body starts with it;
- the body;
- Marketplace's price line, if the text lacks it;
- the location line, for a Marketplace listing only.

### Output

```ts
interface ParsedPost {
  textKey: string;
  housingProbability: number;        // that the post offers or seeks housing at all
  offers: ParsedOffer[];             // empty when the post is probably not about housing
  classifications: Classification[]; // { question: 'offer_kind', option, probability } for every option
}

interface ParsedOffer {
  offerKind: OfferKind;              // 'for_rent' | 'room_for_rent' | 'for_sale' | 'wanted_to_rent' | 'wanted_to_buy'
  offerKindConfidence: number | null;
  buildingKind: Extracted<BuildingKind> | null; // 'house' | 'apartment' | 'condo' | 'townhouse' | 'multiplex'
                                                //   | 'manufactured_home' | 'cabin' | 'land' | 'other'
  bedrooms: Extracted<number> | null;    // 0 for a studio
  bathrooms: Extracted<number> | null;
  sqft: Extracted<number> | null;
  prices: ParsedPrice[];
  address: Extracted<string> | null;     // a street address as written
  placeHint: Extracted<string> | null;   // a town or neighborhood the post names
  furnished: Extracted<boolean> | null;
  utilitiesIncluded: Extracted<boolean> | null;
}

interface Extracted<T> { value: T; span: [number, number] | null; confidence: number | null }

interface ParsedPrice {
  amount: number;
  role: 'rent' | 'sale' | 'deposit' | 'budget';
  period: 'month' | 'week' | 'night' | null;
  span: [number, number] | null;
}
```

- A field the post does not give is `null`, never a guess.
- `span` is a pair of character offsets into `text`, end exclusive. The
  import publishes the text at the span as an excerpt, not the post.
- `confidence` is the parser's probability that the value is right, from 0
  to 1. The rules parser gives a fixed confidence for each kind of match.
- `role` is `budget` on a wanted offer: what the poster will pay, not an
  asking price. `period` is `null` on a sale price or deposit.
- `offerKindConfidence` is the chosen option's probability.
  `classifications` holds the probability of every option.

## Parsers

| Parser | `name` | `version` | What it does |
| --- | --- | --- | --- |
| `rulesParser` (`src/rules.ts`) | `rules` | `2` | Regular expressions and keyword lists. Offline and instant, at most one offer per post. A post under `MIN_HOUSING_PROBABILITY` (0.3) gets no offer. |

The import records `<name>@<version>` on each post, in
`facebook_post_occurrences.parser`.

## Examples

These posts are made up. Each was run through `rulesParser`.
Probabilities are rounded.

**A rent advertisement.** Input text:

```
2 bed 1 bath apartment in Spenard. $1,450/month, $1,450 deposit. Heat and water included. No pets.

1234 Example St
```

Rules output:

```json
{
  "textKey": "a",
  "housingProbability": 0.9,
  "offers": [{
    "offerKind": "for_rent",
    "offerKindConfidence": 0.91,
    "buildingKind": { "value": "apartment", "span": [13, 22], "confidence": 0.7 },
    "bedrooms": { "value": 2, "span": [0, 5], "confidence": 0.85 },
    "bathrooms": { "value": 1, "span": [6, 12], "confidence": 0.8 },
    "sqft": null,
    "prices": [
      { "amount": 1450, "role": "rent", "period": "month", "span": [35, 41] },
      { "amount": 1450, "role": "deposit", "period": null, "span": [49, 55] }
    ],
    "address": { "value": "1234 Example St", "span": [100, 115], "confidence": 0.6 },
    "placeHint": { "value": "Spenard", "span": [26, 33], "confidence": 0.7 },
    "furnished": null,
    "utilitiesIncluded": null
  }],
  "classifications": [
    { "question": "offer_kind", "option": "for_rent", "probability": 0.91 },
    { "question": "offer_kind", "option": "room_for_rent", "probability": 0.06 },
    { "question": "offer_kind", "option": "for_sale", "probability": 0.0 },
    { "question": "offer_kind", "option": "wanted_to_rent", "probability": 0.02 },
    { "question": "offer_kind", "option": "wanted_to_buy", "probability": 0.01 }
  ]
}
```

The rules do not set `utilitiesIncluded` from "Heat and water included":
they match only phrases that say "utilities" ("utilities included", "all
utilities").

**A request.** Input text:

```
Looking for a 1 bedroom in Midtown or Downtown, budget up to $1,200 a month. Clean, quiet, no pets.
```

| | Housing | Offer kind | Prices | Other fields |
| --- | --- | --- | --- | --- |
| Rules | 0.45 | `wanted_to_rent`, 0.77 | 1200, `budget`, `month` | 1 bedroom, place `Midtown` |

**A Marketplace sale.** `postText` keeps the title, because the body
doesn't start with it, and adds the location line:

```
3 Beds 2 Baths House

Eagle River 3 bed 2 bath house, 1,850 sq ft, fenced yard. $425,000.

Eagle River, AK
```

| | Housing | Offer kind | Prices | Other fields |
| --- | --- | --- | --- | --- |
| Rules | 0.97 | `for_sale`, 0.75 | 425000, `sale` | house, 3 bedrooms, 2 bathrooms, 1,850 sq ft, place `Eagle River` |

**Not housing.** `Selling my snowblower, barely used, $300 OBO.` gets a
housing probability of 0.05 and `offers: []`.

## Cache

`parseWithCache(parser, posts, dir, { batchSize = 25, limit })`
(`src/cache.ts`) keeps results in `<dir>/<name>@<version>.jsonl`, one
`ParsedPost` per line, keyed by `textKey`.

- It parses only the texts the file lacks, at most `limit` of them.
- It appends after every batch, so an interrupted run loses at most one
  batch.
- It returns `{ parsed: Map<textKey, ParsedPost>, fromCache, parsedNow, path }`.
- A new `version` starts a new file.

## Tests

`pnpm --filter @anchorage-housing/facebook-parser test` runs offline:

- `test/rules.test.ts`: the rules parser and `postText` on synthetic posts.
- `test/cache.test.ts`: `parseWithCache`.
