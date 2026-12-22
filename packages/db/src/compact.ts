/**
 * Rewriting a database file without its unused space.
 *
 * DuckDB reuses the space deleted rows leave but rarely returns it to the
 * file system, and `VACUUM` does not shrink a file. Scrapers replace whole
 * tables, so the file keeps free and half-empty blocks that every download
 * would otherwise carry.
 */

import { existsSync } from 'node:fs';
import { rename, rm, stat } from 'node:fs/promises';

import { Database } from './database.ts';

export interface Compaction {
  bytesBefore: number;
  bytesAfter: number;
}

/** What a copy must preserve: each table's row count, and every other object by name. */
async function contents(db: Database, catalog: string): Promise<string[]> {
  const objects = await db.rows<{ object: string }>(
    `SELECT 'view ' || schema_name || '.' || view_name AS object
       FROM duckdb_views() WHERE database_name = $1 AND NOT internal
     UNION ALL
     SELECT 'index ' || schema_name || '.' || index_name
       FROM duckdb_indexes() WHERE database_name = $1
     UNION ALL
     SELECT 'sequence ' || schema_name || '.' || sequence_name || ' at ' || coalesce(last_value, start_value)
       FROM duckdb_sequences() WHERE database_name = $1
     UNION ALL
     SELECT 'constraint ' || schema_name || '.' || table_name || ' ' || constraint_text
       FROM duckdb_constraints() WHERE database_name = $1`,
    [catalog],
  );
  const tables = await db.rows<{ schema_name: string; table_name: string }>(
    'SELECT schema_name, table_name FROM duckdb_tables() WHERE database_name = $1',
    [catalog],
  );
  const counts: string[] = [];
  for (const { schema_name, table_name } of tables) {
    const rows = await db.count(
      `SELECT count(*) FROM ${catalog}.${quoteIdentifier(schema_name)}.${quoteIdentifier(table_name)}`,
    );
    counts.push(`table ${schema_name}.${table_name} with ${rows} rows`);
  }
  return [...objects.map((row) => row.object), ...counts].sort();
}

/**
 * Replace the closed database at `path` with a compact copy of itself. The
 * original stays in place unless the copy holds the same tables, row counts,
 * views, indexes, sequences and constraints.
 */
export async function compact(path: string): Promise<Compaction> {
  if (!existsSync(path)) throw new Error(`no database at ${path}`);
  const copy = `${path}.compact`;
  await rm(copy, { force: true });
  try {
    const db = await Database.open(':memory:');
    try {
      await db.run(`ATTACH ${quoteLiteral(path)} AS original (READ_ONLY)`);
      await db.run(`ATTACH ${quoteLiteral(copy)} AS compacted`);
      await db.run('COPY FROM DATABASE original TO compacted');
      const [want, have] = [await contents(db, 'original'), await contents(db, 'compacted')];
      const missing = want.filter((object) => !have.includes(object));
      const extra = have.filter((object) => !want.includes(object));
      if (missing.length > 0 || extra.length > 0) {
        throw new Error(
          `the compact copy of ${path} differs: missing [${missing.join('; ')}], unexpected [${extra.join('; ')}]`,
        );
      }
      // Detaching checkpoints the copy, so all of it is in the one file.
      await db.run('DETACH compacted');
      await db.run('DETACH original');
    } finally {
      db.close();
    }
    const bytesBefore = (await stat(path)).size;
    const bytesAfter = (await stat(copy)).size;
    await rename(copy, path);
    // The copy includes the original's write-ahead log, which must not be
    // replayed onto it.
    await rm(`${path}.wal`, { force: true });
    return { bytesBefore, bytesAfter };
  } finally {
    await rm(copy, { force: true });
    await rm(`${copy}.wal`, { force: true });
  }
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}
