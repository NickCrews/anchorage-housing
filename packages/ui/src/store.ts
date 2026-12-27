import {
  createRoomShellSlice,
  createRoomStore,
  type RoomShellSliceState,
} from '@sqlrooms/room-shell';
import { createWasmDuckDbConnector } from '@sqlrooms/duckdb';
import { createDataInitSlice, type DataInitSliceState } from './dataInitSlice';
import { createEstimatesSlice, type EstimatesSliceState } from './estimates/slice';
import { createMethodsSlice, type MethodsSliceState } from './methods/slice';

/** App state: SQLRooms' room shell for its DuckDB connector, the database's loading state, what the estimates assume, and which method is open. */
export type RoomState = RoomShellSliceState & DataInitSliceState & EstimatesSliceState & MethodsSliceState;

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

    ...createMethodsSlice()(set, get, store),
  }),
);
