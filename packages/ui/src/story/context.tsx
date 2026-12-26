import { createContext, useContext, useMemo, type FC, type ReactNode } from 'react';
import { isoDate } from '../format';
import { useRow } from '../lib/query';
import { RUN_DATES_SQL, type RunDates } from '../queries/story/months';
import type { Assumptions, Model } from '@anchorage-housing/booking-model/assumptions';
import { useRoomStore } from '../store';

export interface Meta extends RunDates {
  /** `focusMonth` as `YYYY-MM-DD`, for SQL. */
  focusMonthSql: string;
}

interface StoryContextValue {
  meta: Meta | undefined;
  /** What the reader has the estimates assume. */
  assumptions: Assumptions;
  /** How closed nights are counted, one of the assumptions. */
  model: Model;
}

const StoryContext = createContext<StoryContextValue | null>(null);

export const StoryProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const assumptions = useRoomStore((s) => s.estimates.assumptions);
  const { row } = useRow(RUN_DATES_SQL);
  const meta = useMemo<Meta | undefined>(
    () => (row ? { ...row, focusMonthSql: isoDate(row.focusMonth) } : undefined),
    [row],
  );
  const value = useMemo(() => ({ meta, assumptions, model: assumptions.model }), [meta, assumptions]);
  return <StoryContext.Provider value={value}>{children}</StoryContext.Provider>;
};

export function useStory() {
  const value = useContext(StoryContext);
  if (!value) throw new Error('useStory outside StoryProvider');
  return value;
}
