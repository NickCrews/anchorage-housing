/**
 * The record under the reader's pointer, on a map or in a table, so each can
 * point it out in the other.
 */
import { useSyncExternalStore } from 'react';
import type { Row } from '../records/sql';
import type { RecordType } from '../records/types';
import type { Source } from './view';

export interface Hovered {
  on: 'map' | 'table';
  type: RecordType;
  id: string;
  /** Its row, when a table has it. */
  row?: Row;
  /** The source the row is from. */
  source?: Source;
  /** Where it was pointed at, when a map can put it elsewhere than its own table does. */
  place?: { lng: number; lat: number };
}

let hovered: Hovered | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function setHovered(next: Hovered | null): void {
  if (hovered?.on === next?.on && hovered?.type === next?.type && hovered?.id === next?.id) return;
  hovered = next;
  for (const listener of listeners) listener();
}

/** Clears the pointer's record if `on` set it. */
export const clearHovered = (on: Hovered['on']) => {
  if (hovered?.on === on) setHovered(null);
};

export const useHovered = (): Hovered | null => useSyncExternalStore(subscribe, () => hovered);

/** The ids of `type` a row's fields link to. */
export function linkedIds(source: Source, row: Row, type: RecordType): string[] {
  return source.columns.flatMap((c) => {
    if ((c.kind !== 'link' && c.kind !== 'links') || c.to !== type) return [];
    const value = row[c.key];
    return Array.isArray(value) ? value.map(String) : value == null ? [] : [String(value)];
  });
}
