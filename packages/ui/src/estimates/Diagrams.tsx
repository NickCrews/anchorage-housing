import { useState, type FC } from 'react';

import { LONG_NIGHTS, LONGEST_NIGHTS, SHORT_NIGHTS, STAY_CHANCE } from '@anchorage-housing/booking-model/nights';
import { COLOR } from '../components/ui';
import { STAY_CHANCES } from './evidence';

/** The chance of a guest by the length of a closing: what we use, and what the reviews gave with its range. */
export const ChanceByLength: FC = () => {
  const [left, right, top, bottom] = [34, 620, 26, 190];
  const most = 75;
  // The short lengths get the room: most closings are there.
  const x = (nights: number) => left + (right - left) * Math.sqrt(nights / most);
  const y = (chance: number) => bottom - (bottom - top) * chance;
  const steps = [
    { from: 0.5, to: SHORT_NIGHTS + 0.5, chance: STAY_CHANCE.short, name: 'Up to a week' },
    { from: SHORT_NIGHTS + 0.5, to: LONG_NIGHTS + 0.5, chance: STAY_CHANCE.long, name: 'To 2 weeks' },
    { from: LONG_NIGHTS + 0.5, to: LONGEST_NIGHTS + 0.5, chance: STAY_CHANCE.longest, name: 'To 60 nights' },
    { from: LONGEST_NIGHTS + 0.5, to: most, chance: 0, name: 'Longer' },
  ];
  const found = [undefined, STAY_CHANCES.long, STAY_CHANCES.longest, STAY_CHANCES.tooLong];
  return (
    <div>
      <p className="text-muted-foreground mb-1 text-xs">Chance that a closing was a guest, by how many nights closed together</p>
      <div className="overflow-x-auto">
        <svg viewBox="0 0 640 226" className="block w-full min-w-[520px]" role="img" aria-label="The chance falls from 100% for closings up to a week to none beyond 60 nights">
          {[0, 0.5, 1].map((c) => (
            <g key={c}>
              <line x1={left} x2={right} y1={y(c)} y2={y(c)} className="stroke-border" />
              <text x={left - 6} y={y(c) + 4} fontSize={11} textAnchor="end" className="fill-muted-foreground">
                {100 * c}%
              </text>
            </g>
          ))}
          {steps.map((s, i) => {
            const middle = (x(s.from) + x(s.to)) / 2;
            const range = found[i];
            return (
              <g key={s.name}>
                <rect x={x(s.from)} width={x(s.to) - x(s.from) - 2} y={y(s.chance)} height={bottom - y(s.chance)} rx={3} fill={COLOR.booked} fillOpacity={0.85} />
                <text x={middle} y={range ? y(Math.max(range.to, s.chance)) - 7 : y(s.chance) - 7} fontSize={11} textAnchor="middle" className="fill-foreground">
                  {s.name}
                </text>
                {range && (
                  <g className="stroke-foreground" strokeWidth={1.5}>
                    <line x1={middle} x2={middle} y1={y(range.from)} y2={y(range.to)} />
                    <line x1={middle - 4} x2={middle + 4} y1={y(range.from)} y2={y(range.from)} />
                    <line x1={middle - 4} x2={middle + 4} y1={y(range.to)} y2={y(range.to)} />
                    <circle cx={middle} cy={y(range.chance)} r={3.5} className="fill-background" />
                  </g>
                )}
              </g>
            );
          })}
          {[1, 3, 7, 14, 30, 60].map((n) => (
            <text key={n} x={x(n)} y={bottom + 15} fontSize={11} textAnchor="middle" className="fill-muted-foreground">
              {n}
            </text>
          ))}
          <text x={(left + right) / 2} y={bottom + 31} fontSize={11} textAnchor="middle" className="fill-muted-foreground">
            Nights that closed together
          </text>
        </svg>
      </div>
      <p className="text-muted-foreground text-xs">Bars are the chances we use. Circles are what the reviews gave, with the range they could be in.</p>
    </div>
  );
};

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday'];

/** The time between the last look at a night and the night, when a booking leaves no mark. */
export const BlindSpot: FC = () => {
  const [missed, setMissed] = useState(false);
  const x = (day: number) => 40 + day * 135;
  const last = missed ? 0.15 : 2.15;
  const night = 3.65;
  return (
    <div>
      <label className="mb-2 flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={missed} onChange={(e) => setMissed(e.target.checked)} />
        Our look fails on Tuesday and Wednesday
      </label>
      <div className="overflow-x-auto">
        <svg viewBox="0 0 640 150" className="block w-full min-w-[520px]" role="img" aria-label={`The last look before Thursday night is on ${missed ? 'Monday' : 'Wednesday'} morning. Bookings between them are not seen.`}>
          {WEEK.map((d, i) => (
            <g key={d}>
              <line x1={x(i)} x2={x(i)} y1={20} y2={112} className="stroke-border" />
              <text x={x(i) + 67} y={14} fontSize={11} textAnchor="middle" className="fill-muted-foreground">
                {d}
              </text>
            </g>
          ))}
          <rect x={x(last)} width={x(night) - x(last)} y={48} height={34} rx={4} fill={COLOR.bookedInferred} fillOpacity={0.45} className="transition-all duration-300 motion-reduce:transition-none" />
          <text x={(x(last) + x(night)) / 2} y={69} fontSize={12} textAnchor="middle" className="fill-foreground">
            Blind spot: bookings go unseen
          </text>
          <line x1={x(0)} x2={x(4)} y1={90} y2={90} className="stroke-foreground" />
          {[0.15, 1.15, 2.15].map((at, i) => {
            const fails = missed && i > 0;
            return (
              <g key={at} opacity={fails ? 0.35 : 1}>
                <circle cx={x(at)} cy={90} r={5} fill={fails ? 'transparent' : COLOR.available} stroke={COLOR.available} strokeWidth={2} />
                <text x={x(at)} y={110} fontSize={11} textAnchor="middle" className="fill-foreground">
                  {fails ? 'Failed' : 'Look'}
                </text>
              </g>
            );
          })}
          <rect x={x(night)} width={x(4) - x(night)} y={82} height={16} rx={3} fill={COLOR.booked} />
          <text x={(x(night) + x(4)) / 2} y={116} fontSize={11} textAnchor="middle" className="fill-foreground">
            The night
          </text>
          <text x={x(4)} y={140} fontSize={10} textAnchor="end" className="fill-muted-foreground">
            Airbnb closes most nights on their own date, sold or not, so a look that morning is no use.
          </text>
        </svg>
      </div>
    </div>
  );
};

/** Made-up reviews of one listing: the checkout day, and whether the test hides it. */
const REVIEWS = [3, 8, 12, 17, 21, 26].map((day, i) => ({ day, hidden: i % 2 === 1 }));
const CLOSINGS = [
  { from: 1, to: 3 },
  { from: 4, to: 8 },
  { from: 9, to: 12 },
  { from: 14, to: 17 },
  { from: 18, to: 21 },
  { from: 23, to: 26 },
];

/** How the test works: the model sees half of the reviews and is scored on the others. */
export const HidingTest: FC = () => {
  const x = (day: number) => 128 + day * 17.8;
  const rows = [
    { y: 26, label: 'All reviews', note: 'made-up listing', shown: () => true },
    { y: 72, label: 'The model sees', note: 'half of them', shown: (hidden: boolean) => !hidden },
    { y: 118, label: 'We ask it', note: 'how likely is each?', shown: (hidden: boolean) => hidden },
  ];
  return (
    <div className="overflow-x-auto">
      <svg viewBox="0 0 640 146" className="block w-full min-w-[520px]" role="img" aria-label="Half of a listing's reviews are hidden. The model estimates from the others and is asked how likely each hidden one was.">
        {rows.map((row, i) => (
          <g key={row.label}>
            <text x={0} y={row.y + 2} fontSize={12} fontWeight={500} className="fill-foreground">
              {row.label}
            </text>
            <text x={0} y={row.y + 15} fontSize={10} className="fill-muted-foreground">
              {row.note}
            </text>
            {CLOSINGS.map((c) => (
              <rect key={c.from} x={x(c.from)} width={x(c.to) - x(c.from) - 3} y={row.y - 9} height={18} rx={3} className="fill-muted" />
            ))}
            {REVIEWS.map((r) =>
              row.shown(r.hidden) ? (
                <text key={r.day} x={x(r.day)} y={row.y + 6} fontSize={i === 2 ? 15 : 17} fontWeight={600} textAnchor="middle" fill={i === 2 ? COLOR.primary : undefined} className={i === 2 ? undefined : 'fill-foreground'}>
                  {i === 2 ? '?' : '★'}
                </text>
              ) : null,
            )}
          </g>
        ))}
      </svg>
    </div>
  );
};
