/**
 * Reads from anchorage-property's published database, and writes for the
 * parcel scrape. The tables are defined in `@anchorage-str-db/db/schema`.
 */

import { getTableColumns, getTableName, sql } from 'drizzle-orm';
import { doublePrecision, integer, pgTable, varchar } from 'drizzle-orm/pg-core';

import { naiveTimestamp } from '@anchorage-str-db/db/columns';
import type { Database } from '@anchorage-str-db/db/database';
import { propertyParcelScrapeRuns, propertyParcels } from '@anchorage-str-db/db/schema';
import { qb } from '@anchorage-str-db/db/sql';
import type { IsoDate } from '@anchorage-str-db/utils/dates';

/** The name the source is attached under while it is read. */
const SOURCE_ALIAS = 'anchorage_property';

/** The source table: one row per parcel, its current state. */
export const SOURCE_TABLE = 'parcels_current';

/**
 * The source's parcels, as a read stages them: the columns of
 * `property_parcels`, in its order, without `scrape_date`.
 */
export const stagedParcels = pgTable('stg_property_parcels', {
  parcelId: varchar('parcel_id'),
  parcelAddress: varchar('parcel_address'),
  parcelType: varchar('parcel_type'),
  totalLivingUnits: integer('total_living_units'),
  landUse: varchar('land_use'),
  zoningDistrict: varchar('zoning_district'),
  centroidLat: doublePrecision('centroid_lat'),
  centroidLon: doublePrecision('centroid_lon'),
  validFrom: naiveTimestamp('valid_from'),
  ownerName: varchar('owner_name'),
  ownerAddress: varchar('owner_address'),
  ownerCity: varchar('owner_city'),
  ownerState: varchar('owner_state'),
  ownerZip: varchar('owner_zip'),
  exemptionTypesAll: varchar('exemption_types_all'),
  appraisedTotalValue: doublePrecision('appraised_total_value'),
});

type StagedColumn = keyof typeof stagedParcels._.columns;

/** The `parcels_current` column each staged column is read from, where its name differs. */
const SOURCE_NAMES: Partial<Record<StagedColumn, string>> = {
  parcelType: 'property_type',
};

/** The `parcels_current` columns a read needs. */
const SOURCE_COLUMNS = Object.entries(getTableColumns(stagedParcels)).map(([key, column]) => ({
  source: SOURCE_NAMES[key as StagedColumn] ?? column.name,
  column,
}));

export interface IngestRun {
  /** anchorage-property's `run_id`: '2026-11-13-d1a8fba8'. */
  runId: string;
  /** Naive UTC, `YYYY-MM-DD HH:MM:SS`. */
  startedAt: string;
}

export interface SourceRead {
  /** Columns of `property_parcels` the source's `parcels_current` lacks; all of them when it has no such table. */
  missingColumns: string[];
  /** The source's newest successful ingest run, or null when it records none. */
  newestIngestRun: IngestRun | null;
}

/**
 * Attach the source read-only, copy its parcels into `stagedParcels` (when
 * it has every column), read its newest ingest run, and detach it.
 * `url` is an https URL or a local path.
 */
export async function readSource(db: Database, url: string): Promise<SourceRead> {
  await db.run(`ATTACH '${url.replaceAll("'", "''")}' AS ${SOURCE_ALIAS} (READ_ONLY)`);
  try {
    const present = new Set(
      (
        await db.rows<{ column_name: string }>(
          'SELECT column_name FROM duckdb_columns() ' +
            "WHERE database_name = ? AND schema_name = 'main' AND table_name = ?",
          [SOURCE_ALIAS, SOURCE_TABLE],
        )
      ).map((row) => row.column_name),
    );
    const missingColumns = SOURCE_COLUMNS.map(({ source }) => source).filter((name) => !present.has(name));

    await db.run(`DROP TABLE IF EXISTS ${getTableName(stagedParcels)}`);
    if (missingColumns.length === 0) {
      await db.createTempTable(stagedParcels);
      await db.run(
        `INSERT INTO ${getTableName(stagedParcels)} SELECT ` +
          SOURCE_COLUMNS.map(({ source, column }) => `CAST(${source} AS ${column.getSQLType()})`).join(', ') +
          ` FROM ${SOURCE_ALIAS}.main.${SOURCE_TABLE}`,
      );
    }

    return { missingColumns, newestIngestRun: await newestIngestRun(db) };
  } finally {
    await db.run(`DETACH ${SOURCE_ALIAS}`);
  }
}

/** The source's newest ingest run with status 'success', from its `ingest_runs`. */
async function newestIngestRun(db: Database): Promise<IngestRun | null> {
  const tables = await db.count(
    'SELECT count(*) FROM duckdb_tables() ' +
      "WHERE database_name = ? AND schema_name = 'main' AND table_name = 'ingest_runs'",
    [SOURCE_ALIAS],
  );
  if (!tables) return null;
  const [run] = await db.rows<{ run_id: string; started_at: string }>(
    "SELECT run_id, strftime(started_at, '%Y-%m-%d %H:%M:%S') AS started_at " +
      `FROM ${SOURCE_ALIAS}.main.ingest_runs WHERE status = 'success' ` +
      'ORDER BY started_at DESC LIMIT 1',
  );
  return run ? { runId: run.run_id, startedAt: run.started_at } : null;
}

/**
 * Replace every row of `property_parcels` with the staged parcels. Returns
 * how many were written.
 *
 * The table is dropped and recreated from its own DDL rather than emptied
 * with DELETE: DuckDB's primary-key index keeps the deleted keys' blocks, so
 * a DELETE of every row grew the file by about 2.5 MB a scrape.
 */
export async function replaceParcels(db: Database, scrapeDate: IsoDate): Promise<number> {
  const ddl = await db.value(
    'SELECT sql FROM duckdb_tables() ' +
      "WHERE database_name = current_database() AND schema_name = 'main' AND table_name = 'property_parcels'",
  );
  if (typeof ddl !== 'string') throw new Error('property_parcels does not exist');
  await db.run('DROP TABLE property_parcels');
  await db.run(ddl);
  const { ownerName, ownerAddress, ownerCity, ownerState, ownerZip, exemptionTypesAll, appraisedTotalValue, ...parcel } =
    getTableColumns(stagedParcels);
  // In `property_parcels`' column order, which the insert checks.
  await db.orm.insert(propertyParcels).select(
    qb
      .select({
        ...parcel,
        scrapeDate: sql<string>`CAST(${scrapeDate} AS DATE)`.as('scrape_date'),
        ownerName,
        ownerAddress,
        ownerCity,
        ownerState,
        ownerZip,
        exemptionTypesAll,
        appraisedTotalValue,
      })
      .from(stagedParcels),
  );
  return db.orm.$count(propertyParcels);
}

/** Every column, so a caller cannot leave one out by omission. */
export type RunRow = Required<typeof propertyParcelScrapeRuns.$inferInsert>;

export async function logRun(db: Database, run: RunRow): Promise<void> {
  await db.orm.insert(propertyParcelScrapeRuns).values(run);
}
