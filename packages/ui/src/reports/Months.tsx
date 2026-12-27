import type { FC } from 'react';

import { money, monthLabel, monthName } from '../format';
import type { CouncilMonth } from '../queries/dwellings';
import { Columns } from './charts';

/** An amount of money for each month, with the range it could be in. Months not over yet are faint and hold the bookings made so far. */
export const MoneyMonths: FC<{ months: Omit<CouncilMonth, 'council'>[]; name: string; of?: (n: number) => number }> = ({ months, name, of = (n) => n }) => (
  <>
    <Columns
      name={name}
      format={(n) => money(n, true)}
      columns={months.map((m) => ({
        key: m.month,
        value: of(m.revenue),
        low: m.finished ? of(m.low) : undefined,
        high: m.finished ? of(m.high) : undefined,
        label: monthLabel(m.month),
        title: monthName(m.month),
        lines: m.finished ? `About ${money(of(m.revenue), true)}, and between ${money(of(m.low), true)} and ${money(of(m.high), true)}.` : `${money(of(m.revenue), true)} from the bookings made so far.`,
        faint: !m.finished,
      }))}
    />
    <p className="text-muted-foreground mt-2 text-xs">The thin lines span the low and high estimates. Pale months are not over, and hold only the bookings made so far.</p>
  </>
);
