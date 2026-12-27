import type { FC } from 'react';
import { Bar, BarChart, Cell, ErrorBar, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { money, monthLabel, monthName } from '../format';
import { useRows } from '../lib/query';
import { listingEarningsSql } from '../queries/profile';
import { useRoomStore } from '../store';
import { axisProps, ChartBox, COLOR, tooltipProps } from '../components/ui';

/** What a listing is estimated to have earned each month, with the low and high estimates as lines. */
export const ListingEarnings: FC<{ id: string }> = ({ id }) => {
  const model = useRoomStore((s) => s.estimates.assumptions.model);
  const { rows, isLoading, error } = useRows(listingEarningsSql(id, model));
  if (!isLoading && !error && rows.length === 0) return <p className="text-muted-foreground">No calendar was recorded for it.</p>;
  // `err` is null where the range has no length, which recharts would draw as two marks with one key.
  const data = rows.map((r) => ({ ...r, label: monthLabel(r.month), err: r.high > r.low ? [r.value - r.low, r.high - r.value] : null }));
  return (
    <>
      <div className="relative h-40">
        <ChartBox isLoading={isLoading} error={error}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} width={44} tickFormatter={(n: number) => money(n, true)} />
              <Tooltip
                {...tooltipProps}
                content={({ payload }) => {
                  const r = payload?.[0]?.payload as (typeof data)[number] | undefined;
                  return r ? (
                    <div className="bg-popover rounded-md border p-1.5 text-xs shadow">
                      {monthName(r.month)}
                      {r.isPast ? '' : ' (booked so far)'}: about {money(r.value)} (range {money(r.low)} – {money(r.high)})
                    </div>
                  ) : null;
                }}
              />
              <Bar dataKey="value" fill={COLOR.primary} isAnimationActive={false}>
                <ErrorBar dataKey="err" width={3} stroke="hsl(var(--foreground))" strokeOpacity={0.5} />
                {data.map((r) => (
                  <Cell key={r.month} fillOpacity={r.isPast ? 1 : 0.4} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartBox>
      </div>
      <p className="text-muted-foreground mt-1 text-xs">
        Lines show the low-to-high range. Faded months aren't over and show only the bookings made so far.
      </p>
    </>
  );
};
