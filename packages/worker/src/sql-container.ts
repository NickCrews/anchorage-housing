/**
 * Durable Object that owns the DuckDB container (packages/sql-server). One
 * instance, "duckdb", serves every query. The container has no internet
 * access: this object streams the database into it from R2, and again
 * whenever the R2 object's ETag changes.
 */

import { DurableObject } from 'cloudflare:workers';

import type { Env } from './env.ts';

const PORT = 8080;
const DB_KEY = 'anchorage_housing.duckdb';

/** The container sleeps after this long without a request; a cold start
 * takes a few seconds plus the database load. */
const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000;

/** How long a checked database version is trusted before R2 is asked again. */
const VERSION_CHECK_INTERVAL_MS = 60 * 1000;

export type QueryResult = {
  columns: { name: string; type: string }[];
  rows: Record<string, unknown>[];
  truncated: boolean;
};

export class SqlContainer extends DurableObject<Env> {
  private ready?: Promise<void>;
  private checkedAt = 0;

  async query(sql: string, maxRows: number): Promise<QueryResult> {
    await this.ensureReady();
    const response = await this.port().fetch('http://container/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, maxRows }),
    });
    const body = (await response.json()) as QueryResult | { error: string };
    if ('error' in body) throw new Error(body.error);
    return body;
  }

  private port(): Fetcher {
    return this.ctx.container!.getTcpPort(PORT);
  }

  /** Starts the container and loads the newest database, at most once per
   * VERSION_CHECK_INTERVAL_MS; concurrent callers share one attempt. */
  private ensureReady(): Promise<void> {
    if (this.ready) return this.ready;
    const fresh = Date.now() - this.checkedAt < VERSION_CHECK_INTERVAL_MS;
    if (fresh && this.ctx.container!.running) return Promise.resolve();
    this.ready = this.start()
      .then(() => {
        this.checkedAt = Date.now();
      })
      .finally(() => {
        this.ready = undefined;
      });
    return this.ready;
  }

  private async start(): Promise<void> {
    const container = this.ctx.container!;
    if (!container.running) {
      container.start({ image: container.images.base, instance: 'basic', enableInternet: false });
    }
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    await this.waitForHealth();

    const head = await this.env.DB_BUCKET.head(DB_KEY);
    if (!head) throw new Error(`${DB_KEY} is missing from R2`);
    const loaded = (await (await this.port().fetch('http://container/database')).json()) as {
      version: string | null;
    };
    if (loaded.version === head.etag) return;

    const object = await this.env.DB_BUCKET.get(DB_KEY);
    if (!object) throw new Error(`${DB_KEY} is missing from R2`);
    const response = await this.port().fetch('http://container/database', {
      method: 'PUT',
      headers: { 'X-Database-Version': object.etag, 'Content-Length': String(object.size) },
      body: object.body,
    });
    if (!response.ok) throw new Error(`Loading the database failed: ${await response.text()}`);
  }

  private async waitForHealth(): Promise<void> {
    for (let i = 0; i < 150; i++) {
      try {
        const response = await this.port().fetch('http://container/health', {
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {
        // The server is not listening yet.
      }
      await scheduler.wait(200);
    }
    throw new Error('The DuckDB container did not start');
  }
}
