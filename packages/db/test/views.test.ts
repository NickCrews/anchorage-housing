import { Column, getTableColumns, getTableName, is } from 'drizzle-orm';
import { getViewConfig, PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { VIEWS } from '../src/allViews.ts';
import { migrated } from '../src/connect.ts';
import { Database } from '../src/database.ts';
import { viewMigrationStatements } from '../src/viewMigration.ts';

let db: Database;
beforeAll(async () => {
  db = await migrated();
});
afterAll(() => db.close());

const COLUMNS_SQL =
  'SELECT column_name AS name, data_type AS type FROM duckdb_columns() WHERE table_name = ? ORDER BY column_index';

describe('the views the migrations create', () => {
  // On failure: pnpm --filter @anchorage-housing/db generate-views --name <change>
  it('equal the definitions', async () => {
    expect(await viewMigrationStatements()).toEqual([]);
  });

  it.each(VIEWS.map(({ name, view }) => ({ name, view })))(
    '$name can be queried and has its declared columns',
    async ({ name, view }) => {
      const declared = Object.values(getViewConfig(view).selectedFields).filter((field) => is(field, Column));
      // DuckDB spells each declared type its own way once a table has it.
      await db.run(
        `CREATE OR REPLACE TEMP TABLE declared (${declared
          .map((column) => `"${column.name}" ${column.getSQLType()}`)
          .join(', ')})`,
      );
      expect(await db.rows(COLUMNS_SQL, [name])).toEqual(await db.rows(COLUMNS_SQL, ['declared']));
      await db.rows(`SELECT * FROM "${name}"`);
    },
  );
});

describe('the view definitions', () => {
  // Renames every table and column as the views are built. A name typed into
  // a string would keep its old spelling, and DuckDB would not find it.
  it('name no table or table column in a string', async () => {
    vi.resetModules();
    const schema = await import('../src/schema.ts');
    const renamed = await Database.open(':memory:');
    try {
      const nameSymbols = [Symbol.for('drizzle:Name'), Symbol.for('drizzle:BaseName')];
      for (const table of Object.values(schema)) {
        if (!is(table, PgTable)) continue;
        const columns = Object.values(getTableColumns(table));
        for (const column of columns) column.name = `${column.name}_renamed`;
        const tableName = `${getTableName(table)}_renamed`;
        for (const symbol of nameSymbols) Object.assign(table, { [symbol]: tableName });
        await renamed.run(
          `CREATE TABLE "${tableName}" (${columns.map((c) => `"${c.name}" ${c.getSQLType()}`).join(', ')})`,
        );
      }
      const { VIEWS: views } = await import('../src/allViews.ts');
      expect(views[0]!.statements[0]).toContain('_renamed');
      for (const { name, statements } of views) {
        await expect(renamed.run(statements[0]!), name).resolves.toBeUndefined();
      }
    } finally {
      renamed.close();
      vi.resetModules();
    }
  });
});
