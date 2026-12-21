/**
 * Badge labels: what a linked record is called, read from `records_labels`
 * in one query for every badge that mounts in the same tick.
 */

import { useEffect, useSyncExternalStore } from 'react';

import { queryRows, sqlString } from './sql';
import type { RecordType } from './types';

const labels = new Map<string, string | null>();
const pending = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let scheduled = false;

const keyOf = (type: RecordType, id: string) => `${type}:${id}`;

function flush(): void {
  scheduled = false;
  const keys = [...pending];
  pending.clear();
  if (keys.length === 0) return;
  queryRows(`SELECT type || ':' || id AS key, label FROM records_labels WHERE type || ':' || id IN (${keys.map(sqlString).join(', ')})`)
    .then((rows) => {
      for (const key of keys) labels.set(key, null);
      for (const row of rows) labels.set(row.key as string, row.label as string);
    })
    .catch(() => {
      for (const key of keys) labels.set(key, null);
    })
    .finally(() => {
      version += 1;
      for (const listener of listeners) listener();
    });
}

function request(key: string): void {
  if (labels.has(key) || pending.has(key)) return;
  pending.add(key);
  if (!scheduled) {
    scheduled = true;
    setTimeout(flush, 0);
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The record's label; undefined while it loads or when `id` is null, null when there is no such record. */
export function useLabel(type: RecordType, id: string | null): string | null | undefined {
  const key = id === null ? null : keyOf(type, id);
  useSyncExternalStore(subscribe, () => version);
  useEffect(() => {
    if (key !== null) request(key);
  }, [key]);
  return key === null ? undefined : labels.get(key);
}
