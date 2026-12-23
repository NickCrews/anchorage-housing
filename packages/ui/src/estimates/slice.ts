import type { DuckDbConnector } from '@sqlrooms/duckdb';
import type { RoomShellSliceState } from '@sqlrooms/room-shell';
import type { StateCreator } from 'zustand';

import type { DataInitSliceState } from '../dataInitSlice';
import { replacing } from '../lib/keptTables';
import { DEFAULT_ASSUMPTIONS, type Assumptions } from '../model/assumptions';
import { assumedStatements, nightsView } from '../model/estimates';
import { rebuildRecordEstimates } from '../records/prepare';

export type EstimatesSliceState = {
  estimates: {
    /** What the reader has chosen. They last until the page is reloaded. */
    assumptions: Assumptions;
    /** Goes up each time the estimate tables are rebuilt, so queries of them run again. */
    version: number;
    /** Whether the tables are behind `assumptions`. */
    applying: boolean;
    error: string | null;
    /** Changes some assumptions and rebuilds what follows from them. */
    assume: (change: Partial<Assumptions>) => void;
    /** Whether the dialog that explains the estimates is open, and the listing it works through, if any. */
    dialog: { listing: string | null } | null;
    explain: (listing?: string | null) => void;
    closeDialog: () => void;
  };
};

async function rebuild(connector: DuckDbConnector, assumptions: Assumptions): Promise<void> {
  await connector.execute(nightsView(assumptions)).result;
  for (const [table, sql] of assumedStatements(assumptions)) {
    replacing(table);
    await connector.execute(sql).result;
  }
  await rebuildRecordEstimates(connector, assumptions);
}

/** The reader's assumptions, and the estimate tables built from them. */
export function createEstimatesSlice(): StateCreator<RoomShellSliceState & DataInitSliceState & EstimatesSliceState, [], [], EstimatesSliceState> {
  return (set, get) => {
    const patch = (change: Partial<EstimatesSliceState['estimates']>) => set((s) => ({ estimates: { ...s.estimates, ...change } }));
    let built = DEFAULT_ASSUMPTIONS;
    let working = false;
    /** One rebuild at a time, until the tables match the latest choice. */
    const catchUp = async () => {
      if (working) return;
      working = true;
      try {
        await get().dataInit.load();
        const connector = await get().db.getConnector();
        while (built !== get().estimates.assumptions) {
          const wanted = get().estimates.assumptions;
          await rebuild(connector, wanted);
          built = wanted;
          patch({ version: get().estimates.version + 1 });
        }
        patch({ applying: false, error: null });
      } catch (err) {
        patch({ applying: false, error: err instanceof Error ? err.message : String(err) });
      } finally {
        working = false;
      }
    };
    return {
      estimates: {
        assumptions: DEFAULT_ASSUMPTIONS,
        version: 0,
        applying: false,
        error: null,
        assume: (change) => {
          patch({ assumptions: { ...get().estimates.assumptions, ...change }, applying: true });
          void catchUp();
        },
        dialog: null,
        explain: (listing = null) => patch({ dialog: { listing } }),
        closeDialog: () => patch({ dialog: null }),
      },
    };
  };
}
