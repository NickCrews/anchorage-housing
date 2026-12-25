import { useId, useState, type FC } from 'react';

import { LONG_NIGHTS, LONGEST_NIGHTS, SHORT_NIGHTS, STAY_CHANCE } from '@anchorage-housing/booking-model/nights';
import { COLOR } from '../story/ui';
import { REVIEWED, type ClosingKind } from './evidence';

const VERDICTS: Record<Exclude<ClosingKind, 'cutoff'>, { chance: number; title: string; why: string }> = {
  gap: { chance: STAY_CHANCE.gap, title: 'Almost surely not a stay', why: "Too short for the listing's minimum stay. It is a gap nobody could book, unless the host made an exception." },
  dayBefore: { chance: STAY_CHANCE.dayBefore, title: 'Probably a guest', why: 'Someone may have booked late, or the host gave up on selling the night.' },
  short: { chance: STAY_CHANCE.short, title: 'A guest', why: 'The nights closed together, as they do when one guest books them. These are the closings most often reviewed, so we take all of them to be stays.' },
  long: { chance: STAY_CHANCE.long, title: 'More likely a guest than not', why: 'Some guests stay this long. Some hosts take a break.' },
  longest: { chance: STAY_CHANCE.longest, title: 'Could be either', why: "A long stay, or the host's own use, a season off or a long-term tenant." },
  tooLong: { chance: 0, title: 'The host', why: 'Closings this long hardly ever end with a review.' },
};

/** A closing the reader makes up, the chance the middle estimate gives it, and how often ones like it were reviewed. */
export const Decide: FC = () => {
  const [nights, setNights] = useState(3);
  const [min, setMin] = useState(2);
  const [late, setLate] = useState(false);
  const kind =
    nights < min ? 'gap' : nights > LONGEST_NIGHTS ? 'tooLong' : nights > LONG_NIGHTS ? 'longest' : nights > SHORT_NIGHTS ? 'long' : late ? 'dayBefore' : 'short';
  const { chance, title, why } = VERDICTS[kind];
  const { thatDay } = REVIEWED[kind];
  return (
    <div className="grid gap-6 rounded-lg border p-4 sm:grid-cols-2 sm:p-5">
      <div className="space-y-4 text-sm">
        <Slider label="Nights that closed together" value={nights} max={70} onChange={setNights} />
        <Slider label="The listing's minimum stay" value={min} max={7} onChange={setMin} />
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} />
          They closed the day before the first night
        </label>
      </div>
      <div aria-live="polite">
        <p className="text-lg font-semibold">{title}</p>
        <div className="mt-2 flex h-5 gap-0.5" aria-hidden>
          {chance > 0 && <span className="rounded-sm transition-all duration-200 motion-reduce:transition-none" style={{ background: COLOR.booked, flexGrow: chance, flexBasis: 0 }} />}
          {chance < 1 && <span className="rounded-sm transition-all duration-200 motion-reduce:transition-none" style={{ background: kind === 'gap' || kind === 'dayBefore' ? COLOR.unsold : COLOR.blocked, flexGrow: 1 - chance, flexBasis: 0 }} />}
        </div>
        <p className="mt-2 text-sm">
          Chance of a guest: <b className="font-semibold tabular-nums">{Math.round(100 * chance)}%</b>, so {nights === 1 ? 'the night counts' : `the ${nights} nights count`} as{' '}
          <b className="font-semibold tabular-nums">{Number((nights * chance).toFixed(1))}</b> booked.
        </p>
        <p className="text-muted-foreground mt-1 text-sm">{why}</p>
        <p className="mt-3 border-t pt-3 text-sm">
          Of every 100 closings like this, <b className="font-semibold tabular-nums">{Math.round(100 * thatDay)}</b> were reviewed on the day they ended.
        </p>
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
