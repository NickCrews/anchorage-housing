/**
 * The SQL MCP server at https://mcp.anchoragehousing.info/mcp: streamable
 * HTTP, stateless (a new server per request), no authentication. Every
 * query goes to the DuckDB container through the SqlContainer object.
 *
 * `visualize` is an MCP App: hosts that support MCP Apps render its result
 * in the view built from ../view (a chart, map or table); other hosts get
 * the same rows as text.
 */

import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';

import methodology from '../../../docs/methodology.md';
import exampleQueries from '../../../docs/policy_questions.sql';
import tables from '../../../docs/tables.md';
import terminology from '../../../docs/TERMINOLOGY.md';
import viewHtml from '../dist/view/index.html';
import type { Visualization } from '../view/visualization.ts';
import type { Env } from './env.ts';
import type { QueryResult } from './sql-container.ts';

const VIEW_URI = 'ui://anchorage-housing/visualize.html';

/** Map tiles load from OpenStreetMap; the view's own code is inlined. */
const VIEW_CSP = { resourceDomains: ['https://tile.openstreetmap.org'] };

/** Rows sent to the model as text alongside the view. */
const MODEL_PREVIEW_ROWS = 20;

const DEFAULT_MAX_ROWS = 200;
const MAX_ROWS = 5000;

const DOCS = {
  tables: tables,
  terminology: terminology,
  methodology: methodology,
  example_queries: exampleQueries,
} as const;

const INSTRUCTIONS = `\
Anchorage, Alaska housing data: every Airbnb listing in the Municipality of \
Anchorage scraped daily (calendars, prices, hosts), the Muni's short-term \
rental registrations and business licenses, and every Muni parcel with its \
owner of record. Updated daily.

The database is DuckDB; queries use DuckDB SQL and are read-only. Start with \
get_documentation("tables") for what each table and view holds, and \
get_documentation("example_queries") for worked queries. Use visualize to \
show the user a chart, map or table of a query's result. Prefer the views \
(listings_active, registrations_active, hosts, ...) over the raw \
*_observations tables. List columns with \
"SELECT table_name, column_name, data_type FROM information_schema.columns".`;

function createServer(env: Env): McpServer {
  const server = new McpServer(
    { name: 'anchorage-housing', version: '1.0.0' },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    'query',
    {
      title: 'Run a SQL query',
      description:
        'Run one read-only DuckDB SQL query against the Anchorage housing database and return the rows as JSON. ' +
        `Returns at most max_rows rows (default ${DEFAULT_MAX_ROWS}, up to ${MAX_ROWS}); aggregate in SQL rather than ` +
        'pulling raw rows. Queries are stopped after 30 seconds. 64-bit integers and decimals come back as strings.',
      inputSchema: {
        sql: z.string().describe('A single DuckDB SQL statement, e.g. SELECT ... FROM listings_active'),
        max_rows: z.number().int().min(1).max(MAX_ROWS).optional().describe('Row cap for the result'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ sql, max_rows }) => {
      try {
        const stub = env.SQL_CONTAINER.getByName('duckdb');
        const result = await stub.query(sql, max_rows ?? DEFAULT_MAX_ROWS);
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  registerAppTool(
    server,
    'visualize',
    {
      title: 'Chart, map or table a SQL query',
      description:
        'Run one read-only DuckDB SQL query and show the user its result as an interactive chart, map or table. ' +
        'chart_type: "bar" or "line" (x is a category or date column, y one or more numeric columns, series an ' +
        'optional column that splits y into one series per value), "scatter" (x and y numeric), "map" (one point ' +
        'per row at lat/lng, default location_lat/location_lng, with label shown on click), or "table". ' +
        `Aggregate in SQL: a chart should have tens to hundreds of rows, a map at most a few thousand points (max ${MAX_ROWS}). ` +
        'You also get the first rows as text to describe the result.',
      inputSchema: {
        sql: z.string().describe('A single DuckDB SQL statement'),
        title: z.string().describe('A short title shown above the chart, in plain words'),
        chart_type: z.enum(['bar', 'line', 'scatter', 'map', 'table']),
        x: z.string().optional().describe('bar/line/scatter: the x column (default: the first column)'),
        y: z.array(z.string()).optional().describe('bar/line/scatter: the y columns (default: every other column)'),
        series: z.string().optional().describe('bar/line/scatter: a column whose values become separate series'),
        lat: z.string().optional().describe('map: the latitude column (default location_lat)'),
        lng: z.string().optional().describe('map: the longitude column (default location_lng)'),
        label: z.string().optional().describe('map: the column shown when a point is clicked'),
        max_rows: z.number().int().min(1).max(MAX_ROWS).optional().describe(`Row cap (default ${MAX_ROWS})`),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async ({ sql, title, chart_type, x, y, series, lat, lng, label, max_rows }) => {
      try {
        const stub = env.SQL_CONTAINER.getByName('duckdb');
        // RPC typing can't express Record<string, unknown> rows.
        const result = (await stub.query(sql, max_rows ?? MAX_ROWS)) as QueryResult;
        const visualization: Visualization = {
          title,
          sql,
          chart: { type: chart_type, x, y, series, lat, lng, label },
          ...result,
        };
        const preview = {
          columns: result.columns,
          rows: result.rows.slice(0, MODEL_PREVIEW_ROWS),
          row_count: result.rows.length,
          truncated: result.truncated,
        };
        return {
          content: [
            {
              type: 'text',
              text:
                `Showed the user a ${chart_type} of ${result.rows.length} rows. ` +
                `First ${preview.rows.length} rows: ${JSON.stringify(preview)}`,
            },
          ],
          structuredContent: visualization,
        };
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  registerAppResource(server, 'visualize view', VIEW_URI, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
    contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: viewHtml, _meta: { ui: { csp: VIEW_CSP } } }],
  }));

  server.registerTool(
    'get_documentation',
    {
      title: 'Read the documentation',
      description:
        'Return one of the project\'s documents: "tables" (what every table and view holds, and the join keys), ' +
        '"terminology" (what terms like listing, host and registration mean here), "methodology" (how the sources ' +
        'are scraped and fit together) or "example_queries" (DuckDB SQL answering common policy questions).',
      inputSchema: { topic: z.enum(['tables', 'terminology', 'methodology', 'example_queries']) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ topic }) => ({ content: [{ type: 'text', text: DOCS[topic] }] }),
  );

  return server;
}

export async function handleMcp(request: Request, env: Env): Promise<Response> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const { success } = await env.MCP_RATE_LIMIT.limit({ key: ip });
  if (!success) return new Response('Too many requests; try again in a minute', { status: 429 });

  const server = createServer(env);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}
