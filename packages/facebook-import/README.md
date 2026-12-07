# `@anchorage-housing/facebook-import`

The Facebook import, `pnpm scrape facebook`: turns the private export
bundles into the published `facebook_` tables.
Its words are those of [facebook-parser's TERMINOLOGY.md](../facebook-parser/TERMINOLOGY.md).

1. Validate every bundle in `data/private/facebook/exports/` with
   `facebook-export`'s validator. One failing bundle stops the import.
2. Merge them, oldest export first, so a later bundle's copy of a post
   occurrence or group wins. Fetch windows are kept from every bundle.
3. Parse each distinct post text with the chosen parser
   (`src/parsers.ts`), reusing cached results.
4. Build the published rows (`src/rows.ts`), keeping no personal
   information (below).
5. Check them (`src/checks.ts`). The privacy checks are errors.
6. Geocode the addresses of offers to rent or sell inside the Muni
   (`src/geocode.ts`) into `muni_address_geocodes`.
7. Replace the `facebook_` tables and log the import in
   `facebook_import_runs`, in one transaction.

Each import rebuilds the tables from every bundle in the archive.

```sh
pnpm scrape facebook                          # rules parser
pnpm scrape facebook --parser local           # with Clef-Flash; see facebook-parser's README
pnpm scrape facebook --parser local --clairic --parse-limit 200
pnpm scrape facebook --no-geocode --db /tmp/scratch.duckdb
```

## What is published

| From the export | Published as |
| --- | --- |
| Post and listing ids, URLs, group, search, posted and fetched times, number of photos | as they are |
| Author's Facebook id | `author_key`: HMAC-SHA256 under a private key, 16 hex digits |
| Author's name | nothing |
| Title, body, price and location lines | `text_key` and `normalized_text_key` (HMACs that link identical text and reposts), `text_length`, and what the parser read |
| What the parser read | `facebook_offers`, `facebook_offer_prices`, `facebook_post_classifications` |
| The text behind each value | `facebook_offer_excerpts`: at most 40 characters, every run of 7 or more digits replaced by `#` |
| Street address | only on `for_rent` and `for_sale` offers, which are advertisements; never on a post by someone looking for a place |
| Photo URLs | nothing |

An **excerpt** is the published evidence for one value, since the text
itself is not published. It is not a "quote", which in this repo is
Airbnb's price for a stay.

The HMAC key is `data/private/facebook/hash-key`, made by the first import,
or `FACEBOOK_HASH_KEY`. Keep it: with a new key, the same author or text
gets a different key, and authors and reposts stop matching across
releases. Without the key, a published key cannot be turned back into an
id or a text.

The privacy checks, each an error that stops the write:

- `facebook_excerpt_length`: no excerpt over 40 characters.
- `facebook_no_contact_details`: no excerpt or place hint holding an email
  address, a run of 7 or more digits, or a link.
- `facebook_no_author_names`: no excerpt other than an address holding a
  word of four or more letters from its post's author's name. Addresses
  are exempt because streets are often named like people.
- `facebook_addresses_only_on_advertisements`: no address on any other
  offer kind.

## The private archive

`data/private/facebook/` (git-ignored, never published):

- `exports/<bundle_id>/`: the bundles.
- `parse-cache/<parser>@<version>.jsonl`: parse results by text key.
- `hash-key`: the HMAC key.

## Tests

`pnpm --filter @anchorage-housing/facebook-import test`: the rows and
checks on synthetic bundles from `facebook-export/test/fixtures.ts`, and a
whole import into a scratch database with a fake geocoder.
