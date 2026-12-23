import {
  createRoomShellSlice,
  createRoomStore,
  type RoomShellSliceState,
} from '@sqlrooms/room-shell';
import { createWasmDuckDbConnector } from '@sqlrooms/duckdb';
import { createDataInitSlice, type DataInitSliceState } from './dataInitSlice';
import { createEstimatesSlice, type EstimatesSliceState } from './estimates/slice';

/** App state: SQLRooms' room shell for its DuckDB connector, the database's loading state, and what the estimates assume. */
export type RoomState = RoomShellSliceState & DataInitSliceState & EstimatesSliceState;

export const { roomStore, useRoomStore } = createRoomStore<RoomState>(
  (set, get, store) => ({
    ...createRoomShellSlice({
      connector: createWasmDuckDbConnector(),
      config: {
        title: 'Anchorage Housing',
      },
    })(set, get, store),

    ...createDataInitSlice()(set, get, store),

    ...createEstimatesSlice()(set, get, store),
  }),
);
