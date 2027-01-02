import type { FC } from 'react';

import { COLOR } from '../components/ui';
import { int } from '../format';
import { Bars } from '../reports/charts';
import { HIDDEN_RUNS, REVIEWED, RULES, type ClosingKind } from './evidence';

const ORDER: ClosingKind[] = ['short', 'dayBefore', 'shared', 'long', 'longest', 'tooLong', 'gap', 'cutoff', 'open'];

/** How often each kind of closing was reviewed on the day it ended, beside nights that stayed open. */
export const ReviewTest: FC = () => (
  <div>
    <p className="text-muted-foreground mb-3 text-xs">Reviews from guests who left that day, for every 100 closings</p>
    <Bars
      counted="closings or nights"
      rows={ORDER.map((kind) => {
        const { label, count, reviewed } = REVIEWED[kind];
        return { key: kind, name: label, color: kind === 'open' ? COLOR.available : COLOR.booked, marks: [{ value: reviewed, text: (100 * reviewed).toFixed(reviewed < 0.1 ? 1 : 0), count, tip: `Out of ${int(count)} ${kind === 'open' ? 'nights' : 'closings'}.` }] };
      })}
    />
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

const signed = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(Math.round(100 * x))}%`;

/** How far off the estimate is when days of looking are hidden from it. */
export const HiddenTest: FC = () => (
  <div>
    <Bars
      series={['As first seen', 'Allowing for last-minute bookings']}
      rows={HIDDEN_RUNS.map((r) => ({ key: r.label, name: r.label, marks: [r.without, r.with].map((value) => ({ value, text: signed(value) })) }))}
    />
    <p className="text-muted-foreground mt-3 text-xs">Error in nights booked, against the estimate that saw every day.</p>
  </div>
);
