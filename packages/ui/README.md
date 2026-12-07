# Anchorage Housing viewer

A scrolling story about short-term rentals in the Muni, built on
`anchorage_housing.duckdb`. Queries run in the browser with
[DuckDB-WASM](https://duckdb.org/docs/api/wasm/overview), through
[SQLRooms](https://sqlrooms.org)' DuckDB connector, and cross-filter with
[Mosaic](https://idl.uw.edu/mosaic/); there is no server.

The page is written for the general public. A banner says it is a work in
progress, not to be quoted, with a contact address. The header holds the
Methodology menu, links to each section and a link to this repository.

The page asks one question per section. The left column holds the
question, a sticky chart with its controls, and the narrative steps
scrolling beneath it. The right column holds a sticky map above a table of
the section's listings. The step in the reading band below the chart sets
the chart's view; a control the reader changes overrides it until the next
step, and "back to the story" restores it.

The chart, map and table cross-filter through one Mosaic selection per
section. Dragging across a histogram, clicking a bar in a click-to-filter
chart, or clicking a category or brushing a range in a table column's
header narrows all three; "N filters · clear" resets them. Clicking a dot
on the map or a row in the table opens that listing's details over the map.

The Methodology menu, top left, explains in plain language where the
numbers come from, what they assume and what they can't tell, and holds
the page-wide choice of model: low, middle or high estimate, which decides
how closed nights are counted (`src/story/model.ts`). Every chart, map and
table follows it; the narrative quotes the middle estimate and gives the
low-to-high range where it matters. Closed, the menu shows the current
model under its name.

| Section | Question |
| --- | --- |
| Earnings | How much does a short-term rental earn? |
| Hosts | Who runs them, and how much do they make? |
| Prices | What does a night cost? |
| Occupancy | How often are they booked? |
| How many | How many are there, and are they registered? |
| Rent long-term? | Would owners earn more renting long-term? |
| Visitors | How many visitors do they house? |
| Neighborhoods | What do they take from neighborhoods? |
| Room tax | What do they pay the Muni in room tax? |
| Who earns | Who earns the money? |

The long-term rents and running costs in "Rent long-term?" are editable.
"Visitors" lists the hotel and room-tax data it still needs.

## Estimates

Revenue and occupancy are not in the database, which records only what
Airbnb publishes: one open/closed bit per night and a price for an open
stay. [`src/model/estimates.ts`](src/model/estimates.ts) builds the `est_*`
tables after the database loads:

- `est_nights`: each listing-night's state on the last run before it,
  classified as open, blocked (in a run of more than 14 closed nights),
  booked and observed (seen open earlier), or booked and inferred
- `est_quotes`, `est_listing_rate`: median quoted nightly price per listing
  per check-in month, and overall
- `est_listing_months`: per listing per month, nights by state, the nightly
  rate, and occupancy and revenue with low and high bounds
- `est_listings`: each listing's latest version with its host,
  registration, area, parcel and parcel owner
- `est_listing_frehm`, in [`src/model/freh.ts`](src/model/freh.ts): per listing per model, whether it is FREHM (the
  FREH test over the past nights on record, thresholds scaled to them), the
  nights it was open, booked and needed, and the reason in words. Every
  chapter's table has a `FREHM?` column and the map tooltip and listing
  details give the reason. It counts listings, not dwellings

The Methodology menu explains them to readers.

## Layout

- `src/story/Story.tsx`: the page: banner, header, introduction and section order
- `src/story/Chapter.tsx`: `Chapter`, which tracks the active step,
  `ChapterGrid`, the two-column layout, and `useStepState`, the per-step
  view presets
- `src/story/chapters/`: one file per chapter
- `src/story/Methodology.tsx`: the Methodology menu
- `src/story/xf/`: the cross-filtering. `XfProvider` builds a section's
  table (`table.ts`: one row per listing for the chosen month and model,
  with plain-word column names that become the table headers; named per
  section, model and month because Mosaic caches results by query text)
  and owns its selection; `XfHistogram` is a brushable vgplot
  histogram; `XfSide` stacks `XfMap` over `XfTable` with `ListingDetail`;
  `clause.ts` lets a plain chart filter on click. Charts that query other
  tables restrict them with `selectedListingsSql`.
- `src/story/near.ts`: a chapter mounts its chart, map and table only near
  the viewport, since each map holds two WebGL contexts and browsers cap a
  page at about sixteen
- `src/story/context.tsx`: the month the story quotes, the latest complete
  one

## Published site

[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) builds the
viewer with the `latest-data` database and deploys it to a Cloudflare Worker at
<https://anchoragehousing.info> on every push to `main` and after each source
workflow (Airbnb scrape, license scrape, parcel scrape) publishes.

The Worker ([`worker/index.ts`](worker/index.ts), configured in
[`wrangler.jsonc`](wrangler.jsonc)) serves `dist/` as static assets, except:

- `/anchorage_housing.duckdb` comes from the `anchorage-housing` R2 bucket.
  Workers static assets cap a file at 25 MiB and the database is ~66 MB, so
  [`public/.assetsignore`](public/.assetsignore) keeps it out of the assets
  upload and the workflow uploads it to R2 before deploying. Responses carry
  an ETag and a five-minute `Cache-Control`.
- `www.anchoragehousing.info` redirects to `anchoragehousing.info`.

`wrangler deploy` attaches both hostnames as custom domains and creates their
DNS records in the `anchoragehousing.info` zone.

The workflow needs two repository secrets:

- `CLOUDFLARE_ACCOUNT_ID`: the account that owns the zone.
- `CLOUDFLARE_API_TOKEN`: an account API token with Workers Scripts: Edit,
  Workers R2 Storage: Edit, and, on the `anchoragehousing.info` zone,
  Workers Routes: Edit and DNS: Edit.

To deploy by hand, after `wrangler login` and a build:

```sh
cd packages/ui
pnpm exec wrangler r2 object put anchorage-housing/anchorage_housing.duckdb \
  --remote --file ../../data/anchorage_housing.duckdb --content-type application/octet-stream
pnpm deploy
```

`pnpm exec wrangler dev` runs the Worker locally against a simulated R2
bucket; load the database into it with the same `r2 object put` and `--local`.

## Running locally

The viewer reads the repo's `data/anchorage_housing.duckdb`. From the repo root:

```sh
# Only without a local database: download the latest published one.
mkdir -p data
gh release download latest-data --repo NickCrews/anchorage-housing -O data/anchorage_housing.duckdb

pnpm --filter @anchorage-housing/ui dev
```

Open the printed `localhost` URL. After a scrape, reload the page to see the
new data. The "Rent long-term?", "Neighborhoods" and "Who earns" sections need `property_parcels`' owner columns; a
database whose last parcel scrape predates them needs `pnpm scrape parcels` first.

## Data loading

The `serveDatabase` plugin in [`vite.config.ts`](vite.config.ts) serves
`data/anchorage_housing.duckdb` at `/anchorage_housing.duckdb` in dev and copies it
into `dist/` on build; a build without it fails. On startup,
[`src/dataInitSlice.ts`](src/dataInitSlice.ts) fetches that file, attaches it
read-only, creates a view in the main schema for each name in `LAKE_TABLES`,
and builds the estimate tables.
