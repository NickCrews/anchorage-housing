import type { SqlContainer } from './sql-container.ts';

export interface Env {
  ASSETS: Fetcher;
  DB_BUCKET: R2Bucket;
  SQL_CONTAINER: DurableObjectNamespace<SqlContainer>;
  MCP_RATE_LIMIT: RateLimit;
}
