/**
 * The SQL MCP server at https://mcp.anchoragehousing.info/mcp: streamable
 * HTTP, stateless (a new server per request), no authentication. Every
 * query goes to the DuckDB container through the SqlContainer object.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';

import methodology from '../../../docs/methodology.md';
import exampleQueries from '../../../docs/policy_questions.sql';
import tables from '../../../docs/tables.md';
import terminology from '../../../docs/TERMINOLOGY.md';
import type { Env } from './env.ts';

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
get_documentation("example_queries") for worked queries. Prefer the views \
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
