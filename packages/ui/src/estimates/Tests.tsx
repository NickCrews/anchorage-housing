import { useState, type FC } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ErrorBar, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { axisProps, COLOR, Segmented, Swatch, tooltipProps } from '../story/ui';
import { FIRST_READ, HIDDEN_RUNS, SEEN, UNDER_MIN, type Closing } from './evidence';

/** Reviews that followed closings, by how many nights closed together. */
export const ReviewTest: FC = () => {
  const [from, setFrom] = useState<'seen' | 'first'>('seen');
  const rows = [{ ...UNDER_MIN, label: 'Too short' }, ...(from === 'seen' ? SEEN : FIRST_READ)];
  const color = (c: Closing) => (c.label === 'Too short' ? COLOR.unsold : c.nights[1] <= (from === 'seen' ? 7 : 14) ? (from === 'seen' ? COLOR.booked : COLOR.bookedInferred) : COLOR.blocked);
  const data = rows.map((r) => ({ ...r, per100: 100 * r.reviews, err: 100 * r.error }));
  return (
    <div>
      <div className="mb-3 text-sm">
        <Segmented
          value={from}
          options={[
            { value: 'seen', label: 'We saw them close' },
            { value: 'first', label: 'Already closed when we first looked' },
          ]}
          onChange={setFrom}
        />
      </div>
      <p className="text-muted-foreground mb-1 text-xs">Guest reviews after every 100 closings, by nights closed together</p>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="label" {...axisProps} interval={0} />
            <YAxis {...axisProps} width={32} domain={[-20, from === 'seen' ? 80 : 140]} ticks={from === 'seen' ? [0, 20, 40, 60, 80] : [0, 40, 80, 120]} />
            <ReferenceLine y={0} stroke="hsl(var(--foreground))" strokeOpacity={0.4} />
            <Tooltip
              {...tooltipProps}
              content={({ payload }) => {
                const r = payload?.[0]?.payload as (typeof data)[number] | undefined;
                return r ? (
                  <div className="bg-popover rounded-md border p-2 text-xs shadow">
                    <b className="font-medium">{Math.round(r.per100)}</b> reviews per 100, give or take {Math.round(r.err)}
                    <br />
                    from {r.closings.toLocaleString('en-US')} closings
                  </div>
                ) : null;
              }}
            />
            <Bar dataKey="per100" radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false}>
              <ErrorBar dataKey="err" width={4} stroke="hsl(var(--foreground))" strokeOpacity={0.6} />
              {data.map((r) => (
                <Cell key={r.label} fill={color(r)} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <Swatch color={from === 'seen' ? COLOR.booked : COLOR.bookedInferred} label="We count as booked" />
        <Swatch color={COLOR.unsold} label="Shorter than the listing's minimum stay" />
        <Swatch color={COLOR.blocked} label="We count as closed by the host" />
        <span>Lines: 95% range. Below zero is noise.</span>
      </div>
    </div>
  );
};

const signed = (x: number) => `${x > 0 ? '+' : '−'}${Math.abs(Math.round(100 * x))}%`;

/** How far off the estimate is when days of looking are hidden from it. */
export const HiddenTest: FC = () => {
  const [on, setOn] = useState(false);
  return (
    <div>
      <label className="mb-4 flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        Allow for last-minute bookings
      </label>
      <ul className="space-y-3 text-sm">
        {HIDDEN_RUNS.map((r) => {
          const value = on ? r.with : r.without;
          return (
            <li key={r.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_3rem] items-center gap-3">
              <span className="text-muted-foreground text-xs">{r.label}</span>
              <span className="relative block h-4" aria-hidden>
                <span className="bg-border absolute inset-y-[-6px] left-3/4 w-px" />
                <span
                  className="absolute inset-y-0 rounded-sm transition-all duration-500 motion-reduce:transition-none"
                  style={{ background: COLOR.primary, width: `${Math.abs(value) * 200}%`, ...(value < 0 ? { right: '25%' } : { left: '75%' }) }}
                />
              </span>
              <span className="text-right font-medium tabular-nums">{signed(value)}</span>
            </li>
          );
        })}
      </ul>
      <p className="text-muted-foreground mt-3 text-xs">Error in nights booked, against the estimate that saw every day.</p>
    </div>
  );
};
