import { useState, type FC } from 'react';

import { COLOR } from '../components/ui';
import { HIDDEN_RUNS, REVIEWED, RULES, type ClosingKind } from './evidence';

const ORDER: ClosingKind[] = ['short', 'dayBefore', 'shared', 'long', 'longest', 'tooLong', 'gap', 'cutoff', 'open'];
const SCALE = 0.4;

/** How often each kind of closing was reviewed on the day it ended, beside nights that stayed open. */
export const ReviewTest: FC = () => (
  <div>
    <p className="text-muted-foreground mb-3 text-xs">Reviews from guests who left that day, for every 100 closings</p>
    <ul className="space-y-3 text-sm">
      {ORDER.map((kind) => {
        const { label, count, reviewed } = REVIEWED[kind];
        return (
          <li key={kind} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] items-center gap-3">
            <span>
              {label}
              <span className="text-muted-foreground block text-xs">
                {count.toLocaleString('en-US')} {kind === 'open' ? 'nights' : 'closings'}
              </span>
            </span>
            <span className="flex items-center gap-2 text-xs tabular-nums">
              <span className="h-4 rounded-r" style={{ width: `${(85 * reviewed) / SCALE}%`, minWidth: 2, background: kind === 'open' ? COLOR.available : COLOR.booked }} aria-hidden />
              {(100 * reviewed).toFixed(reviewed < 0.1 ? 1 : 0)}
            </span>
          </li>
        );
      })}
    </ul>
  </div>
);

const BEST = Math.max(...RULES.map((r) => r.gain));
const WORST = Math.min(...RULES.map((r) => r.gain));

/** How well each rule predicts reviews it was not shown. */
export const RuleTest: FC = () => {
  const at = (gain: number) => 1 + (98 * (gain - WORST)) / (BEST - WORST);
  return (
    <div>
      <ul className="space-y-3 text-sm">
        {RULES.map((r) => (
          <li key={r.label}>
            <div className="flex justify-between gap-3">
              <span className={r.ours ? 'font-medium' : undefined}>
                {r.label}
                {r.ours && <span className="text-muted-foreground font-normal"> (ours)</span>}
              </span>
              <span className="text-right font-medium tabular-nums">
                {r.gain > 0 ? '+' : r.gain < 0 ? '−' : ''}
                {Math.abs(r.gain)}
                {r.error > 0 && <span className="text-muted-foreground font-normal"> ± {r.error}</span>}
              </span>
            </div>
            <span className="bg-muted relative mt-1 block h-2 rounded-full" aria-hidden>
              <span className="border-background absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2" style={{ left: `${at(r.gain)}%`, background: r.ours ? COLOR.booked : 'hsl(215 16% 47%)' }} />
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground mt-3 text-xs">Score, compared with the 7-night rule: how much likelier it makes the hidden reviews (log likelihood). Farther right is better.</p>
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
