/** The views as Drizzle builds them: their names, what DuckDB makes of them, and typed reads. */

import { asc, countDistinct, eq } from 'drizzle-orm';
import { getViewConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { connect } from '../src/connect.ts';
import type { Database } from '../src/database.ts';
import { airbnbScrapeRuns, muniLicenseScrapeRuns } from '../src/schema.ts';
import { qb } from '../src/sql.ts';
import { VIEWS, sourceFreshness, viewColumnName } from '../src/views.ts';

let db: Database;

beforeAll(async () => {
  db = await connect(':memory:');
});

afterAll(() => db.close());

const snakeCase = (key: string) => key.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

describe.each(VIEWS.map((view) => [getViewConfig(view).name, view] as const))('%s', (name, view) => {
  const keys = Object.keys(getViewConfig(view).selectedFields);

  it('names each column for its selection key', () => {
    expect(keys.map((key) => viewColumnName(view, key))).toEqual(keys.map(snakeCase));
  });

  it('has the columns its selection declares, in order', async () => {
    const columns = await db.rows<{ column_name: string }>(
      'SELECT column_name FROM duckdb_columns() ' +
        "WHERE database_name = current_database() AND table_name = ? ORDER BY column_index",
      [name],
    );
    expect(columns.map((column) => column.column_name)).toEqual(keys.map(snakeCase));
  });

  it('can be read through the query builder', async () => {
    await expect(db.orm.select().from(view).limit(1)).resolves.toBeInstanceOf(Array);
  });
});

describe('a typed read', () => {
  it('decodes dates and timestamps as the schema columns do', async () => {
    await db.orm.insert(airbnbScrapeRuns).values({
      scrapeDate: '2026-11-02',
      runStartedAt: '2026-11-02 08:00:00',
      runFinishedAt: '2026-11-02 08:30:00',
      listingsSeen: 1,
    });
    await db.orm.insert(muniLicenseScrapeRuns).values({
      scrapeDate: '2026-11-03',
      runStartedAt: '2026-11-03 08:00:00',
      errorSummary: 'down',
    });

    const rows = await db.orm.select().from(sourceFreshness).orderBy(asc(sourceFreshness.source));

    expect(rows).toEqual([
      { source: 'airbnb', lastSuccessDate: '2026-11-02', lastSuccessFinishedAt: '2026-11-02 08:30:00.000' },
      { source: 'muni_licenses', lastSuccessDate: null, lastSuccessFinishedAt: null },
      { source: 'property_parcels', lastSuccessDate: null, lastSuccessFinishedAt: null },
    ]);
  });

  it('decodes an aggregate over a view column as the aggregate, not the column', async () => {
    const [row] = await db.orm
      .select({ sources: countDistinct(sourceFreshness.lastSuccessDate) })
      .from(sourceFreshness);
    expect(row).toEqual({ sources: 1 });
  });

  it('qualifies a view column in a join', () => {
    const query = qb
      .select({ source: sourceFreshness.source, runs: airbnbScrapeRuns.listingsSeen })
      .from(sourceFreshness)
      .innerJoin(airbnbScrapeRuns, eq(airbnbScrapeRuns.scrapeDate, sourceFreshness.lastSuccessDate));
    expect(query.toSQL().sql).toContain('"source_freshness"."last_success_date"');
  });
});
