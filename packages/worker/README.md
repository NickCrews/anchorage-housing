# worker

The Cloudflare Worker behind every `anchoragehousing.info` hostname,
configured in [`wrangler.jsonc`](wrangler.jsonc):

| Request | Served by |
| --- | --- |
| `www.anchoragehousing.info/*` | a 301 to `anchoragehousing.info` |
| `anchoragehousing.info/anchorage_housing.duckdb` | the `anchorage-housing` R2 bucket, readable from any origin (CORS) |
| `anchoragehousing.info/site-cache/*` | the same bucket: the [site cache](../ui/README.md#site-cache), the tables the pages read |
| `anchoragehousing.info/*` | the site's static assets, `packages/ui/dist`; its `index.html` for a path that is no file, since the site routes in the browser |
| `mcp.anchoragehousing.info` | the SQL MCP server, [`src/mcp.ts`](src/mcp.ts) |

The R2 object is the production database: the source workflows read it, add
to it and replace it (see "CI" in [CONTRIBUTING.md](../../CONTRIBUTING.md#ci)).
[`src/index.ts`](src/index.ts) serves it with an ETag, Range support and a
five-minute `Cache-Control`. It is not a static asset because those are capped
at 25 MiB a file.

Each publish adds a version of the site cache under `site-cache/` and removes
none, since open pages may still read the last one. A lifecycle rule on the bucket
should delete objects under `site-cache/` after 30 days.

## MCP server

Users add it to their agent as described in the repo
[README](../../README.md#query-it-from-an-ai-agent). It speaks streamable
HTTP, statelessly (a new server per request), with no authentication, and
has two tools:

- `query`: one read-only DuckDB SQL statement, up to 5,000 rows back as
  JSON (default 200), stopped after 30 seconds.
- `get_documentation`: `docs/tables.md`, `docs/TERMINOLOGY.md`,
  `docs/methodology.md` or `docs/policy_questions.sql`, bundled as text
  modules at build time.

Queries run in native DuckDB, so they use the same SQL, tables and views as
the published file. The pieces:

1. `src/mcp.ts` rate-limits each client IP to 60 requests a minute and
   sends each query to the one `SqlContainer` Durable Object, named
   `duckdb`.
2. [`src/sql-container.ts`](src/sql-container.ts) starts the container
   (`basic`: 1/4 vCPU, 1 GiB) with no internet access, streams the
   database into it from R2, and streams it again when the R2 object's ETag
   changes, checked at most once a minute. The container sleeps after ten
   idle minutes; the next query waits a few seconds for it to start and
   load the database.
3. [`packages/sql-server`](../sql-server/src/server.ts) runs in the
   container. It opens the database with `access_mode = READ_ONLY`,
   `enable_external_access = false` (no reading other files or URLs, no
   extension installs) and `lock_configuration = true` (a query can't change
   either), and interrupts a query after 30 seconds.

Containers need the Workers Paid plan. At the included 25 GiB-hours a month,
the `basic` instance can be awake about 25 hours a month at no extra cost,
and each hour past that costs about $0.01.

## Deploying

[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) runs on
every push to `main`. It migrates the database in R2 if the commit has
migrations or views it lacks, builds the site, and runs `wrangler
deploy`. New data needs no deploy. `wrangler deploy` builds the container
image from `packages/sql-server/Dockerfile` with the runner's Docker and pushes
it to Cloudflare's registry. It also attaches the three hostnames as
custom domains and creates their DNS records.

The workflow needs these repository secrets:

- `CLOUDFLARE_ACCOUNT_ID`: the account that owns the `anchoragehousing.info`
  zone.
- `CLOUDFLARE_API_TOKEN`: an account API token with Workers Scripts: Edit,
  Workers R2 Storage: Edit, Containers: Edit and, on the
  `anchoragehousing.info` zone, Workers Routes: Edit and DNS: Edit.

These are the only Cloudflare credentials in CI. The source and backup
workflows use the same token to reach R2: `.github/actions/r2-credentials.sh`
derives R2's S3 credentials from it.

To deploy by hand, after `wrangler login` and with Docker running:

```sh
pnpm --filter @anchorage-housing/ui build
cd packages/worker
pnpm run deploy
```

This does not migrate the database. Never upload a local copy over the
production one: it would discard whatever was published since the download.

## Running locally

`wrangler dev` runs the Worker, the Durable Object and the container (with
Docker) against a simulated R2 bucket. Load the database into it first:

```sh
cd packages/worker
pnpm exec wrangler r2 object put anchorage-housing/anchorage_housing.duckdb \
  --local --file ../../data/anchorage_housing.duckdb --content-type application/octet-stream
pnpm exec wrangler dev --host mcp.anchoragehousing.info
```

`wrangler dev` rewrites the Host header, so `--host` picks which hostname's
routes `localhost` serves. With `--host mcp.anchoragehousing.info`, the MCP
server is at `http://localhost:8787`.
