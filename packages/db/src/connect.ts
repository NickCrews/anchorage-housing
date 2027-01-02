/**
 * Opening the database: reject an incompatible file, apply the migrations in
 * `../drizzle`, which create the tables and the views, and check the tables
 * against `schema.ts`.
 */

import { fileURLToPath } from 'node:url';

import { migrate } from '@duckdbfan/drizzle-duckdb';
import { getTableName, is } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { PgTable } from 'drizzle-orm/pg-core';

import { Database } from './database.ts';
import { refreshNameKeysSql } from './nameViews.ts';
import * as schema from './schema.ts';

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../drizzle', import.meta.url));

/** Raised for a database whose schema this code cannot read. */
export class LegacySchemaError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LegacySchemaError';
  }
}

const NO_MIGRATION =
  "There is no migration: see CONTRIBUTING.md, 'When the published database has an incompatible schema'.";

/**
 * Open (or create) the database at `path`: apply the migrations it has not
 * recorded, reject tables that differ from the schema, and add the evidence key
 * caches' missing entries.
 */
export async function connect(path: string): Promise<Database> {
  const db = await Database.open(path);
  try {
    await rejectUnknownTables(db);
    await applyMigrations(db);
    await rejectMismatchedTables(db);
    await db.run(refreshNameKeysSql());
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}

/**
 * Apply the migrations `db` has not recorded, all or none. A statement that
 * names a table or column the file lacks means its tables are not the ones
 * the migrations create.
 */
async function applyMigrations(db: Database): Promise<void> {
  try {
    await migrate(db.orm, { migrationsFolder: MIGRATIONS_FOLDER });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/^(Binder|Catalog) Error/.test(message)) throw err;
    throw new LegacySchemaError(`the migrations do not apply to this database: ${message}\n${NO_MIGRATION}`, {
      cause: err,
    });
  }
}

/**
 * Whether `connect` would apply a migration to the database at `path`.
 * Changes nothing. Compares timestamps, as `migrate` does: it applies every
 * migration newer than the newest one recorded.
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
    return applied < newest;
  } finally {
    db.close();
  }
}

const TABLE_NAMES: ReadonlySet<string> = new Set(
  Object.values(schema).flatMap((table) => (is(table, PgTable) ? [getTableName(table)] : [])),
);

/**
 * Tables a migration renames or drops, accepted before `migrate` runs. After
 * it, `rejectMismatchedTables` finds any that a migration did not rename,
 * since its new name is then missing.
 */
const FORMER_TABLES: ReadonlySet<string> = new Set([
  // 0007_scrape_runs
  'muni_license_runs',
  'property_parcel_imports',
  // 0030_drop_dwelling_assignments
  'curated_dwelling_corrections',
  'curated_dwelling_decisions',
  'curated_dwelling_load_runs',
  'curated_dwelling_merges',
  'curated_registration_matches',
  'dwelling_assign_runs',
  'dwelling_assignments',
  'dwelling_ids',
  // 0035_drop_entities
  'curated_entities',
  'curated_entity_decisions',
  'curated_entity_relations',
  'curated_load_runs',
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
    .filter((name) => !TABLE_NAMES.has(name) && !FORMER_TABLES.has(name));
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

/** A new in-memory database with every migration applied. */
export async function migrated(): Promise<Database> {
  const db = await Database.open(':memory:');
  await migrate(db.orm, { migrationsFolder: MIGRATIONS_FOLDER });
  return db;
}

let expectedDatabase: Promise<Database> | undefined;

/** A statement that creates, drops or comments on a view, after any `--` comment lines. */
const VIEW_STATEMENT = /^\s*(--.*\n\s*)*(CREATE OR REPLACE VIEW|DROP VIEW|COMMENT ON (VIEW|COLUMN))\b/;

/**
 * An in-memory database built from the migrations alone: what every table
 * should be. It leaves out the views, which take most of the time to create.
 */
function expected(): Promise<Database> {
  expectedDatabase ??= (async () => {
    const db = await Database.open(':memory:');
    for (const { sql } of readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER })) {
      for (const statement of sql) if (!VIEW_STATEMENT.test(statement)) await db.run(statement);
    }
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
