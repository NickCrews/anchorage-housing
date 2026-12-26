/** The site's database in Node: a published file seeded by a test, attached and set up by the same `queries/` as the page's. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DuckDBInstance, type DuckDBConnection, type JS } from '@duckdb/node-api';
import { afterAll, expect } from 'vitest';

import { DEFAULT_ASSUMPTIONS, type Assumptions } from '@anchorage-housing/booking-model/assumptions';
import type { Database } from '@anchorage-housing/db/database';
import { connectTest } from '@anchorage-housing/db/testDatabase';

import { ATTACHED_SCHEMA, type Query, type SiteDatabase } from '../src/queries/database';
import { buildEstimates, exposeDatabase } from '../src/queries/expose';

/** A date as the site reads one. */
export const day = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Values as the site reads them: integers as numbers and dates as epoch milliseconds. */
function plain(value: JS): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof Date) return value.getTime();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v as JS)]));
  return value;
}

type Value = string | number | boolean | null | Value[];
const literal = (value: Value): string =>
  value === null ? 'NULL' : Array.isArray(value) ? `[${value.map(literal).join(', ')}]` : typeof value === 'string' ? `'${value.replaceAll("'", "''")}'` : String(value);

export class Site implements SiteDatabase {
  private readonly connection: DuckDBConnection;
  constructor(connection: DuckDBConnection) {
    this.connection = connection;
  }

  async run(sql: string): Promise<void> {
    await this.connection.run(sql);
  }
  async rows<T>(sql: string): Promise<T[]> {
    return (await this.connection.runAndReadAll(sql)).getRowObjectsJS().map((row) => plain(row as unknown as JS) as T);
  }
  async createTable(_table: string, statement: string): Promise<void> {
    await this.run(statement);
  }
  async materialize(view: string): Promise<void> {
    await this.run(`CREATE TABLE ${view}_table AS SELECT * FROM ${view}`);
    await this.run(`DROP VIEW ${view}`);
    await this.run(`ALTER TABLE ${view}_table RENAME TO ${view}`);
  }

  /** The rows of one of the site's queries. */
  read<Row>(query: Query<Row>): Promise<Row[]> {
    return this.rows<Row>(query);
  }
  /** The only row of one of the site's queries. */
  async one<Row>(query: Query<Row>): Promise<Row> {
    const rows = await this.read(query);
    expect(rows).toHaveLength(1);
    return rows[0]!;
  }

  /** Adds rows to a table the site built; columns left out are NULL. */
  async add(table: string, rows: Record<string, Value | undefined>[]): Promise<void> {
    if (rows.length === 0) return;
    const select = rows.map((row) => `SELECT ${Object.entries(row).map(([k, v]) => `${literal(v ?? null)} AS "${k}"`).join(', ')}`);
    await this.run(`INSERT INTO ${table} BY NAME ${select.join(' UNION ALL BY NAME ')}`);
  }

  close(): void {
    this.connection.closeSync();
  }
}

/** The site over a new published file that `seed` fills, open until the test file ends. */
export async function openSite(seed: (db: Database, dir: string) => Promise<void> = async () => {}, assumptions: Assumptions = DEFAULT_ASSUMPTIONS): Promise<Site> {
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-site-'));
  const path = join(dir, 'published.duckdb');
  const db = await connectTest(path);
  try {
    await seed(db, dir);
  } finally {
    db.close();
  }
  const instance = await DuckDBInstance.create(':memory:');
  const site = new Site(await instance.connect());
  opened.push(async () => {
    site.close();
    instance.closeSync();
    await rm(dir, { recursive: true, force: true });
  });
  await site.run(`ATTACH '${path}' AS ${ATTACHED_SCHEMA} (READ_ONLY)`);
  await exposeDatabase(site);
  await buildEstimates(site, assumptions);
  return site;
}

const opened: (() => Promise<void>)[] = [];
afterAll(async () => {
  for (const close of opened.splice(0)) await close();
});
