import { useId, useState, type FC } from 'react';

import { exampleChances, LONG_NIGHTS, LONGEST_NIGHTS, SHORT_NIGHTS, type ExampleClosing } from '@anchorage-housing/booking-model/nights';
import { COLOR } from '../story/ui';
import { REVIEW_SHARE } from './evidence';

const REVIEWS: { value: ExampleClosing['review']; label: string }[] = [
  { value: 'unknown', label: 'Too soon to tell' },
  { value: 'none', label: 'No review came' },
  { value: 'one-night', label: 'Review: stayed one night' },
  { value: 'few-nights', label: 'Review: stayed a few nights' },
  { value: 'about-a-week', label: 'Review: stayed about a week' },
  { value: 'over-a-week', label: 'Review: stayed over a week' },
  { value: 'reviewed', label: 'Review: no word on how long' },
];

function why({ nights, minNights, closedDayBefore, review }: ExampleClosing, reviewed: number): string {
  if (reviewed === nights) return 'A guest wrote a review on the day the closing ended, and their stay fills it.';
  if (reviewed > 0) return `A guest left on the last day, but stayed ${reviewed === 1 ? 'one night' : `at most ${reviewed} nights`}. The ${nights - reviewed} before that were someone else, or the host.`;
  const calendar =
    nights < minNights
      ? "Too short for the listing's minimum stay: likely a gap nobody could book."
      : nights > LONGEST_NIGHTS
        ? 'Closings this long hardly ever end with a review.'
        : nights > LONG_NIGHTS
          ? "It could be a long stay, or the host's own use, a season off or a long-term tenant."
          : nights > SHORT_NIGHTS
            ? 'Some guests stay this long. Some hosts take a break.'
            : closedDayBefore
              ? 'Someone may have booked late, or the host gave up on selling the night.'
              : 'Ordinary short closings are the ones most often reviewed, so we take all of them to be guests.';
  if (review !== 'none' || nights > LONGEST_NIGHTS) return calendar;
  return `${calendar} ${nights >= minNights && nights <= SHORT_NIGHTS && !closedDayBefore ? 'Many guests never write one, so a missing review does not change that.' : 'No review makes a guest less likely, more so where guests usually write one.'}`;
}

/** A closing the reader makes up, and the chance the middle estimate gives each of its nights. */
export const Decide: FC = () => {
  const [closing, setClosing] = useState<ExampleClosing>({ nights: 12, minNights: 2, closedDayBefore: false, review: 'unknown', reviewShare: REVIEW_SHARE });
  const set = (change: Partial<ExampleClosing>) => setClosing({ ...closing, ...change });
  const id = useId();
  const chances = exampleChances(closing);
  const hasReview = closing.review !== 'none' && closing.review !== 'unknown';
  const booked = chances.reduce((sum, chance) => sum + chance, 0);
  return (
    <div className="space-y-5 rounded-lg border p-4 text-sm sm:p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Slider label="Nights that closed together" value={closing.nights} max={70} onChange={(nights) => set({ nights })} />
        <Slider label="The listing's minimum stay" value={closing.minNights} max={7} onChange={(minNights) => set({ minNights })} />
        <div>
          <label htmlFor={id}>On the day it ended</label>
          <select id={id} value={closing.review} onChange={(e) => set({ review: e.target.value as ExampleClosing['review'] })} className="bg-background mt-1 block w-full rounded-md border px-2 py-1.5">
            {REVIEWS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <Slider label="How many of this listing's guests write a review" value={Math.round(100 * closing.reviewShare)} min={0} max={90} unit="%" onChange={(n) => set({ reviewShare: n / 100 })} />
        <label className="flex cursor-pointer items-center gap-2 sm:col-span-2">
          <input type="checkbox" checked={closing.closedDayBefore} onChange={(e) => set({ closedDayBefore: e.target.checked })} />
          It closed the day before the first night
        </label>
      </div>
      <div className="border-t pt-4" aria-live="polite">
        <div className="flex flex-wrap items-end gap-1" aria-hidden>
          {chances.map((chance, i) => (
            <span key={i} className="bg-muted relative h-9 w-5 overflow-hidden rounded-sm" title={`Night ${i + 1}: ${Math.round(100 * chance)}%`}>
              <span className="absolute inset-x-0 bottom-0 transition-all duration-200 motion-reduce:transition-none" style={{ height: `${100 * chance}%`, background: COLOR.booked }} />
            </span>
          ))}
          {hasReview && <span className="text-base leading-9">★</span>}
        </div>
        <p className="text-muted-foreground mt-1 text-xs">Each bar is one night, filled to the chance that a guest booked it.{hasReview && ' ★ is the review.'}</p>
        <p className="mt-3">
          We count {closing.nights === 1 ? 'the night' : `the ${closing.nights} nights`} as <b className="text-lg font-semibold tabular-nums">{Number(booked.toFixed(1))}</b> booked.
        </p>
        <p className="text-muted-foreground mt-1">{why(closing, hasReview ? chances.filter((chance) => chance === 1).length : 0)}</p>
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
