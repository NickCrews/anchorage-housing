import { useState, type FC, type ReactNode } from 'react';
import { anchorAt, ChartTip, type TipAnchor } from '../components/ChartTip';
import type { Column, Reason } from './types';

/** A value that needs explaining, dotted underneath; pointing at it, or focusing it in a profile, says why it is so. */
export const Why: FC<{ column: Column; reason: Reason; row: Record<string, unknown>; focusable: boolean; children: ReactNode }> = ({ column, reason, row, focusable, children }) => {
  const [at, setAt] = useState<TipAnchor | null>(null);
  const show = (el: Element) => {
    const { left, width } = el.getBoundingClientRect();
    setAt(anchorAt(el, left + width / 2));
  };
  const text = typeof reason === 'string' ? reason : reason(row);
  return (
    <span
      tabIndex={focusable ? 0 : undefined}
      aria-description={focusable ? text : undefined}
      // A tap explains the value, and does not open the card it is on.
      onClick={(e) => {
        e.stopPropagation();
        show(e.currentTarget);
      }}
      onPointerEnter={(e) => show(e.currentTarget)}
      onPointerLeave={() => setAt(null)}
      onFocus={(e) => show(e.currentTarget)}
      onBlur={() => setAt(null)}
      className="inline-block min-w-5 cursor-help underline decoration-slate-400 decoration-dotted underline-offset-4"
    >
      {children}
      {at && (
        <ChartTip at={at} title={column.label}>
          <p className="leading-relaxed whitespace-normal">{text}</p>
        </ChartTip>
      )}
    </span>
  );
};
