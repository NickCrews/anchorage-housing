import {
  createRoomShellSlice,
  createRoomStore,
  type RoomShellSliceState,
} from '@sqlrooms/room-shell';
import { createWasmDuckDbConnector } from '@sqlrooms/duckdb';
import { createDataInitSlice, type DataInitSliceState } from './dataInitSlice';

/** App state: SQLRooms' room shell for its DuckDB connector, and the database's loading state. */
export type RoomState = RoomShellSliceState & DataInitSliceState;

export const { roomStore, useRoomStore } = createRoomStore<RoomState>(
  (set, get, store) => ({
    ...createRoomShellSlice({
      connector: createWasmDuckDbConnector(),
      config: {
        title: 'Anchorage Housing',
      },
    })(set, get, store),

    ...createDataInitSlice()(set, get, store),
  }),
);
