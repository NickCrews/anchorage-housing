# @anchorage-str-db/problems

A site listing every active Airbnb listing in Anchorage with a registration
problem, served by a Cloudflare Worker at
<https://anchorage-str-problems.nickcrews.workers.dev>. It is separate from
the story site in [`packages/ui`](../ui) and shares no code with it.

The layout follows the report in
[`docs/research/registration-location-mismatch`](../../docs/research/registration-location-mismatch/README.md):
a card per problem with an example and a suggested fix, a table of every case
that filters, searches, copies and downloads as CSV, and a case-by-case view
with a Leaflet map of the listing, its registered address, the other listings
showing its id and the registrations near it.

Each active listing gets the first problem that applies:

| Problem | Test |
| --- | --- |
| No id shown | the listing shows no registration id |
| Id not on file | no registration has the id |
| Registration lapsed | the registration is not active |
| Likely the wrong id | more than 500 m from the registration's geocoded coordinate, and a registration within 200 m of the listing has a matching business name, host name or title |
| One id, two places | more than 500 m from it, and another listing with the id is within 500 m of it |
| Not at the registered address | more than 500 m from it, and neither of the above |

A listing whose Registration Details reads "Exempt" (`listings.claims_exempt`)
is listed as "Claims exempt", apart from the problems. Its case says whether
Airbnb's building type supports the claim: hotels, boutique hotels and hostels
may be exempt lodging, and other types are dwellings. A database from before
`claims_exempt` existed gets the column as NULL from
[`src/db.ts`](src/db.ts), and those listings count as "No id shown".

## How it works

- [`worker/index.ts`](worker/index.ts) serves `/anchorage_str.duckdb` from the
  repo's `latest-data` release. The page always reads the newest published
  data, so a scrape needs no redeploy. Every other path is a static file from
  `vite build`.
- [`src/db.ts`](src/db.ts) starts DuckDB-WASM (loaded from jsDelivr, since its
  `.wasm` files exceed the 25 MiB static asset limit), fetches the database and
  attaches it read-only.
- [`src/sql.ts`](src/sql.ts) holds the queries, which read the database's
  existing views. [`src/problems.ts`](src/problems.ts) sorts the rows into
  problems and writes each case's explanation, with name matching ported from
  the report's `build.mjs`.
- [`src/RegistrationProblems.tsx`](src/RegistrationProblems.tsx) is the page.

## Running locally

`vite dev` serves the repo's `data/anchorage_str.duckdb`. From the repo root:

```sh
# Only without a local database: download the latest published one.
mkdir -p data
gh release download latest-data --repo NickCrews/anchorage-str-db -O data/anchorage_str.duckdb

pnpm --filter @anchorage-str-db/problems dev
```

`pnpm --filter @anchorage-str-db/problems run preview` builds the page and
runs the Worker in `wrangler dev`, reading the database from the release.

## Deploying

```sh
pnpm --filter @anchorage-str-db/problems run deploy
```

This builds the page and runs `wrangler deploy` with the account `wrangler
login` signed in to. Only code changes need a deploy.
