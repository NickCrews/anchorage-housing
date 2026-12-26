import { createContext, useContext } from 'react';
import type { View } from '../../workspace/view';

export interface XfContextValue {
  /** The chapter's cross-filter table, one row per listing for the month it shows. */
  table: string;
  /** The reader's filters and sort over `table`. */
  view: View;
  /** SQL for the listings the filters keep, `true` when there are none. */
  predicate: string;
}

/** Null until the chapter's table is built for its month. */
export const XfContext = createContext<XfContextValue | null>(null);

export function useXfMaybe(): XfContextValue | null {
  return useContext(XfContext);
}

export function useXf(): XfContextValue {
  const value = useContext(XfContext);
  if (!value) throw new Error('useXf before the chapter table is built');
  return value;
}
