import { useMemo, type FC } from 'react';

import { conversionRents, STR_DWELLING_ROWS_SQL, type StrDwellingRow } from '@anchorage-housing/price-model/conversions';

import { Loading } from '../components/Loading';
import { int, money } from '../format';
import { useRows } from '../lib/query';
import type { Fitted } from './model';

/** The average long-term rent of the dwellings now listed whole as short-term rentals. */
export const Conversions: FC<{ fitted: Fitted }> = ({ fitted: { rent } }) => {
  const { rows, isLoading, error } = useRows<StrDwellingRow>(STR_DWELLING_ROWS_SQL);
  const groups = useMemo(() => (rows.length ? conversionRents(rent, rows) : []), [rent, rows]);
  if (error) return <p className="text-destructive text-sm">{error.message}</p>;
  if (isLoading)
    return (
      <div className="h-48">
        <Loading message="Finding the short-term rentals" />
      </div>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-muted-foreground text-left text-xs">
            <th className="py-1 pr-3 font-normal">Homes listed whole on Airbnb</th>
            <th className="py-1 pr-3 text-right font-normal">Homes</th>
            <th className="py-1 pr-3 text-right font-normal">Average long-term rent</th>
            <th className="py-1 text-right font-normal">Range of the average</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g, i) => (
            <tr key={g.name} className={i === 0 ? 'border-t font-medium' : 'border-t'}>
              <td className="py-1.5 pr-3">{g.name}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{int(g.dwellings)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{money(g.average)}</td>
              <td className="py-1.5 text-right tabular-nums">
                {money(g.low)} to {money(g.high)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
