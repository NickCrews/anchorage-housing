/**
 * What a badge says about the record it links to, read from
 * `records_labels` in one query for every badge that mounts in the same tick.
 */

import { useEffect, useSyncExternalStore } from 'react';

import { labelsSql, type Label } from '../queries/profile';
import { queryRows } from './sql';
import { labelType, type LinkTarget } from './types';

export type { Label };

const labels = new Map<string, Label | null>();
const pending = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let scheduled = false;

const keyOf = (type: LinkTarget, id: string) => `${labelType(type)}:${id}`;

function flush(): void {
  scheduled = false;
  const keys = [...pending];
  pending.clear();
  if (keys.length === 0) return;
  queryRows(labelsSql(keys))
    .then((rows) => {
      for (const key of keys) labels.set(key, null);
      for (const { key, ...label } of rows) labels.set(key as string, label as unknown as Label);
    })
    // Left out, so that the next badge for the record asks again.
    .catch((err: unknown) => console.error('Could not read the names of linked records:', err))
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
export function useLabel(type: LinkTarget, id: string | null): Label | null | undefined {
  const key = id === null ? null : keyOf(type, id);
  useSyncExternalStore(subscribe, () => version);
  useEffect(() => {
    if (key !== null) request(key);
  }, [key]);
  return key === null ? undefined : labels.get(key);
}
