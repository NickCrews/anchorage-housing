/**
 * The statements that bring the views the migrations create in line with the
 * definitions in `allViews.ts`. drizzle-kit writes the table migrations only:
 * for a view it writes Postgres's `"public".` prefix, orders views by name
 * rather than by what they read, and does not recreate a changed view's
 * dependents.
 */

import { VIEWS } from './allViews.ts';
import { migrated } from './connect.ts';
import type { Database } from './database.ts';

interface StoredView {
  name: string;
  sql: string;
  comment: string | null;
  columns: string;
}

/** Each view in `db` by name, as DuckDB stores it. */
export async function storedViews(db: Database): Promise<Map<string, StoredView>> {
  const rows = await db.rows<StoredView>(`
    SELECT v.view_name AS name, v.sql, v.comment,
      list({name: c.column_name, type: c.data_type, comment: c.comment} ORDER BY c.column_index)::VARCHAR AS columns
    FROM duckdb_views() v
    JOIN duckdb_columns() c
      ON c.database_name = v.database_name AND c.schema_name = v.schema_name AND c.table_name = v.view_name
    WHERE v.database_name = current_database() AND v.schema_name = 'main' AND NOT v.internal
    GROUP BY ALL
  `);
  return new Map(rows.map((row) => [row.name, row]));
}

/**
 * The statements for the next view migration, empty when the migrated views
 * equal the definitions. A view is recreated when its SQL, column types or
 * comments differ, or when a view it reads is recreated: DuckDB fixes a
 * view's column types when it is created, so a dependent left alone would
 * keep reporting the old ones.
 */
export async function viewMigrationStatements(): Promise<string[]> {
  const db = await migrated();
  try {
    const before = await storedViews(db);
    for (const { statements } of VIEWS) for (const statement of statements) await db.run(statement);
    const after = await storedViews(db);

    const defined = new Set(VIEWS.map(({ name }) => name));
    const drops = [...before.keys()].filter((name) => !defined.has(name)).map((name) => `DROP VIEW "${name}";`);

    const recreated = new Set<unknown>();
    const creates = VIEWS.flatMap(({ name, view, reads, statements }) => {
      const same = JSON.stringify(before.get(name)) === JSON.stringify(after.get(name));
      if (same && !reads.some((read) => recreated.has(read))) return [];
      recreated.add(view);
      return statements;
    });
    return [...drops, ...creates];
  } finally {
    db.close();
  }
}
