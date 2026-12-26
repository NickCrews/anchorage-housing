/**
 * What a badge says about the record it links to, read from
 * `records_labels` in one query for every badge that mounts in the same tick.
 */

import { useEffect, useSyncExternalStore } from 'react';

import { queryRows, sqlString } from './sql';
import { isPersonOrOrg, type LinkTarget } from './types';

export interface Label {
  /** The record's name, as its dialog is titled. */
  label: string;
  /** The badge's main text: an address, a name or a registration id. */
  badge: string;
  /** A short fact after it: '2 bd', '4 units', '12 listings'. */
  detail: string | null;
  /** Whether a listing, registration or host is active; true for the types that always are. */
  active: boolean;
  /** A person or organization's kind, which picks its icon. */
  kind: string | null;
  /** The ids of a company or trust's owners, trustees and managers, in that order; empty for every other record. */
  members: string[];
  /** What each of `members` is to it: 'owner', 'trustee' or 'manager'. */
  member_roles: string[];
  /** Where each of those roles is from, such as a State filing. */
  member_notes: string[];
}

const labels = new Map<string, Label | null>();
const pending = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let scheduled = false;

/** The type a record has in `records_labels`, which holds people and companies as one type. */
export const labelType = (type: LinkTarget) => (isPersonOrOrg(type) ? 'person_or_org' : type);
const keyOf = (type: LinkTarget, id: string) => `${labelType(type)}:${id}`;

function flush(): void {
  scheduled = false;
  const keys = [...pending];
  pending.clear();
  if (keys.length === 0) return;
  queryRows(`SELECT type || ':' || id AS key, label, badge, detail, active, kind, members, member_roles, member_notes FROM records_labels WHERE type || ':' || id IN (${keys.map(sqlString).join(', ')})`)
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
