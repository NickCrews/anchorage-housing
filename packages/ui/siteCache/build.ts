/**
 * Builds the site cache from the database: every table the pages read, one
 * Parquet file each. See "Site cache" in the README.
 *
 * `node siteCache/build.ts [database]` writes `data/site-cache/<key>/<version>/<table>.parquet`
 * and then `data/site-cache/<key>/latest.json`, unless that is newer than the database.
 */
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DuckDBInstance } from '@duckdb/node-api';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';

import { buildSite, publishedNames } from '../src/queries/build.ts';
import { ATTACHED_SCHEMA, type SiteDatabase } from '../src/queries/database.ts';
import { siteCacheKey } from './key.ts';

const DATA = fileURLToPath(new URL('../../../data/', import.meta.url));

/** What `latest.json` holds. */
export interface SiteCacheIndex {
  /** The folder the tables are in. */
  version: string;
  tables: string[];
}

export async function buildSiteCache(dbPath: string, dir: string): Promise<void> {
  const instance = await DuckDBInstance.create(':memory:');
  const connection = await instance.connect();
  const db: SiteDatabase = {
    run: async (sql) => void (await connection.run(sql)),
    rows: async <T>(sql: string) => (await connection.runAndReadAll(sql)).getRowObjectsJS() as T[],
  };
  try {
    await db.run(`ATTACH '${dbPath}' AS ${ATTACHED_SCHEMA} (READ_ONLY)`);
    await buildSite(db, DEFAULT_ASSUMPTIONS);

    const index: SiteCacheIndex = { version: String(Date.now()), tables: await publishedNames(db) };
    mkdirSync(join(dir, index.version), { recursive: true });
    for (const table of index.tables) {
      await db.run(`COPY (SELECT * FROM ${table}) TO '${join(dir, index.version, table)}.parquet' (FORMAT parquet, COMPRESSION zstd)`);
    }
    writeFileSync(join(dir, 'latest.json'), JSON.stringify(index));
  } finally {
    connection.closeSync();
    instance.closeSync();
  }
}

if (import.meta.main) {
  const database = resolve(process.argv[2] ?? join(DATA, 'anchorage_housing.duckdb'));
  if (!existsSync(database)) throw new Error(`${database} not found: run a scrape or download the published database into data/`);
  const dir = join(DATA, 'site-cache', siteCacheKey());
  const latest = join(dir, 'latest.json');
  if (existsSync(latest) && statSync(latest).mtimeMs > statSync(database).mtimeMs) {
    console.log('The site cache is up to date');
  } else {
    console.log('Building the site cache');
    rmSync(join(DATA, 'site-cache'), { recursive: true, force: true });
    await buildSiteCache(database, dir);
  }
}
