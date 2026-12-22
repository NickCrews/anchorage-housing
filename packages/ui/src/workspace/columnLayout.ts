import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Column } from '../records/types';

export const COLUMN_WIDTH = 140;
const MIN_WIDTH = 64;
const MAX_WIDTH = 1000;

/** What a reader has changed about a table's columns; the rest follow the defaults. */
interface Changes {
  widths: Record<string, number>;
  /** Every column's key in the reader's order, or null for the default order. */
  order: string[] | null;
}

export interface ColumnLayout {
  /** The columns in the reader's order, each with its `width`. */
  columns: (Column & { width: number })[];
  /** Sets a column's width in px; null restores its default. */
  resize: (key: string, width: number | null) => void;
  /** Moves a column to `gap`: before the column now at that index, or last when it equals the number of columns. */
  move: (key: string, gap: number) => void;
  /** Restores the default widths and order. */
  reset: () => void;
  changed: boolean;
}

const NONE: Changes = { widths: {}, order: null };

/** The changes kept in the browser under `key`. Storage can be blocked, or hold something unreadable. */
function load(key: string): Changes {
  try {
    const { widths, order } = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Changes>;
    return {
      widths: Object.fromEntries(Object.entries(widths ?? {}).filter(([, w]) => Number.isFinite(w))),
      order: Array.isArray(order) ? order : null,
    };
  } catch {
    return NONE;
  }
}

function save(key: string, changes: Changes): void {
  try {
    if (changes.order || Object.keys(changes.widths).length) localStorage.setItem(key, JSON.stringify(changes));
    else localStorage.removeItem(key);
  } catch {
    // The layout then lasts only as long as the table is open.
  }
}

/** `defaults` in the order of `keys`. A column `keys` doesn't name goes after the one it follows by default. */
function arrange(defaults: readonly Column[], keys: readonly string[]): Column[] {
  const ordered = keys.flatMap((key) => defaults.find((c) => c.key === key) ?? []);
  defaults.forEach((c, i) => {
    if (keys.includes(c.key)) return;
    const before = defaults[i - 1];
    ordered.splice(before ? ordered.indexOf(before) + 1 : 0, 0, c);
  });
  return ordered;
}

/** The widths and order of a table's columns, which a reader can change and the browser remembers under `name`. */
export function useColumnLayout(name: string, defaults: readonly Column[]): ColumnLayout {
  const key = `columns:${name}`;
  const [changes, setChanges] = useState(() => load(key));
  useEffect(() => save(key, changes), [key, changes]);

  const columns = useMemo(
    () => (changes.order ? arrange(defaults, changes.order) : defaults).map((c) => ({ ...c, width: changes.widths[c.key] ?? c.width ?? COLUMN_WIDTH })),
    [defaults, changes],
  );
  const resize = useCallback(
    (column: string, width: number | null) =>
      setChanges((now) => {
        const widths = Object.fromEntries(Object.entries(now.widths).filter(([k]) => k !== column));
        if (width !== null) widths[column] = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
        return { ...now, widths };
      }),
    [],
  );
  const move = useCallback(
    (column: string, gap: number) =>
      setChanges((now) => {
        const keys = (now.order ? arrange(defaults, now.order) : defaults).map((c) => c.key);
        const from = keys.indexOf(column);
        if (from < 0 || gap === from || gap === from + 1) return now;
        keys.splice(from, 1);
        keys.splice(gap > from ? gap - 1 : gap, 0, column);
        return { ...now, order: defaults.every((c, i) => c.key === keys[i]) ? null : keys };
      }),
    [defaults],
  );
  const reset = useCallback(() => setChanges(NONE), []);
  return { columns, resize, move, reset, changed: changes.order !== null || Object.keys(changes.widths).length > 0 };
}
