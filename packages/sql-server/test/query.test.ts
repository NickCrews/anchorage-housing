import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DuckDBInstance } from '@duckdb/node-api';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { openReadOnly, runQuery, type ReadOnlyDatabase } from '../src/query.ts';

let dir: string;
let db: ReadOnlyDatabase;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sql-server-'));
  const path = join(dir, 'test.duckdb');
  const writer = await DuckDBInstance.create(path);
  const conn = await writer.connect();
  await conn.run(`
    CREATE TABLE listings AS SELECT range AS listing_id, 'name ' || range AS name FROM range(10);
    CREATE VIEW first_listing AS SELECT * FROM listings WHERE listing_id = 0;
  `);
  conn.closeSync();
  writer.closeSync();
  writeFileSync(join(dir, 'secret.csv'), 'a\n1\n');
  db = await openReadOnly(path);
});

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('runQuery', () => {
  it('returns columns, JSON-safe rows and no truncation under the cap', async () => {
    const result = await runQuery(db, 'SELECT listing_id, name FROM listings ORDER BY 1 LIMIT 2', 100);
    expect(result.columns).toEqual([
      { name: 'listing_id', type: 'BIGINT' },
      { name: 'name', type: 'VARCHAR' },
    ]);
    expect(result.rows).toEqual([
      { listing_id: '0', name: 'name 0' },
      { listing_id: '1', name: 'name 1' },
    ]);
    expect(result.truncated).toBe(false);
  });

  it('caps rows at maxRows and marks the result truncated', async () => {
    const result = await runQuery(db, 'SELECT * FROM listings', 3);
    expect(result.rows).toHaveLength(3);
    expect(result.truncated).toBe(true);
  });

  it('reads views', async () => {
    const result = await runQuery(db, 'SELECT count(*) AS n FROM first_listing', 10);
    expect(result.rows).toEqual([{ n: '1' }]);
  });

  it.each([
    ['DELETE FROM listings'],
    ['CREATE TABLE t (x INT)'],
    ['DROP VIEW first_listing'],
  ])('rejects the write %s', async (sql) => {
    await expect(runQuery(db, sql, 10)).rejects.toThrow(/read-only/i);
  });

  it('rejects reading other files', async () => {
    await expect(runQuery(db, `SELECT * FROM read_csv('${join(dir, 'secret.csv')}')`, 10)).rejects.toThrow(
      /disabled|external/i,
    );
  });

  it('rejects re-enabling external access', async () => {
    await expect(runQuery(db, 'SET enable_external_access = true', 10)).rejects.toThrow(/lock|configuration/i);
  });

  it('stops a query that runs past the time limit', async () => {
    await expect(
      runQuery(db, 'SELECT count(*) FROM range(10000000000) a, range(1000) b', 10, 200),
    ).rejects.toThrow(/longer than/);
  });
});
