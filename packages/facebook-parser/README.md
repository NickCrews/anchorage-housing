# `@anchorage-housing/facebook-parser`

Says what each Facebook housing post **offers**: what is offered or wanted,
in what building, how big, at what **asking price**, where. Both words are
defined in [TERMINOLOGY.md](TERMINOLOGY.md).

Agents read the posts, following [INSTRUCTIONS.md](INSTRUCTIONS.md). What
they found is committed in `readings.jsonl`, one **reading** per distinct
text, so a text is read once. The Facebook import
(`packages/facebook-import`) looks readings up; its `pnpm readings` command
hands out unread posts and takes in the answers. CONTRIBUTING.md has the
steps.

## A reading

```json
{"text_key":"0123456789abcdef","reader":"claude@1","offers":[{"kind":"for_rent","beds":2,"rent":1450,"period":"month"}]}
```

- `text_key` is the hash of the text that `facebook_post_occurrences`
  publishes. It covers everything a reader is shown: the title, body, price
  and location lines, as `postText()` joins them. Readers are not shown the
  date or group, which the import takes from each post, so one reading serves
  every repost. Anything else shown to readers must go into the text, and so
  into the hash. The text itself is private and never committed.
- `reader` names who read it and the version of the instructions they
  followed. The import publishes it as `parser`. Change it when the
  instructions change what a reading would say.
- `offers` holds the fields INSTRUCTIONS.md defines, and is empty when the
  post offers no housing. The address of someone looking for a place is
  dropped.

To have a text read again, delete its line.

## From a reading to a parsed post

`parsedPost(reading, text)` (`src/readings.ts`) finds each value in the text
and gives the import a `ParsedPost`.

### Input

```ts
interface PostText {
  textKey: string;         // a stable key for the text; the import passes text_key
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
  parser: string;                    // the reading's reader
  housingProbability: number;        // 1 when the reading has an offer, else 0
  offers: ParsedOffer[];             // empty when the post is not about housing
  classifications: Classification[]; // always empty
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
- `confidence` is `null`: a reading does not give one.
- `role` is `budget` on a wanted offer: what the poster will pay, not an
  asking price. `period` is `null` on a sale price or deposit, and `month` on
  a rent whose period the post does not state.
- `prices` holds at most a rent or sale price, and a deposit.
- A post that advertises several dwellings has an offer for each.

## Batches

`src/batch.ts` splits unread posts into batches, writes one as text, and
checks a batch's answers. An answer that is missing, repeated or malformed is
rejected. One that gives an amount or address the text lacks is only
suspect: the reader may have read styled digits or worked out a total.

## Tests

`pnpm --filter @anchorage-housing/facebook-parser test` runs offline.
