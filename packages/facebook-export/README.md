# `@anchorage-housing/facebook-export`

The format this repo accepts Facebook housing posts in, and the validator
that checks a delivery against it. The scraper that reads Facebook lives
outside this repo; `spec/v1.json` and `validate.sql` are what its author
implements against.

A **bundle** holds personal information (names, full post text), so it is
never committed or published. The Facebook import reads bundles from
`data/private/facebook/exports/<bundle_id>/`.

## The format

A bundle is a folder of four files. `spec/v1.json` is the source of truth
for every column: its type, whether it may be NULL, its allowed values and
its meaning. The tables below summarize it.

### `manifest.json`

```json
{
  "spec_version": 1,
  "bundle_id": "fb-2026-12-07",
  "exported_at": "2026-12-07T13:00:00",
  "scraper_name": "alaska-housing-tracker",
  "scraper_version": "3f2a91c",
  "notes": "Marketplace pass stopped early by a rate limit."
}
```

`bundle_id` is unique across every bundle ever sent. All times in a bundle
are UTC.

### `posts.parquet`

One row per **post occurrence**: a group post or a Marketplace listing,
each time a fetch returned it. The same post shared to three groups is
three rows.

| Column | Type | Meaning |
| --- | --- | --- |
| `post_occurrence_id` | VARCHAR, required | Unique across every bundle. Resending an occurrence in a later bundle keeps its id, and the later row replaces the earlier one. |
| `surface` | VARCHAR, required | `group` or `marketplace` |
| `group_id` | VARCHAR | The group's id, digits. Set exactly when `surface` is `group`; must be in `groups.parquet`. |
| `marketplace_query` | VARCHAR | The scraper's name for the search that returned the listing, such as `anchorage-rent-1000-2000`. Set exactly when `surface` is `marketplace`. |
| `source_post_id` | VARCHAR | The group post's id, digits. Set for group posts. |
| `source_listing_id` | VARCHAR | The Marketplace listing's id, digits. Set for Marketplace listings. |
| `url` | VARCHAR, required | The facebook.com URL, containing the post's or listing's id |
| `posted_at` | TIMESTAMP | When the post was published. NULL when Facebook showed only a month or a relative time the scraper could not resolve. |
| `posted_at_text` | VARCHAR | The post time as Facebook showed it: `2026-06`, `3d`, `December 2 at 4:15 PM` |
| `fetched_at` | TIMESTAMP, required | When this occurrence was fetched |
| `author_id` | VARCHAR | The poster's Facebook user id |
| `author_name` | VARCHAR | The poster's display name |
| `title` | VARCHAR | A Marketplace title, or a group post's title if it has one |
| `body` | VARCHAR | The full text, unedited |
| `price_text` | VARCHAR | A price Facebook shows apart from the text, as shown: `$2,200/mo` |
| `location_text` | VARCHAR | A location Facebook shows apart from the text, as shown: `Girdwood, AK` |
| `listing_price`, `listing_bedrooms`, `listing_bathrooms`, `listing_sqft` | DOUBLE | Marketplace's structured fields |
| `listing_address` | VARCHAR | Marketplace's structured street address, as shown |
| `photo_urls` | VARCHAR[] | Photo URLs in order. NULL when photos were not read; `[]` when the post has none. |

### `groups.parquet`

One row per group the scraper reads.

| Column | Type | Meaning |
| --- | --- | --- |
| `group_id` | VARCHAR, required | Digits |
| `name` | VARCHAR, required | As shown |
| `url` | VARCHAR, required | `https://www.facebook.com/groups/<group_id>` |
| `visibility` | VARCHAR | `public` or `private` |
| `member_count` | INTEGER | As shown when checked |
| `place_hint` | VARCHAR | The place the group is about, in the scraper's words: `girdwood`, `juneau` |
| `checked_at` | TIMESTAMP | When `name`, `visibility` and `member_count` were read |

### `fetch_windows.parquet`

One row per pass over one group or search and one range of post times,
so that a quiet group can be told apart from one that was never read.

| Column | Type | Meaning |
| --- | --- | --- |
| `group_id` | VARCHAR | Exactly one of `group_id` and `marketplace_query` is set |
| `marketplace_query` | VARCHAR | |
| `window_start`, `window_end` | TIMESTAMP, required | The range of post times the pass asked for |
| `pages_fetched` | INTEGER | Pages of results read |
| `posts_returned` | INTEGER | Posts the pass returned |
| `stop_reason` | VARCHAR, required | `complete` (every post in the window was read), `page_cap`, `result_cap`, `rate_limited`, `error` or `unknown` |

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
│ FAIL (warn)  │ covered_by_window │        1 │ each post's posted_at falls in a fetch window for its group ...  │ ['test:2000000000000002']                        │
│ PASS         │ columns_and_types │        0 │ every table has exactly the columns spec/v1.json lists, with ... │ NULL                                             │
...
```

If any `error` check fails, the import rejects the bundle. A failing
`warn` check is only reported.

| Phase (file) | Error checks | Warn checks |
| --- | --- | --- |
| `checks/files.sql` | `files_present` | |
| `checks/columns.sql` | `columns_and_types`, `manifest_fields`, `spec_version` | |
| `checks/values.sql` | `posts_required`, `unique_occurrences`, `surface_values`, `surface_ids`, `id_digits`, `facebook_urls`, `plausible_dates`, `non_negative`, `known_groups`, `groups_required`, `groups_values`, `windows_valid` | `content_present`, `posted_at_resolved`, `repeated_in_fetch`, `covered_by_window`, `every_group_fetched`, `windows_complete` |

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
`{ dir, manifest, posts: BundlePost[], groups: BundleGroup[], fetchWindows: BundleFetchWindow[] }`.
Each record has the column names above, with timestamps as
`'YYYY-MM-DD HH:MM:SS'` strings in UTC.

## Converting the tracker workbook

The first exports came from a spreadsheet tracker, not a scraper.
`bundleFromWorkbook({ workbookPath, outDir, bundleId, exportedAt? })` in
`src/fromWorkbook.ts` turns a workbook into a bundle:

- It skips the summary rows: legacy migrations and group samples.
- When the sheet links only the group, it builds the post URL from the
  group and post ids.
- It makes one fetch window per group or search, with `stop_reason`
  `unknown`.

```sh
node -e "import('./src/fromWorkbook.ts').then(m => m.bundleFromWorkbook({workbookPath: 'tracker.xlsx', outDir: '../../data/private/facebook/exports/<bundle_id>', bundleId: '<bundle_id>'})).then(console.log)"
```

## Tests

`pnpm --filter @anchorage-housing/facebook-export test` writes synthetic
bundles (`test/fixtures.ts`) and checks that each kind of fault is caught.
