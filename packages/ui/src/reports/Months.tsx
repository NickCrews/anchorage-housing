import type { FC } from 'react';

import { money, monthLabel, monthName } from '../format';
import type { Month } from './dwellings';
import { Columns } from './charts';

/** For under a chart of `MoneyMonths`. */
export const MONEY_MONTHS_NOTE = 'The thin lines span the low and high estimates. Pale months are not over, and hold only the bookings made so far.';

/** An amount of money for each month, with the range it could be in. Months not over yet are faint and hold the bookings made so far. */
export const MoneyMonths: FC<{ months: Month[]; name: string; of?: (n: number, month: Month) => number; max?: number; color?: string }> = ({ months, name, of = (n) => n, max, color }) => (
  <Columns
    name={name}
    format={(n) => money(n, true)}
    max={max}
    columns={months.map((m) => ({
      key: m.month,
      value: of(m.revenue, m),
      low: m.finished ? of(m.low, m) : undefined,
      high: m.finished ? of(m.high, m) : undefined,
      label: monthLabel(m.month),
      title: monthName(m.month),
      lines: m.finished ? `About ${money(of(m.revenue, m), true)}, and between ${money(of(m.low, m), true)} and ${money(of(m.high, m), true)}.` : `${money(of(m.revenue, m), true)} from the bookings made so far.`,
      faint: !m.finished,
      color,
    }))}
  />
);
