# `@anchorage-housing/facebook-export`

The format this repo accepts Facebook housing posts in, and the validator
that checks a delivery against it. The scraper that reads Facebook lives
outside this repo; `spec/v1.json` and `validate.sql` are what its author
implements against.

A **bundle** holds personal information (names, full post text), so it is
never committed or published. The Facebook import reads bundles from
`data/private/facebook/exports/<bundle_id>/`.

## The format

A bundle is a folder of four files: `manifest.json`, `post_occurrences.csv`,
`groups.csv` and `fetch_windows.csv`. `spec/v1.json` is the source of truth
for every column: its type, whether it may be empty, its allowed values and
its meaning. The tables below repeat it.

### CSV

Each table is a CSV file: a header row naming the table's columns, in any order, then one line per row. Fields are separated by commas. A field containing a comma, a double quote or a line break is wrapped in double quotes, with each double quote inside it doubled (RFC 4180). An empty field is NULL. The files are UTF-8.

| Type | Written as |
| --- | --- |
| VARCHAR | Any text. |
| INTEGER | A whole number, digits with an optional leading '-': '1200'. |
| DOUBLE | A number: '2400', '1.5'. |
| TIMESTAMP | A UTC time in ISO 8601 with a trailing Z, to the second or finer: '2026-12-01T18:00:00Z'. |
| VARCHAR[] | A JSON array of strings: '["https://scontent.xx.fbcdn.net/a.jpg"]', or '[]' for none. |

Facebook ids are written as text digits, never as numbers, so that no
spreadsheet or library rounds them.

### `manifest.json`

```json
{
  "spec_version": 1,
  "bundle_id": "fb-2026-12-07",
  "exported_at": "2026-12-07T13:00:00Z",
  "scraper_name": "alaska-housing-tracker",
  "scraper_version": "3f2a91c",
  "notes": "Marketplace pass stopped early by a rate limit."
}
```

| Column | Type | Meaning |
| --- | --- | --- |
| `spec_version` | INTEGER, required | 1 for this spec. |
| `bundle_id` | VARCHAR, required | A name for this bundle, never reused: 'fb-2026-12-07'. |
| `exported_at` | TIMESTAMP, required | When the bundle was written, as a JSON string: '2026-12-07T13:00:00Z'. |
| `scraper_name` | VARCHAR, required | The program that wrote the bundle. |
| `scraper_version` | VARCHAR, required | Its version or git commit. |
| `notes` | VARCHAR | Anything a reader should know, such as a pass that was cut short. |

### `post_occurrences.csv`

One row per post occurrence: a group post or a Marketplace listing, as one fetch window returned it. A post shared to three groups is three rows. A post several keyword passes over one group returned is one row, attributed to one of those windows. Posts the scraper judges are not about housing may be left out. A row that supplies text missing from an earlier occurrence is a recovery row: a new row that names the original in recovers_occurrence_id, which stays as it was.

| Column | Type | Meaning |
| --- | --- | --- |
| `post_occurrence_id` | VARCHAR, required | This row's id, never reused. Sending the same occurrence again in a later bundle keeps the id, and the later row replaces the earlier. |
| `recovers_occurrence_id` | VARCHAR | On a recovery row only: the post_occurrence_id of the occurrence whose text it supplies, in this bundle or an earlier one. |
| `fetch_window_id` | VARCHAR | The fetch window the occurrence is attributed to. Empty on a recovery row, required on every other. |
| `surface` | VARCHAR, required | Where the post was found. One of `group`, `marketplace`. |
| `group_id` | VARCHAR | For a group post: the group's Facebook id, the digits in facebook.com/groups/<id>. |
| `marketplace_query` | VARCHAR | For a Marketplace listing: the scraper's name for the search that found it, such as 'anchorage-rent'. |
| `facebook_id` | VARCHAR, required | The post's or listing's own Facebook id, digits. |
| `url` | VARCHAR, required | The post's or listing's facebook.com URL. |
| `media_type` | VARCHAR | What the post is: words only, a share of another post, a photo, a video, or a link. Empty when the scraper can't tell, as for a deleted post. One of `text`, `share`, `photo`, `video`, `link`. |
| `posted_at` | TIMESTAMP | When the post was published. Empty when Facebook shows no exact time. |
| `fetched_at` | TIMESTAMP, required | When this row was fetched, or, on a recovery row, when its text was recovered. |
| `author_id` | VARCHAR | The poster's Facebook user id, digits. |
| `author_name` | VARCHAR | The poster's display name. Never published; the import checks that no published excerpt contains it. |
| `title` | VARCHAR | The listing's title, or a group post's title if it has one. |
| `body` | VARCHAR | The post's text, unedited. |
| `body_source` | VARCHAR | How body was read: from the fetch's response, from the page in a browser, or by OCR of an image. Set exactly when body is. One of `api`, `browser`, `ocr`. |
| `price_text` | VARCHAR | The price Facebook shows in its own field, as shown, on a listing or a group sale post: '$2,200/mo'. Not a price copied out of the body. |
| `location_text` | VARCHAR | The location Facebook shows in its own field, as shown: 'Girdwood, AK'. Not a place copied out of the body. |
| `listing_address` | VARCHAR | For a Marketplace listing: the street address from the listing's own field. |
| `listing_bedrooms` | DOUBLE | For a Marketplace listing: bedrooms, from the listing's own field. |
| `listing_bathrooms` | DOUBLE | For a Marketplace listing: bathrooms, from the listing's own field. |
| `listing_sqft` | DOUBLE | For a Marketplace listing: square feet, from the listing's own field. |
| `photo_count` | INTEGER, required | How many photos the post has. |
| `photo_urls` | VARCHAR[] | The photos' URLs, in order, when the scraper can get them. When set, it has photo_count entries. |

### `groups.csv`

One row per group the scraper reads. Groups it can't read are left out.

| Column | Type | Meaning |
| --- | --- | --- |
| `group_id` | VARCHAR, required | The group's Facebook id, digits. |
| `name` | VARCHAR, required | The group's name. |
| `member_count` | INTEGER | How many members it has. |
| `place_hint` | VARCHAR | The place the group is about, in the scraper's words: 'girdwood', 'juneau'. |

### `fetch_windows.csv`

One row per pass: one read of one group or Marketplace search, for posts published in one range of time. It records what was looked at, so a quiet group can be told from one that was never read.

| Column | Type | Meaning |
| --- | --- | --- |
| `fetch_window_id` | VARCHAR, required | This pass's id, never reused. Sending the same pass again in a later bundle keeps the id, and the later row replaces the earlier. |
| `group_id` | VARCHAR | The group read. Exactly one of group_id and marketplace_query is set. |
| `marketplace_query` | VARCHAR | The Marketplace search read. |
| `keyword` | VARCHAR | For a pass that searched a group for a term: the term. The pass saw only posts matching it. |
| `window_start` | TIMESTAMP, required | The earliest publish time the pass asked for. |
| `window_end` | TIMESTAMP, required | The latest publish time the pass asked for; the fetch time if it asked for everything since window_start. |
| `posts_returned` | INTEGER | Posts Facebook returned to the pass, counting ones left out and ones another pass also returned. |
| `occurrences_kept` | INTEGER | Rows in post_occurrences attributed to this pass. |
| `stop_reason` | VARCHAR, required | Why the pass stopped. 'complete': it read every post in the window (with a keyword, every matching post). 'limit': it reached the scraper's own page or result limit. One of `complete`, `limit`, `rate_limited`, `error`, `unknown`. |

### Keyword passes

A large group can be read as one pass per keyword for each month, rather
than as one unfiltered pass. Each keyword pass is its own window, with
`keyword` set, and its `stop_reason` says whether it read every post
matching that keyword. Such a month is covered only as far as its keywords
reach: `complete` on a keyword window does not mean every post in the group
was read.

The same post often comes back from several keyword passes. It is still one
occurrence, attributed to one of the windows (say, the first pass that
returned it). Each window's `posts_returned` counts every post the pass
returned, and its `occurrences_kept` counts the rows attributed to it, so
`occurrences_kept` can be far below `posts_returned`.

### Recovered text

When a fetch returns an occurrence with no text (a share of a Page post, a
photo flyer) and the scraper later reads the text another way, it sends a
**recovery row**: a new row in `post_occurrences.csv`, in that bundle or a
later one. The recovery row:

- has its own `post_occurrence_id`;
- names the original in `recovers_occurrence_id`;
- has the original's `surface`, `group_id` or `marketplace_query`, and
  `facebook_id`;
- has no `fetch_window_id`;
- has `fetched_at` set to when the text was recovered;
- has `body_source` saying how the text was read.

The original row stays as the fetch returned it, so what Facebook returned
remains on record. The import parses the newest recovery's text in place of
the original's, and publishes the original occurrence once, with
`body_source` and the recovery row's id.

## Validating a bundle

With the DuckDB CLI, from this folder:

```sh
duckdb -c "SET VARIABLE bundle = '/path/to/bundle'; SET VARIABLE spec = 'spec/v1.json'" -c ".read validate.sql"
```

It prints one row per check, failures first, with columns `status`,
`check_name`, `failures`, `rule` and up to five `examples`. Here is the
output for a bundle with one post whose URL is not Facebook's and whose
`posted_at` comes after its `fetched_at`, shortened:

```
│ status       │ check_name        │ failures │ rule                                                             │ examples                                         │
│ FAIL (error) │ facebook_urls     │        1 │ url is on facebook.com and contains facebook_id                  │ ['test:2000000000000002: https://example.com/x'] │
│ FAIL (error) │ plausible_dates   │        1 │ posted_at is after Facebook launched (2004-02-04) and before ... │ ['test:2000000000000002']                        │
│ FAIL (warn)  │ covered_by_window │        1 │ each post's posted_at falls in its fetch window                  │ ['test:2000000000000002']                        │
│ PASS         │ columns_match     │        0 │ every CSV header names exactly the columns spec/v1.json lists... │ NULL                                             │
...
```

If any `error` check fails, the import rejects the bundle. A failing
`warn` check is only reported. `content_present` gives its examples as
counts by `media_type`, so shares, photo posts and posts whose type the
scraper could not tell come apart.

| Phase (file) | Error checks | Warn checks |
| --- | --- | --- |
| `sql/files.sql` | `files_present` | |
| `sql/columns.sql` | `columns_match`, `value_types`, `required_values`, `manifest_fields` | |
| `sql/values.sql` | `spec_version`, `unique_occurrences`, `surface_values`, `surface_fields`, `id_digits`, `known_groups`, `known_windows`, `recovery_rows`, `media_and_body_source`, `facebook_urls`, `plausible_dates`, `non_negative`, `photo_urls_counted`, `unique_groups`, `groups_values`, `unique_windows`, `windows_valid` | `content_present`, `repeated_in_fetch`, `covered_by_window`, `occurrences_kept_match`, `every_group_fetched`, `windows_complete` |

`sql/read.sql` defines how a CSV file is read, and `sql/tables.sql` gives
each table its spec types; `readBundle` uses both. A file that is not valid
CSV fails to read: the DuckDB CLI stops with DuckDB's error, and
`validateBundle` reports a failed `bundle_readable` check.

The validator prints each check's rule in the `rule` column, and the
check's SQL is in its phase's file.

### From TypeScript

```ts
validateBundle(dir: string): Promise<CheckResult[]>      // src/validate.ts
readBundle(db: Database, dir: string): Promise<Bundle>   // src/bundle.ts
```

`validateBundle` runs the same SQL, one phase at a time, and stops after
the first phase in which an error check fails. Each result is
`{ name: 'bundle_<check_name>', severity, passed, detail }`, for example:

```json
{
  "name": "bundle_facebook_urls",
  "severity": "error",
  "passed": false,
  "detail": "1 failing: url is on facebook.com and contains facebook_id; e.g. test:2000000000000002: https://example.com/x"
}
```

`readBundle` reads a validated bundle into
`{ dir, manifest, postOccurrences: BundlePostOccurrence[], groups: BundleGroup[], fetchWindows: BundleFetchWindow[] }`.
Each record has the column names above, with timestamps as
`'YYYY-MM-DD HH:MM:SS'` strings in UTC.

## Tests

`pnpm --filter @anchorage-housing/facebook-export test` runs offline. It writes synthetic
bundles (`test/fixtures.ts`) and checks that each kind of fault is caught.
