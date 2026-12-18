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
| `bundle_id` | VARCHAR, required | Names this bundle, unique across every bundle ever sent: 'fb-2026-12-07'. |
| `exported_at` | TIMESTAMP, required | When the bundle was written, as a JSON string: '2026-12-07T13:00:00Z'. |
| `scraper_name` | VARCHAR, required | The program that fetched the posts. |
| `scraper_version` | VARCHAR, required | Its version or git commit. |
| `notes` | VARCHAR | Anything a reader of this bundle should know, such as a pass that was cut short. |

### `post_occurrences.csv`

One row per post occurrence: a group post or a Marketplace listing, as one fetch window returned it. The same post shared to three groups is three rows, and a post that several keyword passes over a group returned is one row, attributed to one of their windows. A scraper may leave out posts it judges are not about housing; fetch_windows.occurrences_kept counts the rows it kept. A row that recovers the text of an earlier occurrence is a new row naming it in recovers_occurrence_id; the earlier row is left as it was.

| Column | Type | Meaning |
| --- | --- | --- |
| `post_occurrence_id` | VARCHAR, required | Unique across every bundle. The same occurrence sent again in a later bundle keeps its id, and the later bundle's row replaces it. |
| `recovers_occurrence_id` | VARCHAR | Set on a recovery row: the post_occurrence_id, in this bundle or an earlier one, of the occurrence whose missing text this row supplies. A recovery row has the same surface, group_id, marketplace_query, source_post_id and source_listing_id as that occurrence, no fetch_window_id, and fetched_at when the text was recovered. |
| `fetch_window_id` | VARCHAR | The fetch window this occurrence is attributed to; must be in fetch_windows. Set on every row but a recovery row, which has none. |
| `surface` | VARCHAR, required | Where the post was fetched. One of `group`, `marketplace`. |
| `group_id` | VARCHAR | The group's Facebook id, digits, as in facebook.com/groups/<id>. Set exactly when surface is 'group'; must be in groups. |
| `marketplace_query` | VARCHAR | The Marketplace search that returned the listing: a name the scraper chose, such as 'anchorage-rent-1000-2000'. Set exactly when surface is 'marketplace'. |
| `source_post_id` | VARCHAR | The group post's Facebook id, digits. Set when surface is 'group'. |
| `source_listing_id` | VARCHAR | The Marketplace listing's Facebook id, digits. Set when surface is 'marketplace'. |
| `url` | VARCHAR, required | The post's or listing's facebook.com URL, containing its id. |
| `media_type` | VARCHAR | What the post is: 'text' for words alone, 'share' for a share of another post or Page post, 'photo', 'video', or 'link' for a shared URL. NULL when the scraper could not tell, as for a deleted post. One of `text`, `share`, `photo`, `video`, `link`. |
| `posted_at` | TIMESTAMP | When the post was published. NULL when Facebook showed only a month or a relative time the scraper could not resolve; posted_at_text keeps what it showed. |
| `posted_at_text` | VARCHAR | The post time as Facebook showed it: '2026-06', '3d', 'December 2 at 4:15 PM'. |
| `fetched_at` | TIMESTAMP, required | When this occurrence was fetched. |
| `author_id` | VARCHAR | The poster's or seller's Facebook user id, digits. |
| `author_name` | VARCHAR | The poster's display name. Never published: the import uses it to check that no published excerpt contains it. |
| `title` | VARCHAR | The Marketplace listing title, or a group post's title if it has one. |
| `body` | VARCHAR | The full post or listing text, unedited. body_source says where it came from. |
| `body_source` | VARCHAR | Where body came from: 'api' for what the fetch returned, 'browser' for text read from the rendered page, 'ocr' for text read from an image. Set exactly when body is set. One of `api`, `browser`, `ocr`. |
| `price_text` | VARCHAR | A price shown apart from the body, as shown: '$2,200/mo'. |
| `beds_text` | VARCHAR | Bedrooms and bathrooms shown apart from the body, as shown: '3 beds 2 baths'. |
| `lease_text` | VARCHAR | Lease terms shown apart from the body, as shown: 'Month-to-month'. |
| `location_text` | VARCHAR | A location shown apart from the body, as shown: 'Girdwood, AK'. |
| `other_details` | VARCHAR | Any other listing details shown apart from the body, as shown: 'Pets: cats OK; Laundry: in unit'. |
| `mls_number` | VARCHAR | A multiple listing service number the listing gives. |
| `listing_price` | DOUBLE | Marketplace's structured price, dollars. |
| `listing_bedrooms` | DOUBLE | Marketplace's structured bedroom count. |
| `listing_bathrooms` | DOUBLE | Marketplace's structured bathroom count. |
| `listing_sqft` | DOUBLE | Marketplace's structured square feet. |
| `listing_address` | VARCHAR | Marketplace's structured street address, as shown. |
| `photo_urls` | VARCHAR[] | The post's photo URLs, in order. NULL when photos were not read; '[]' when it has none. |

### `groups.csv`

One row per Facebook group the scraper reads. A group it cannot read, such as a private group it is not a member of, is left out.

| Column | Type | Meaning |
| --- | --- | --- |
| `group_id` | VARCHAR, required | The group's Facebook id, digits. |
| `name` | VARCHAR, required | The group's name, as shown. |
| `url` | VARCHAR, required | https://www.facebook.com/groups/<group_id>, with or without a trailing slash. |
| `visibility` | VARCHAR | Whether anyone can see its posts, or only members. One of `public`, `private`. |
| `member_count` | INTEGER | Members, as shown when checked. |
| `place_hint` | VARCHAR | The place the group is about, in the scraper's words: 'girdwood', 'juneau'. |
| `checked_at` | TIMESTAMP | When name, visibility and member_count were read. |

### `fetch_windows.csv`

One row per pass over one group or Marketplace query and one window of post times: what was fetched, so a quiet group can be told from one that was never read. A pass that searched a group for a keyword is its own window, with keyword set.

| Column | Type | Meaning |
| --- | --- | --- |
| `fetch_window_id` | VARCHAR, required | Unique across every bundle. A window sent again in a later bundle keeps its id, and the later bundle's row replaces it. |
| `group_id` | VARCHAR | The group fetched; must be in groups. Exactly one of group_id and marketplace_query is set. |
| `marketplace_query` | VARCHAR | The Marketplace query fetched. |
| `keyword` | VARCHAR | The search term a group pass looked for: the pass returned only the group's posts matching it. NULL for a pass that read the group's posts unfiltered, and for a Marketplace pass. |
| `window_start` | TIMESTAMP, required | The earliest post time the pass asked for. |
| `window_end` | TIMESTAMP, required | The latest post time the pass asked for: the fetch time, for a pass that asked for everything since window_start. |
| `pages_fetched` | INTEGER | Pages of results read. |
| `posts_returned` | INTEGER | Posts Facebook returned to the pass, kept or not, including posts another pass of the same group also returned. |
| `occurrences_kept` | INTEGER | Rows in post_occurrences attributed to this window. A post several passes returned is attributed to one of them. |
| `stop_reason` | VARCHAR, required | Why the pass stopped: 'complete' means every post in the window was read, or, with keyword set, every post matching it. One of `complete`, `page_cap`, `result_cap`, `rate_limited`, `error`, `unknown`. |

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
  `source_post_id` or `source_listing_id`;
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
│ FAIL (error) │ facebook_urls     │        1 │ url is on facebook.com and contains the post's or listing's id   │ ['test:2000000000000002: https://example.com/x'] │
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
| `sql/values.sql` | `spec_version`, `unique_occurrences`, `surface_values`, `surface_ids`, `id_digits`, `known_groups`, `known_windows`, `recovery_rows`, `media_and_body_source`, `facebook_urls`, `plausible_dates`, `non_negative`, `unique_groups`, `groups_values`, `unique_windows`, `windows_valid` | `content_present`, `posted_at_resolved`, `repeated_in_fetch`, `covered_by_window`, `occurrences_kept_match`, `every_group_fetched`, `windows_complete` |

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
  "detail": "1 failing: url is on facebook.com and contains the post's or listing's id; e.g. test:2000000000000002: https://example.com/x"
}
```

`readBundle` reads a validated bundle into
`{ dir, manifest, postOccurrences: BundlePostOccurrence[], groups: BundleGroup[], fetchWindows: BundleFetchWindow[] }`.
Each record has the column names above, with timestamps as
`'YYYY-MM-DD HH:MM:SS'` strings in UTC.

## Tests

`pnpm --filter @anchorage-housing/facebook-export test` runs offline. It writes synthetic
bundles (`test/fixtures.ts`) and checks that each kind of fault is caught.
