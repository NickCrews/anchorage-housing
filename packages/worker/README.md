# worker

The Cloudflare Worker behind every `anchoragehousing.info` hostname,
configured in [`wrangler.jsonc`](wrangler.jsonc):

| Request | Served by |
| --- | --- |
| `www.anchoragehousing.info/*` | a 301 to `anchoragehousing.info` |
| `anchoragehousing.info/anchorage_housing.duckdb` | the `anchorage-housing` R2 bucket |
| `anchoragehousing.info/*` | the story site's static assets, `packages/ui/dist` |
| `mcp.anchoragehousing.info/mcp` | the SQL MCP server, [`src/mcp.ts`](src/mcp.ts) |

Workers static assets cap a file at 25 MiB and the database is ~66 MB, so
`packages/ui/public/.assetsignore` keeps it out of the assets upload and
[`src/index.ts`](src/index.ts) serves it from R2, with an ETag, Range
support and a five-minute `Cache-Control`.

## MCP server

Users add it to their agent as described in the repo
[README](../../README.md#query-it-from-an-ai-agent). It speaks streamable
HTTP, statelessly (a new server per request), with no authentication, and
has three tools:

- `query`: one read-only DuckDB SQL statement, up to 5,000 rows back as
  JSON (default 200), stopped after 30 seconds.
- `visualize`: the same query, shown to the user as a chart, map or table.
  It is an MCP App: the tool's `_meta.ui.resourceUri` points at
  `ui://anchorage-housing/visualize.html`, which hosts that support MCP Apps
  render in a sandboxed iframe and hand the tool result. The model gets the
  first 20 rows as text either way.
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

### The visualize view

[`view/`](view) is a Vite app: [`main.ts`](view/main.ts) draws a Chart.js
chart, a Leaflet map on OpenStreetMap tiles, or a table from the tool's
`structuredContent` ([`visualization.ts`](view/visualization.ts) is its
shape), and takes the host's theme, colours and fonts. Hosts block external
scripts by default, so `vite-plugin-singlefile` inlines everything into
`dist/view/index.html`, and the resource's CSP allows only
`tile.openstreetmap.org` for map tiles. `wrangler.jsonc`'s `build` command
runs `pnpm build:view` before every `wrangler deploy` and `wrangler dev`, and
`src/mcp.ts` bundles the result as a text module.

Containers need the Workers Paid plan. At the included 25 GiB-hours a month,
the `basic` instance can be awake about 25 hours a month at no extra cost,
and each hour past that costs about $0.01.

## Deploying

[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) runs on
every push to `main` and after each source workflow publishes. It builds the
story site, uploads the `latest-data` database to R2, and runs `wrangler
deploy`. That deploy builds the container image from
`packages/sql-server/Dockerfile` with the runner's Docker and pushes it to
Cloudflare's registry. `wrangler deploy` also attaches the three hostnames as
custom domains and creates their DNS records.

The workflow needs two repository secrets:

- `CLOUDFLARE_ACCOUNT_ID`: the account that owns the `anchoragehousing.info`
  zone.
- `CLOUDFLARE_API_TOKEN`: an account API token with Workers Scripts: Edit,
  Workers R2 Storage: Edit, Containers: Edit and, on the
  `anchoragehousing.info` zone, Workers Routes: Edit and DNS: Edit.

To deploy by hand, after `wrangler login`, with Docker running and a
database in `data/`:

```sh
pnpm --filter @anchorage-housing/ui build
cd packages/worker
pnpm exec wrangler r2 object put anchorage-housing/anchorage_housing.duckdb \
  --remote --file ../../data/anchorage_housing.duckdb --content-type application/octet-stream
pnpm deploy
```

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
server is at `http://localhost:8787/mcp`.
