# `@anchorage-housing/facebook-import`

The Facebook import, `pnpm scrape facebook`, turns the private export
bundles into the published `facebook_` tables. It uses the words defined in
[facebook-parser's TERMINOLOGY.md](../facebook-parser/TERMINOLOGY.md).

- **In:** every bundle in `data/private/facebook/exports/`, in the format
  `packages/facebook-export` defines.
- **Out:** the `facebook_` tables, replaced whole, new rows in
  `muni_address_geocodes`, and one row in `facebook_import_runs`. With
  `--save`, the same rows as files.

## Running it

```sh
pnpm scrape facebook
pnpm scrape facebook --no-geocode --db /tmp/scratch.duckdb
pnpm scrape facebook --save packages/facebook-import/tables   # also save the published tables, to commit
pnpm scrape facebook --load packages/facebook-import/tables   # load saved tables; needs no bundles
```

What each post offers comes from the committed readings
([facebook-parser](../facebook-parser/README.md)). A post whose text has no
reading is published with no offers. `pnpm readings` (`src/readings.ts`) deals with those:

```sh
pnpm readings unread   # write the texts without a reading to batch files
pnpm readings check    # check the answers written beside them
pnpm readings add      # check them, and add the good ones to the readings
```

| Option | Default | Effect |
| --- | --- | --- |
| `--archive DIR` | `data/private/facebook` | The private archive |
| `--no-geocode` | geocode | Skip the Muni geocoder, for example offline |
| `--save DIR` | off | After the import, write the published tables to `DIR` as Parquet files (`saveTables` in `src/files.ts`) |
| `--load DIR` | off | Load the files `--save` wrote, in place of an import. Takes only `--db`, `--verbose` and `--geocode`. |
| `--geocode` | off | With `--load`: ask the geocoder about the saved addresses without a match, and save the answers in `DIR` |
| `--db PATH`, `--date DATE` | as for every scrape | |

From TypeScript, `importFacebook({ dbPath, readingsPath?, archiveDir?, importDate?, skipGeocoding?, geocode?, saveDir? })`
in `src/import.ts` resolves to `true` when the tables were replaced.

## Steps

1. **Validate** every bundle with `facebook-export`'s `validateBundle`. If
   any bundle fails an error check, the import stops and writes nothing.
2. **Merge** the bundles, oldest `exported_at` first, so a later bundle's
   copy of a post occurrence, group or fetch window wins (`mergeBundles`
   in `src/rows.ts`). A recovery row is not published as a post: its text
   replaces the text of the occurrence it names, and that occurrence's
   `body_source` and `recovered_by` record it.
3. **Look up** the reading of each distinct text, built with `postText`.
4. **Build** the published rows (`buildRows` in `src/rows.ts`). Each
   post's text is replaced with hashes, its author is dropped, and each value
   carries a short excerpt.
5. **Check** the rows (`src/checks.ts`). The privacy checks are errors and
   stop the import; the others are warnings.
6. **Geocode** each address without a match on a `for_rent` or `for_sale` offer whose
   post or group places it inside the Muni (`src/geocode.ts`). The query
   is the address without a country or a ZIP+4's last digits, and no town is
   added, since the locator finds a street in any of the Muni's towns without
   one but finds nothing when told the wrong one. The answer goes into
   `muni_address_geocodes`, keyed by the address as published.
7. **Write**, in one transaction: drop and recreate the `facebook_` tables,
   then log the import in `facebook_import_runs`.

## Publishing

The bundles are private, so the import runs on a maintainer's machine. Its
result reaches the published database through
[`tables/`](tables/README.md): run the import with
`--save packages/facebook-import/tables` and commit the files, and the `Facebook load`
workflow runs `--load`. The load replaces the `facebook_` tables, adds the
geocodes the database lacks a match for, and copies the import's log row, in one
transaction. It stops, changing nothing, if a file's columns differ from its
table's, or if the posts are not the number the import wrote.

## Example: one post

A made-up row of `post_occurrences.csv`, shown as JSON, with times as `readBundle` gives them:

```json
{
  "post_occurrence_id": "test:2000000000000001",
  "surface": "group",
  "group_id": "1000000000000001",
  "facebook_id": "2000000000000001",
  "url": "https://www.facebook.com/groups/1000000000000001/posts/2000000000000001/",
  "posted_at": "2026-11-01 18:00:00",
  "fetched_at": "2026-12-01 12:00:00",
  "author_id": "3000000000000001",
  "author_name": "Pat Example",
  "body": "2 bed 1 bath apartment in Spenard, $1,650/mo plus $1,650 deposit. 1234 Example St. Call 907-555-0100",
  "photo_count": 0
}
```

It is published as rows like those below.

`facebook_post_occurrences`:

| post_occurrence_id | surface | group_id | url | posted_at | text_key | normalized_text_key | text_length | photo_count | housing_probability | parser |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| test:2000000000000001 | group | 1000000000000001 | https://www.facebook.com/groups/… | 2026-11-01 18:00:00 | 6ec1eced44fd6181 | ed60c1e97da77a37 | 100 | 0 | 1 | claude@1 |

`facebook_offers`, whose `_confidence` columns are all NULL:

| offer_index | offer_kind | building_kind | bedrooms | bathrooms | sqft | address | place_hint | furnished | utilities_included |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | for_rent | apartment | 2 | 1 | NULL | 1234 Example St | Spenard | NULL | NULL |

`facebook_offer_prices`:

| offer_index | price_index | amount | role | period |
| --- | --- | --- | --- | --- |
| 0 | 0 | 1650 | rent | month |
| 0 | 1 | 1650 | deposit | NULL |

`facebook_offer_excerpts`:

| field | excerpt |
| --- | --- |
| building_kind | `apartment` |
| address | `1234 Example St` |
| place_hint | `Spenard` |
| price_0 | `$1,650` |
| price_1 | `$1,650` |

An excerpt is the first place the text writes the value. A value the text
does not write as read has none, and bedrooms, bathrooms, furnished and
utilities never do.

What is not published from this post: the author's id and name, the
body, and the phone number.

## What is published

| From the export | Published as |
| --- | --- |
| Post and listing ids, URLs, group, search, posted and fetched times | as they are |
| Photo URLs | only their count, `photo_count` |
| Author's Facebook id and name | nothing |
| Title, body, price and location lines | `text_key` (the first 16 hex digits of the text's SHA-256), `normalized_text_key` (the same hash of the text lowercased with everything but letters removed, so a repost with a new price or date matches), `text_length`, and what the parser read |
| What the parser read | `facebook_offers`, `facebook_offer_prices` |
| The text behind each value | `facebook_offer_excerpts`: at most 40 characters, every run of 7 or more digits (spaces, dots, dashes and parentheses between them allowed) replaced by `#` |
| Street address | only on `for_rent` and `for_sale` offers, which are advertisements; never on a post by someone looking for a place |

An **excerpt** is the published evidence for one value, since the text
itself is not published. It is not a "quote", which in this repo is
Airbnb's price for a stay.

The author's id is not published even as a hash: ids are numbers, so anyone
could hash one and look for it. A post's text can't be guessed that way;
finding it by its hash takes the exact text, which is on Facebook at `url`.

## Checks

| Check | Severity | Fails when |
| --- | --- | --- |
| `facebook_excerpt_length` | error | an excerpt is over 40 characters |
| `facebook_no_contact_details` | error | an excerpt or place hint holds an email address, a run of 7 or more digits, or a link |
| `facebook_no_author_names` | error | an excerpt other than an address holds a word of four or more letters from its post's author's name. Addresses are exempt because streets are often named like people. |
| `facebook_addresses_only_on_advertisements` | error | an address or address excerpt is on an offer other than `for_rent` or `for_sale` |
| `facebook_post_occurrences_in_known_groups` | warn | a post's group is in no bundle's `groups.csv` |
| `facebook_recoveries_matched` | warn | a recovery row names an occurrence no bundle has |
| `facebook_texts_parsed` | warn | some posts with text have no reading |
| `facebook_housing_share` | warn | under half the parsed posts are about housing, which suggests a reading fault |
| `facebook_prices_plausible` | warn | a price is not positive, or a monthly rent is over $50,000 |

## The private archive

`data/private/facebook/` is git-ignored and never published. It holds:

- `exports/<bundle_id>/`: the bundles.
- `unread/`: the posts to read, in batches, and the answers to them.

## Tests

`pnpm --filter @anchorage-housing/facebook-import test` runs offline:

- `test/rows.test.ts`: the rows and checks on synthetic bundles from
  `facebook-export/test/fixtures.ts`.
- `test/import.test.ts`: a whole import into a scratch database, with a
  fake geocoder, saving and loading its tables, and reading unread posts.
