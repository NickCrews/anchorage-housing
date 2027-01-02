import type { FC, ReactNode } from 'react';
import { isDefault } from '@anchorage-housing/booking-model/assumptions';
import { useRoomStore } from '../store';

/** The name of an estimated figure, or words about one, as a button that opens the dialog that works the estimates through. `listing` is the one the dialog works through. */
export const Estimated: FC<{ listing?: string | null; children: ReactNode }> = ({ listing = null, children }) => {
  const explain = useRoomStore((s) => s.estimates.explain);
  return (
    <button
      type="button"
      title="An estimate. See how it is made and change what it assumes"
      onClick={(e) => {
        e.stopPropagation();
        explain(listing);
      }}
      className="hover:text-foreground text-left underline decoration-dotted underline-offset-2"
    >
      {children}
    </button>
  );
};

/** Says that the reader has changed what the estimates assume, and opens the dialog that changes it back. */
export const YourAssumptions: FC = () => {
  const changed = useRoomStore((s) => !isDefault(s.estimates.assumptions));
  const explain = useRoomStore((s) => s.estimates.explain);
  if (!changed) return null;
  return (
    <button
      type="button"
      onClick={() => explain()}
      className="rounded-full border border-amber-500/60 bg-amber-50 px-2.5 py-0.5 text-xs font-normal whitespace-nowrap text-amber-900 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-100"
    >
      Using your assumptions
    </button>
  );
};
