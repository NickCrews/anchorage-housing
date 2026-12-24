# @anchorage-housing/problems

A site listing every active Airbnb listing in Anchorage with a registration
problem, served from Cloudflare Workers static assets at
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
| Registered, but id not shown | the listing was matched to an active registration it does not show (`listing_registration_matches`), and is not lodging on Airbnb |
| No id shown | the listing shows no registration id, does not claim an exemption, and is not lodging on Airbnb |
| Doubtful exemption claim | the listing claims an exemption and is not lodging on Airbnb |
| Id not on file | no registration has the id |
| Registration lapsed | the registration is not active |
| Should show a different id | more than 500 m from the registration's geocoded coordinate, and a registration within 200 m of the listing has a matching business name, host name or title |
| Id reused for another rental | more than 500 m from it, and another listing with the id is within 500 m of it |
| Addresses don't match | more than 500 m from it, and neither of the above |

Hotels, hostels and similar lodging don't register, so a listing with no id is
a problem only when Airbnb's type for it is known and is not lodging. Lodging
is a building type of `HOTEL`, `BOUTIQUE_HOTEL`, `HOSTEL` or
`SERVICED_APARTMENT`, or a listing type of `hotel_room`. A listing claims an
exemption when its Registration Details reads "Exempt"
(`listings.claims_exempt`). A database without `claims_exempt` or
`building_type` gets the column as NULL from [`src/db.ts`](src/db.ts): without
the first, exemption claims count as "No id shown", and without the second, no
listing without an id is a problem.

The page does not mention a problem that no listing has.

## How it works

- `vite build` writes static files, which Cloudflare serves as Workers static
  assets; the site has no Worker code of its own. The page fetches the
  published database from `anchoragehousing.info`, which allows any origin, so
  a scrape needs no redeploy.
- [`src/db.ts`](src/db.ts) starts DuckDB-WASM (loaded from jsDelivr, since its
  `.wasm` files exceed the 25 MiB static asset limit), fetches the database and
  attaches it read-only.
- [`src/sql.ts`](src/sql.ts) holds the queries, which read the database's
  existing views. [`src/problems.ts`](src/problems.ts) sorts the rows into
  problems and writes each case's explanation, with name matching ported from
  the report's `build.mjs`.
- [`src/RegistrationProblems.tsx`](src/RegistrationProblems.tsx) is the page.

## Running locally

`vite dev` serves the repo's `data/anchorage_housing.duckdb`. From the repo root:

```sh
# Only without a local database: download the latest published one.
mkdir -p data
curl -fL -o data/anchorage_housing.duckdb https://anchoragehousing.info/anchorage_housing.duckdb

pnpm --filter @anchorage-housing/problems dev
```

`pnpm --filter @anchorage-housing/problems run preview` builds the page and
serves it with `wrangler dev`, reading the published database.

## Deploying

```sh
pnpm --filter @anchorage-housing/problems run deploy
```

This builds the page and runs `wrangler deploy` with the account `wrangler
login` signed in to. Only code changes need a deploy.
