# @anchorage-housing/problems

A site listing the active Airbnb listings in Anchorage whose registration does
not line up with the Muni's public records, served from Cloudflare Workers
static assets at <https://anchorage-str-problems.nickcrews.workers.dev>. It is
separate from the site in [`packages/ui`](../ui) and shares no code with
it.

A case is a lead to check, not a finding (see Registration problem in
[TERMINOLOGY.md](../../docs/TERMINOLOGY.md)). So a listing is a case only when
nothing in the data explains it, the text says what the records show and never
that a host broke a rule, and the page counts what it leaves out and why.

`LISTING_OUTCOMES` in [`src/sql.ts`](src/sql.ts) gives each active listing one
outcome: a kind of case, a reason it was left out, or nothing wrong. The kinds
and their tests are in `PROBLEMS` in [`src/problems.ts`](src/problems.ts), and
the reasons in `LEFT_OUT` in
[`src/RegistrationProblems.tsx`](src/RegistrationProblems.tsx).

A listing with a matched registration (`listing_registration_matches`) is a
case of its own kind, with the evidence recorded for the match.

Hotels, hostels and other lodging come from the `listing_lodgings` view. To
take a lodging's listings off the page, record it in `curated/dwellings/`; see
Dwellings in [CONTRIBUTING.md](../../CONTRIBUTING.md#dwellings).

## How it works

- `vite build` writes static files, which Cloudflare serves as Workers static
  assets; the site has no Worker code of its own. The page fetches the
  published database from `anchoragehousing.info`, which allows any origin, so
  a scrape needs no redeploy.
- [`src/db.ts`](src/db.ts) starts DuckDB-WASM (loaded from jsDelivr, since its
  `.wasm` files exceed the 25 MiB static asset limit), fetches the database,
  attaches it read-only and runs `SETUP_SQL`, the temporary tables the queries
  share.
- [`src/sql.ts`](src/sql.ts) holds the queries, which read the database's
  existing views. [`src/problems.ts`](src/problems.ts) sorts the rows into
  problems and writes each case's explanation, with name matching ported from
  the report's `build.mjs`.
- [`src/RegistrationProblems.tsx`](src/RegistrationProblems.tsx) is the page.
- [`test/`](test) runs the queries on small databases, one per way a listing
  can be a case or be left out, and checks how nearby registrations are matched.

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
When a change reads a new view or column, deploy after the published database
has it.
