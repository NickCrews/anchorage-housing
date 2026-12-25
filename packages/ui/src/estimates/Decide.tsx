import { useId, useState, type FC } from 'react';

import { DEFAULT_ASSUMPTIONS } from '@anchorage-housing/booking-model/assumptions';
import { COLOR } from '../story/ui';
import { FIRST_READ, SEEN, UNDER_MIN, type Closing } from './evidence';

/** A closing the reader makes up, what the middle estimate says of it, and the reviews that followed ones like it. */
export const Decide: FC = () => {
  const [nights, setNights] = useState(3);
  const [min, setMin] = useState(2);
  const [seen, setSeen] = useState(true);
  const stay = DEFAULT_ASSUMPTIONS.stayNights;
  const limit = seen ? stay : 2 * stay;
  const verdict =
    nights < min
      ? { color: COLOR.unsold, title: 'Not a stay', why: `Guests here must book at least ${min} nights, so ${nights === 1 ? 'one night' : `${nights} nights`} closing alone cannot be a booking. It is a gap nobody could book, or the host's cutoff for late bookings. The night counts as offered, but unsold.` }
      : nights <= limit
        ? { color: seen ? COLOR.booked : COLOR.bookedInferred, title: 'Booked', why: seen ? 'The nights were open, then closed together, as they do when one guest books them.' : `We never saw these nights open, so they may be several stays in a row. We allow up to ${limit} nights.` }
        : { color: COLOR.blocked, title: 'Closed by the host', why: `Longer than ${limit} nights. Some long stays are missed, but most closings this long are a season off, the owner's own use or a long-term tenant.` };
  const like: Closing | undefined = nights < min ? UNDER_MIN : (seen ? SEEN : FIRST_READ).find((c) => nights >= c.nights[0] && nights <= c.nights[1]);
  return (
    <div className="grid gap-6 rounded-lg border p-4 sm:grid-cols-2 sm:p-5">
      <div className="space-y-4 text-sm">
        <Slider label="Nights that closed together" value={nights} max={28} onChange={setNights} />
        <Slider label="The listing's minimum stay" value={min} max={7} onChange={setMin} />
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={seen} onChange={(e) => setSeen(e.target.checked)} />
          We saw them open first
        </label>
      </div>
      <div aria-live="polite">
        <div className="mb-3 flex flex-wrap gap-0.5" aria-hidden>
          {Array.from({ length: nights }, (_, i) => (
            <span key={i} className="h-5 w-3.5 rounded-sm" style={{ background: verdict.color }} />
          ))}
        </div>
        <p className="text-lg font-semibold">{verdict.title}</p>
        <p className="text-muted-foreground mt-1 text-sm">{verdict.why}</p>
        {like && (
          <p className="mt-3 border-t pt-3 text-sm">
            Every 100 closings like this were followed by <b className="font-semibold tabular-nums">{Math.max(0, Math.round(100 * like.reviews))}</b> guest reviews.
          </p>
        )}
      </div>
    </div>
  );
};

export const Slider: FC<{ label: string; value: number; min?: number; max: number; unit?: string; onChange: (n: number) => void }> = ({ label, value, min = 1, max, unit = '', onChange }) => {
  const id = useId();
  return (
    <div>
      <div className="flex justify-between gap-2">
        <label htmlFor={id}>{label}</label>
        <span className="font-medium tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <input id={id} type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-primary mt-1 block w-full" />
    </div>
  );
};
