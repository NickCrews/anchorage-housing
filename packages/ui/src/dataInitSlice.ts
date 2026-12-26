import { isWasmDuckDbConnector } from '@sqlrooms/duckdb';
import type { RoomShellSliceState } from '@sqlrooms/room-shell';
import type { StateCreator } from 'zustand';
import { forgetDatabaseFile, hasDatabaseFile, openDatabaseFile } from './lib/databaseFile';
import { startTables } from './lib/keptTables';
import { siteDatabase } from './lib/siteDatabase';
import { ATTACHED_SCHEMA } from './queries/database';
import { buildEstimates, exposeDatabase } from './queries/expose';
import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';

const DB_FILE_URL = `${import.meta.env.BASE_URL}anchorage_housing.duckdb`;
const DB_FILE_NAME = 'anchorage_housing.duckdb';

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
 * `vite.config.ts` serves from the repo's `data/`, attaches it read-only, then
 * puts its tables in the main schema and builds the `est_*` tables in memory
 * (`queries/expose.ts`).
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

        const site = siteDatabase(connector);
        await exposeDatabase(site);

        report({ message: 'Estimating bookings and earnings' });
        await buildEstimates(site, DEFAULT_ASSUMPTIONS);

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
