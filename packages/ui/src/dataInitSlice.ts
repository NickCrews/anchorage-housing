import { isWasmDuckDbConnector } from '@sqlrooms/duckdb';
import type { RoomShellSliceState } from '@sqlrooms/room-shell';
import type { StateCreator } from 'zustand';
import { forgetDatabaseFile, hasDatabaseFile, openDatabaseFile } from './lib/databaseFile';
import { createTable, startTables } from './lib/keptTables';
import { LISTING_MANAGERS } from './lib/listingManagers';
import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';
import { assumedStatements, ESTIMATE_STATEMENTS, type Statement } from '@anchorage-housing/booking-model/estimates';

/**
 * Tables and views from the attached database that are exposed in the main
 * schema. Read `calendar_current` rather than `airbnb_calendar_status` for
 * current availability.
 */
export const LAKE_TABLES = [
  'listings',
  'listings_active',
  'listings_active_with_host',
  'hosts',
  'host_listing_portfolios',
  'listing_cohosts',
  'airbnb_listing_observations',
  'airbnb_listing_photos',
  'listing_photos_current',
  'airbnb_listing_first_reviews',
  'airbnb_reviews',
  'airbnb_review_reads',
  'airbnb_calendar_status',
  'calendar_current',
  'airbnb_scrape_runs',
  'muni_str_registration_observations',
  'muni_license_page_reads',
  'muni_str_registry_runs',
  'muni_address_geocodes',
  'latest_registry_date',
  'source_freshness',
  'registrations',
  'registrations_active',
  'listings_active_with_registration',
  'listing_registration_matches',
  'dwelling_links',
  'property_parcels',
  'listing_lodgings',
] as const;

/**
 * Tables and views only a database built after the Facebook and HUD
 * sources were added has. Each is exposed when present; the prices page
 * (`prices/PricesPage.tsx`) says so when they are missing.
 */
export const OPTIONAL_LAKE_TABLES = ['facebook_offers_located', 'facebook_offer_prices', 'hud_fair_market_rents'] as const;

const DB_FILE_URL = `${import.meta.env.BASE_URL}anchorage_housing.duckdb`;
const DB_FILE_NAME = 'anchorage_housing.duckdb';
const ATTACHED_SCHEMA = 'str';

export type DataInitSliceState = {
  dataInit: {
    status: 'idle' | 'loading' | 'ready' | 'error';
    /** What loading is doing now, for the components waiting on it. */
    message: string;
    /** Share of the database downloaded, 0 to 1; null outside the download. */
    progress: number | null;
    error: string | null;
    /** Whether a newer database than the open one is kept, ready for a reload. */
    newer: boolean;
    /**
     * Loads the database, once however many callers ask. Named `load`, not
     * `initialize`, which SQLRooms would call before the first page is drawn.
     */
    load: () => Promise<void>;
    /**
     * Loads it ahead of need. Does nothing on a cellular or data-saving
     * connection with no copy kept, where only a page that needs the data
     * should download it.
     */
    preload: () => Promise<void>;
  };
};

/** Whether the reader's connection makes an unasked download unwelcome. Not every browser says. */
const metered = () => {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string } }).connection;
  return connection?.saveData === true || connection?.type === 'cellular';
};

/**
 * Opens `anchorage_housing.duckdb` (`lib/databaseFile.ts`), which
 * `vite.config.ts` serves from the repo's `data/`, attaches it read-only, creates a main-schema view for
 * each name in `LAKE_TABLES`, then builds the `est_*` tables
 * (`packages/booking-model`) in memory.
 */
export function createDataInitSlice(): StateCreator<
  RoomShellSliceState & DataInitSliceState,
  [],
  [],
  DataInitSliceState
> {
  return (set, get) => {
    const report = (patch: Partial<DataInitSliceState['dataInit']>) =>
      set((s) => ({ dataInit: { ...s.dataInit, ...patch } }));
    let loading: Promise<void> | null = null;
    const run = async () => {
      report({ status: 'loading', message: 'Starting the database' });
      let kept = false;
      try {
        const connector = await get().db.getConnector();
        if (!isWasmDuckDbConnector(connector)) {
          throw new Error(
            'Expected the default in-browser (WASM) DuckDB connector.',
          );
        }

        let shown = -1;
        const file = await openDatabaseFile(DB_FILE_URL, (share, mb) => {
          const percent = Math.floor(share * 100);
          if (percent === shown) return;
          shown = percent;
          report({ message: `Downloading the data (${Math.round(mb)} MB)`, progress: share });
        });
        kept = file.kept;
        startTables(file.etag);
        void file.newer.then((newer) => newer && report({ newer }));
        report({ message: 'Opening the database', progress: null });
        await connector.getDb().registerFileBuffer(DB_FILE_NAME, file.bytes);
        await connector.execute(
          `ATTACH '${DB_FILE_NAME}' AS ${ATTACHED_SCHEMA} (READ_ONLY)`,
        ).result;

        for (const table of LAKE_TABLES) {
          await connector.execute(
            `CREATE OR REPLACE VIEW ${table} AS SELECT * FROM ${ATTACHED_SCHEMA}.${table}`,
          ).result;
        }

        const present = await connector.query(
          `SELECT table_name FROM duckdb_tables() WHERE database_name = '${ATTACHED_SCHEMA}'
           UNION SELECT view_name FROM duckdb_views() WHERE database_name = '${ATTACHED_SCHEMA}'`,
        );
        const names = new Set(present.getChild('table_name')?.toArray() as string[]);
        for (const table of OPTIONAL_LAKE_TABLES) {
          if (!names.has(table)) continue;
          await connector.execute(
            `CREATE OR REPLACE VIEW ${table} AS SELECT * FROM ${ATTACHED_SCHEMA}.${table}`,
          ).result;
        }

        // A database whose last parcel scrape predates the owner columns
        // gets them as NULLs, so the owner chapters show no matches
        // instead of the page failing to load.
        const ownerColumns = await connector.query(
          `SELECT count(*)::INT AS n FROM duckdb_columns()
           WHERE database_name = '${ATTACHED_SCHEMA}' AND table_name = 'property_parcels' AND column_name = 'owner_name'`,
        );
        if (Number(ownerColumns.getChild('n')?.get(0)) === 0) {
          await connector.execute(
            `CREATE OR REPLACE VIEW property_parcels AS SELECT *,
               NULL::VARCHAR AS owner_name, NULL::VARCHAR AS owner_address, NULL::VARCHAR AS owner_city,
               NULL::VARCHAR AS owner_state, NULL::VARCHAR AS owner_zip,
               NULL::VARCHAR AS exemption_types_all, NULL::DOUBLE AS appraised_total_value
             FROM ${ATTACHED_SCHEMA}.property_parcels`,
          ).result;
        }

        // A database whose last parcel scrape predates the outlines has none,
        // and the map draws its parcels as points.
        const outlines = await connector.query(
          `SELECT count(*)::INT AS n FROM duckdb_columns()
           WHERE database_name = '${ATTACHED_SCHEMA}' AND table_name = 'property_parcels' AND column_name = 'geom_wkb'`,
        );
        const outline = Number(outlines.getChild('n')?.get(0)) === 0 ? 'NULL::BLOB' : 'geom_wkb';
        await connector.execute(
          `CREATE OR REPLACE VIEW parcel_shapes AS
             SELECT parcel_id, ${outline} AS geom FROM ${ATTACHED_SCHEMA}.property_parcels WHERE ${outline} IS NOT NULL`,
        ).result;

        report({ message: 'Estimating bookings and earnings' });
        const create = async (statements: Statement[]) => {
          for (const { name, sql } of statements) {
            try {
              await createTable(connector, name, sql);
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              throw new Error(`Could not build ${name}: ${message}`);
            }
          }
        };
        await create(ESTIMATE_STATEMENTS.map(([name, sql]) => ({ name, sql })));
        await create([LISTING_MANAGERS]);
        await create(assumedStatements(DEFAULT_ASSUMPTIONS));

        await get().db.refreshTableSchemas();
        report({ status: 'ready', message: '' });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // The kept copy may predate a table this version of the site reads.
        if (kept) await forgetDatabaseFile();
        report({ status: 'error', error: message, progress: null });
        throw err;
      }
    };
    return {
      dataInit: {
        status: 'idle',
        message: '',
        progress: null,
        error: null,
        newer: false,
        load: () => (loading ??= run()),
        preload: async () => {
          if (metered() && !(await hasDatabaseFile(DB_FILE_URL))) return;
          await get().dataInit.load();
        },
      },
    };
  };
}
