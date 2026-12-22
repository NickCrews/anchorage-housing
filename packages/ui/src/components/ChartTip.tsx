import type { FC, ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Where a tooltip points: across the screen at `x`, just outside the chart's box. */
export interface TipAnchor {
  x: number;
  top: number;
  bottom: number;
}

export const anchorAt = (chart: Element, x: number): TipAnchor => {
  const { top, bottom } = chart.getBoundingClientRect();
  return { x, top, bottom };
};

const WIDTH = 240;
const GAP = 8;

/**
 * A chart's tooltip. It is drawn over the whole page, so a table's edges
 * don't cut it off, on whichever side of the chart has more room. The
 * pointer passes through it.
 */
export const ChartTip: FC<{ at: TipAnchor; title: string; hint?: string; children: ReactNode }> = ({ at, title, hint, children }) => {
  const above = at.top > window.innerHeight - at.bottom;
  return createPortal(
    <div
      role="tooltip"
      className="bg-popover text-popover-foreground pointer-events-none fixed z-[70] rounded-md border p-2 text-xs shadow-md"
      style={{
        width: WIDTH,
        left: Math.max(GAP, Math.min(at.x - WIDTH / 2, window.innerWidth - WIDTH - GAP)),
        ...(above ? { bottom: window.innerHeight - at.top + GAP } : { top: at.bottom + GAP }),
      }}
    >
      <p className="mb-1 font-semibold">{title}</p>
      {children}
      {hint && <p className="text-muted-foreground mt-1.5 border-t pt-1.5">{hint}</p>}
    </div>,
    document.body,
  );
};

/** One line of a tooltip: a color, what it stands for, how many rows and what share. */
export const TipRow: FC<{ color?: string; name: string; count: string; share: string; current?: boolean }> = ({ color, name, count, share, current }) => (
  <div className={`-mx-1 flex items-center gap-1.5 rounded px-1 leading-5 ${current ? 'bg-muted font-medium' : ''}`}>
    {color && <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} />}
    <span className="min-w-0 flex-1 truncate">{name}</span>
    <span className="tabular-nums">{count}</span>
    <span className="text-muted-foreground w-10 text-right tabular-nums">{share}</span>
  </div>
);
