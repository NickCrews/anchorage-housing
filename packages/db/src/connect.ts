/**
 * Opening the database: reject an incompatible file, apply the migrations in
 * `../drizzle`, check the tables against `schema.ts`, and create the views
 * if they differ from `allViews.ts`.
 */

import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { migrate } from '@duckdbfan/drizzle-duckdb';
import { getTableName, is } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { PgTable } from 'drizzle-orm/pg-core';

import { Database } from './database.ts';
import { refreshEntityKeysSql } from './entityViews.ts';
import * as schema from './schema.ts';
import { viewsSql } from './allViews.ts';

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../drizzle', import.meta.url));

/** Raised for a database whose schema this code cannot read. */
export class LegacySchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LegacySchemaError';
  }
}

const NO_MIGRATION =
  "There is no migration: see CONTRIBUTING.md, 'When the published database has an incompatible schema'.";

/**
 * Open (or create) the database at `path`: apply the migrations it has not
 * recorded, reject tables that differ from the schema, create the views
 * unless the file already has these ones, and add the entity key caches'
 * missing entries.
 */
export async function connect(path: string): Promise<Database> {
  const db = await Database.open(path);
  try {
    await rejectUnknownTables(db);
    await migrate(db.orm, { migrationsFolder: MIGRATIONS_FOLDER });
    await rejectMismatchedTables(db);
    await createViews(db);
    await db.run(refreshEntityKeysSql());
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}

/**
 * Whether `connect` would apply a migration to the database at `path` or
 * recreate its views. Changes nothing. Compares timestamps, as `migrate`
 * does: it applies every migration newer than the newest one recorded.
 */
export async function needsMigration(path: string): Promise<boolean> {
  const db = await Database.open(path);
  try {
    const recorded = await db.count(
      "SELECT count(*) FROM duckdb_tables() WHERE schema_name = 'drizzle' AND table_name = '__drizzle_migrations'",
    );
    if (recorded === 0) return true;
    const applied = await db.count('SELECT coalesce(max(created_at), 0) FROM drizzle.__drizzle_migrations');
    const newest = Math.max(
      ...readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER }).map((migration) => migration.folderMillis),
    );
    return applied < newest || !(await hasViewsFrom(db, viewsSql()));
  } finally {
    db.close();
  }
}

/**
 * The view holding the hash of the SQL that created the views. Creating
 * every view binds each one, which takes seconds, so a file whose views
 * came from the same SQL keeps them.
 */
const VIEWS_HASH_VIEW = 'views_sql_hash';

function hashOf(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

/** Whether the file's views came from exactly `sql`. */
async function hasViewsFrom(db: Database, sql: string): Promise<boolean> {
  const current = await db.count(
    'SELECT count(*) FROM duckdb_views() ' +
      "WHERE database_name = current_database() AND schema_name = 'main' AND view_name = ?",
    [VIEWS_HASH_VIEW],
  );
  return current > 0 && (await db.value(`SELECT hash FROM ${VIEWS_HASH_VIEW}`)) === hashOf(sql);
}

async function createViews(db: Database): Promise<void> {
  const sql = viewsSql();
  if (await hasViewsFrom(db, sql)) return;
  await db.transaction(async () => {
    await db.run(sql);
    await db.run(`CREATE OR REPLACE VIEW ${VIEWS_HASH_VIEW} AS SELECT '${hashOf(sql)}' AS hash`);
  });
}

const TABLE_NAMES: ReadonlySet<string> = new Set(
  Object.values(schema).flatMap((table) => (is(table, PgTable) ? [getTableName(table)] : [])),
);

/**
 * Old names of tables a migration renames, accepted before `migrate` runs.
 * After it, `rejectMismatchedTables` finds any that a migration did not
 * rename, since its new name is then missing.
 */
const RENAMED_TABLES: ReadonlySet<string> = new Set([
  // 0007_scrape_runs
  'muni_license_runs',
  'property_parcel_imports',
]);

/**
 * Every table must be one `schema.ts` declares. A table from an older schema
 * (tables named without their source prefix, or `listings` as a table rather
 * than a view) means the file predates the migrations, and migrating it would
 * add empty tables beside the old data.
 */
async function rejectUnknownTables(db: Database): Promise<void> {
  const unknown = (
    await db.rows<{ table_name: string }>(
      'SELECT table_name FROM duckdb_tables() ' +
        "WHERE database_name = current_database() AND schema_name = 'main' ORDER BY table_name",
    )
  )
    .map((row) => row.table_name)
    .filter((name) => !TABLE_NAMES.has(name) && !RENAMED_TABLES.has(name));
  if (unknown.length > 0) {
    throw new LegacySchemaError(
      `this database has tables the schema does not declare: ` +
        `${unknown.map((name) => `\`${name}\``).join(', ')}. ${NO_MIGRATION}`,
    );
  }
}

interface Column {
  column_name: string;
  data_type: string;
  is_nullable: boolean;
}

const COLUMNS_SQL =
  'SELECT column_name, data_type, is_nullable FROM duckdb_columns() ' +
  "WHERE database_name = current_database() AND schema_name = 'main' AND table_name = ? " +
  'ORDER BY column_index';

let expectedDatabase: Promise<Database> | undefined;

/** An in-memory database built from the migrations alone: what every table should be. */
function expected(): Promise<Database> {
  expectedDatabase ??= (async () => {
    const db = await Database.open(':memory:');
    await migrate(db.orm, { migrationsFolder: MIGRATIONS_FOLDER });
    return db;
  })();
  return expectedDatabase;
}

/**
 * Every table must match what the migrations create, column for column: the
 * baseline migration skips tables that already exist, and `appendRows`
 * writes by position into the columns it finds.
 */
async function rejectMismatchedTables(db: Database): Promise<void> {
  const reference = await expected();
  for (const table of Object.values(schema)) {
    if (!is(table, PgTable)) continue;
    const name = getTableName(table);
    const want = await reference.rows<Column>(COLUMNS_SQL, [name]);
    const have = await db.rows<Column>(COLUMNS_SQL, [name]);
    const describe = (column: Column | undefined) =>
      column === undefined
        ? 'nothing'
        : `${column.column_name} ${column.data_type}${column.is_nullable ? '' : ' NOT NULL'}`;
    for (let index = 0; index < Math.max(want.length, have.length); index++) {
      const [w, h] = [describe(want[index]), describe(have[index])];
      if (w !== h) {
        throw new LegacySchemaError(
          `\`${name}\` column ${index + 1} is \`${h}\`, not \`${w}\`. ${NO_MIGRATION}`,
        );
      }
    }
  }
}
