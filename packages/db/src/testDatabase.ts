/** Databases for tests. Applying every migration takes seconds, so a new one is a copy of one made once. */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readMigrationFiles } from 'drizzle-orm/migrator';

import { connect, MIGRATIONS_FOLDER } from './connect.ts';
import type { Database } from './database.ts';

let empty: Promise<string> | undefined;

/** The path of a migrated database with nothing in it, shared by every test process that has the same migrations. */
async function createEmpty(): Promise<string> {
  const migrations = JSON.stringify(readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER }));
  const path = join(tmpdir(), `anchorage-housing-empty-${createHash('sha256').update(migrations).digest('hex')}.duckdb`);
  if (existsSync(path)) return path;
  const dir = await mkdtemp(join(tmpdir(), 'anchorage-housing-empty-'));
  try {
    const made = join(dir, 'db.duckdb');
    (await connect(made)).close();
    // Atomic, so that a process running at the same time never copies half a file.
    await rename(made, path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return path;
}

/** Make a migrated, empty database at `path`, for a test of code that calls `connect` itself. */
export async function createTestDatabase(path: string): Promise<void> {
  await copyFile(await (empty ??= createEmpty()), path);
}

/** `connect`, without applying the migrations to a file that does not exist yet. */
export async function connectTest(path: string): Promise<Database> {
  if (!existsSync(path)) await createTestDatabase(path);
  return connect(path);
}
