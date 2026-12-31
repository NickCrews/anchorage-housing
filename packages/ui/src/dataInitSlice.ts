import type { RoomShellSliceState } from '@sqlrooms/room-shell';
import type { StateCreator } from 'zustand';
import { openSiteCache } from './lib/siteCache';

export type DataInitSliceState = {
  dataInit: {
    status: 'idle' | 'loading' | 'ready' | 'error';
    error: string | null;
    /**
     * Starts DuckDB and finds the site's tables, once however many callers ask.
     * Named `load`, not `initialize`, which SQLRooms would call before the
     * first page is drawn.
     */
    load: () => Promise<void>;
  };
};

/** Readies the database that queries run in. Each loads the tables it reads (`lib/siteCache.ts`). */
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
      report({ status: 'loading', error: null });
      // Nothing reads these; browsers that still hold them get the space back.
      for (const unused of ['anchorage-housing-database', 'anchorage-housing-tables']) void globalThis.caches?.delete(unused).catch(() => {});
      try {
        await Promise.all([get().db.getConnector(), openSiteCache()]);
        report({ status: 'ready' });
      } catch (err) {
        // The next page that needs data tries again.
        loading = null;
        report({ status: 'error', error: err instanceof Error ? err.message : String(err) });
        throw err;
      }
    };
    return { dataInit: { status: 'idle', error: null, load: () => (loading ??= run()) } };
  };
}
