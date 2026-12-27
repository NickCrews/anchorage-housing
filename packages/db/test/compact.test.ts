import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { dbMain } from '../src/cli.ts';
import { compact } from '../src/compact.ts';
import { connect, needsMigration } from '../src/connect.ts';
import { Database } from '../src/database.ts';
import { connectTest } from '../src/testDatabase.ts';

const temporary: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function tempPath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "anchorage-housing-compact's-"));
  temporary.push(dir);
  return join(dir, 'anchorage_housing.duckdb');
}

describe('compact', () => {
  it('shrinks a file that had rows deleted and keeps the rest', async () => {
    const path = await tempPath();
    const db = await Database.open(path);
    await db.run('CREATE TABLE t (i INTEGER PRIMARY KEY, s VARCHAR NOT NULL)');
    await db.run('INSERT INTO t SELECT range, md5(range::VARCHAR) FROM range(300000)');
    await db.run('CREATE VIEW evens AS SELECT * FROM t WHERE i % 2 = 0');
    await db.run('CHECKPOINT');
    await db.run('DELETE FROM t WHERE i >= 1000');
    db.close();

    const { bytesBefore, bytesAfter } = await compact(path);

    expect(bytesAfter).toBeLessThan(bytesBefore / 2);
    expect((await stat(path)).size).toBe(bytesAfter);
    expect(await readdir(dirname(path))).toEqual(['anchorage_housing.duckdb']);
    const after = await Database.open(path);
    try {
      expect(await after.count('SELECT count(*) FROM evens')).toBe(500);
      await expect(after.run("INSERT INTO t VALUES (1, 'x')")).rejects.toThrow(/duplicate key/i);
    } finally {
      after.close();
    }
  });

  it('leaves a database connect opens without migrating again', async () => {
    const path = await tempPath();
    (await connectTest(path)).close();

    await compact(path);

    expect(await needsMigration(path)).toBe(false);
    const db = await connect(path);
    try {
      // The next migration's row takes its id from the copied sequence.
      await db.run("INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('next', 1)");
      expect(await db.count('SELECT count(*) FROM listings_active_with_registration')).toBe(0);
    } finally {
      db.close();
    }
  });

  it('rejects a missing file without creating one', async () => {
    const path = await tempPath();
    await expect(compact(path)).rejects.toThrow(/no database/);
    expect(existsSync(path)).toBe(false);
  });
});

describe('dbMain', () => {
  it('migrates, then reports that no migration is needed', async () => {
    const path = await tempPath();
    (await Database.open(path)).close();
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

    expect(await dbMain(['needs-migration'], { db: path })).toBe(0);
    expect(await dbMain(['migrate'], { db: path })).toBe(0);
    expect(await dbMain(['needs-migration'], { db: path })).toBe(0);

    expect(out.mock.calls.map(([text]) => text)).toEqual(['true\n', 'false\n']);
  });

  it('fails on a missing database rather than creating one', async () => {
    const path = await tempPath();
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    expect(await dbMain(['migrate'], { db: path })).toBe(1);
    expect(existsSync(path)).toBe(false);
  });

  it.each([[[]], [['vacuum']], [['compact', 'extra']]])('rejects %j as a usage error', async (argv) => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(await dbMain(argv, { db: 'unused.duckdb' })).toBe(2);
  });
});
