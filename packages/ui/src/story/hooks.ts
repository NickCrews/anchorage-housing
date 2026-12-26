import { useMemo } from 'react';
import { monthLabel } from '../format';
import { useRows } from '../lib/query';
import { useStory } from './context';
import { coverage, MONTHS_SQL, type Coverage } from '../queries/story/months';

export interface MonthOption extends Coverage {
  value: string;
  label: string;
  epochMs: number;
}

export function useMonths(): MonthOption[] {
  const { meta } = useStory();
  const { rows } = useRows(MONTHS_SQL);
  return useMemo(() => {
    if (!meta) return [];
    return rows.map((r) => {
      const { started, complete } = coverage(r.month, meta);
      const suffix = !started ? ' (booked so far)' : complete ? '' : ' (partial month)';
      return { value: r.monthSql, epochMs: r.month, complete, started, label: monthLabel(r.month) + suffix };
    });
  }, [rows, meta]);
}

/** The months that have started, for revenue and occupancy controls. */
export function useStartedMonths(): MonthOption[] {
  const months = useMonths();
  return useMemo(() => months.filter((m) => m.started), [months]);
}
