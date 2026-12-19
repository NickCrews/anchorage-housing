# `@anchorage-housing/facebook-parser`

Turns the text of a Facebook housing post into **offers**: what is offered
or wanted, in what building, how big, at what **asking price**, where. Both
words are defined in [TERMINOLOGY.md](TERMINOLOGY.md). The Facebook import
(`packages/facebook-import`) calls a parser once per distinct text.

Everything but `cache.ts` and `mlxClairic.ts` runs in the browser too.

## Interface

A parser takes a batch of post texts and returns one `ParsedPost` per text,
in the same order (`src/types.ts`):

```ts
interface Parser {
  readonly name: string;    // 'rules', 'rules+clef-flash', 'rules+clef-flash+clairic-flash-q4'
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
- `offerKindConfidence` is the chosen option's probability from the rules,
  or, with Clef, the confidence Clef gives for its choice.
  `classifications` holds the probability of every option.

## Parsers

| Parser | `name` | `version` | What it does |
| --- | --- | --- | --- |
| `rulesParser` (`src/rules.ts`) | `rules` | `2` | Regular expressions and keyword lists. Offline and instant, at most one offer per post. A post under `MIN_HOUSING_PROBABILITY` (0.3) gets no offer. |
| `systemOneParser({ clef })` (`src/systemOne.ts`) | `rules+clef-flash` | `1.2.0.6` | The rules, then Clef-Flash replaces the housing probability and offer kind, and relabels prices for the new kind. |
| `systemOneParser({ clef, clairic })` | `rules+clef-flash+clairic-flash-q4` | `1.2.0.6` | Also Clairic-Flash, which replaces each field it answers with confidence at least `minConfidence` (default 0.6). |

A System One `version` is `<SYSTEM_ONE_VERSION>.<RULES_VERSION>.<minConfidence>`.
A post a model fails on keeps the rules answer, and the parser's
`failures` counts it.

The clients:

- **Clef:** `clefHttpClient(baseUrl)` for any `/v1/systemone` endpoint, or
  `workersAiClient(...)` for Cloudflare Workers AI. The Workers AI client is
  untested against the live API.
- **Clairic:** `clairicMlxClient(path)` (`src/mlxClairic.ts`).

The import records `<name>@<version>` on each post, in
`facebook_post_occurrences.parser`.

## Examples

These posts are made up. Each was run through `rulesParser`, then
`systemOneParser({ clef: clefHttpClient('http://127.0.0.1:8931') })`.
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

Clef agrees: housing 0.92, `for_rent` at 0.87. Neither parser sets
`utilitiesIncluded` from "Heat and water included", because the rules
match only phrases that say "utilities" ("utilities included", "all
utilities"), and Clef does not read fields.

**A request.** Input text:

```
Looking for a 1 bedroom in Midtown or Downtown, budget up to $1,200 a month. Clean, quiet, no pets.
```

| | Housing | Offer kind | Prices | Other fields |
| --- | --- | --- | --- | --- |
| Rules | 0.45 | `wanted_to_rent`, 0.77 | 1200, `budget`, `month` | 1 bedroom, place `Midtown` |
| Rules + Clef | 0.77 | `wanted_to_rent`, 0.95 | same | same |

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
| Rules + Clef | 0.90 | `for_sale`, 0.89 | same | same |

**Not housing.** `Selling my snowblower, barely used, $300 OBO.` gets a
housing probability of 0.05 from the rules and 0.01 from Clef. Both
return `offers: []`.

## Cache

`parseWithCache(parser, posts, dir, { batchSize = 25, limit })`
(`src/cache.ts`) keeps results in `<dir>/<name>@<version>.jsonl`, one
`ParsedPost` per line, keyed by `textKey`.

- It parses only the texts the file lacks, at most `limit` of them.
- It appends after every batch, so an interrupted run loses at most one
  batch.
- It returns `{ parsed: Map<textKey, ParsedPost>, fromCache, parsedNow, path }`.
- A new `version` starts a new file.

## Running the models locally

Clef-Flash runs through llama.cpp's `llama-server`, which serves
`/v1/systemone`. It takes 1.5 to 3 s a post on an M1 Max:

```sh
llama-server -hf ggml-org/Clef-Flash-GGUF --port 8931 -c 16384 -b 8192 -ub 8192
```

The batch sizes matter: at the default 512, any post longer than about 500
tokens fails.

Clairic-Flash runs through mlx-node, at 10 to 15 s a post. Cloudflare's
own runtime needs an NVIDIA GPU, so this uses a 4-bit GGUF made for
mlx-node, plus the tokenizer files from Cloudflare's release:

```sh
mkdir -p ~/.mlx-node/models/clairic-flash-gguf && cd ~/.mlx-node/models/clairic-flash-gguf
hf download Brooooooklyn/Clairic-Flash-GGUF Clairic-Flash-UD-Q4_K_XL.gguf mmproj-BF16.gguf clair_head.safetensors clair_head_config.json preprocessor_config.json --local-dir .
hf download Cloudflare/clairic-flash tokenizer.json tokenizer_config.json chat_template.jinja --local-dir .
```

Do not add Cloudflare's `config.json`: with it, mlx-node looks for
safetensors weights instead of the GGUF.

Then run `pnpm scrape facebook --parser local` for Clef only, or
`--parser local --clairic` for both.

With `@mlx-node/lm` 0.0.30 and the 4-bit weights, a Clairic request for
several fields often fails with "rejected by grammar", where the same
fields asked one at a time succeed. `clairicMlxClient` therefore splits a
failing request in halves, down to single fields. Asking for the offers as
a list of objects returned no items, so Clairic's fields are flat: one
offer per post.

## Tests

`pnpm --filter @anchorage-housing/facebook-parser test` runs offline:

- `test/rules.test.ts`: the rules parser and `postText` on synthetic posts.
- `test/systemOne.test.ts`: the System One merge, with fake Clef and
  Clairic clients that answer in the models' shapes, and the
  `/v1/systemone` request.
- `test/cache.test.ts`: `parseWithCache`.
