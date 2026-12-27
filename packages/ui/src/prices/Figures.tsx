import { useMemo, useState, type FC } from 'react';

import { STR_DWELLING_ROWS_SQL, type StrDwellingRow } from '@anchorage-housing/price-model/conversions';
import { evaluate, type Metrics } from '@anchorage-housing/price-model/evaluate';
import type { LadderStep } from '@anchorage-housing/price-model/misses';
import { median } from '@anchorage-housing/price-model/prepare';
import { buildingKindOf, type Known } from '@anchorage-housing/price-model/rent';
import type { FmrRow, OfferRow } from '@anchorage-housing/price-model/rows';

import { int, money, pct1 } from '../format';
import { useRows } from '../lib/query';
import { COLOR, Segmented } from '../story/ui';
import type { Fitted } from './model';

const GRAY = 'hsl(215 16% 47%)';

/** Labeled bars of one measure. */
const Bars: FC<{ rows: { label: string; value: number; shown: string; ours?: boolean; note?: string }[]; most?: number }> = ({ rows, most }) => {
  const top = most ?? Math.max(...rows.map((r) => r.value));
  return (
    <ul className="space-y-3 text-sm">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-center gap-3">
          <span className={r.ours ? 'font-medium' : undefined}>
            {r.label}
            {r.note && <span className="text-muted-foreground block text-xs font-normal">{r.note}</span>}
          </span>
          <span className="flex items-center gap-2 text-xs tabular-nums">
            <span className="h-4 rounded-r transition-all duration-300 motion-reduce:transition-none" style={{ width: `${(84 * r.value) / top}%`, minWidth: 2, background: r.ours ? COLOR.primary : COLOR.blocked }} aria-hidden />
            {r.shown}
          </span>
        </li>
      ))}
    </ul>
  );
};

/** What is known of a made-up home: always its parcel's record, and sometimes a post. */
export const KnownOfHome: FC = () => {
  const [view, setView] = useState<'parcel' | 'post' | 'read'>('parcel');
  const mark = (text: string) => (view === 'post' ? text : <mark className="rounded-sm bg-amber-200 px-0.5 text-gray-900">{text}</mark>);
  const facts =
    view === 'read'
      ? [['Rent', '$1,850 a month'], ['Bedrooms', '2'], ['Bathrooms', '1'], ['Heat included', 'Yes'], ['Address', '123 Example St']]
      : [['Address', '123 Example St'], ['Parcel type', 'Residential'], ['Homes on the parcel', '2'], ['Land value', '$140,000'], ['Building value', '$320,000'], ['Year built', '1978'], ['Community council', 'Spenard']];
  const list = (
    <dl className="divide-y">
      {facts.map(([name, value]) => (
        <div key={name} className="flex justify-between gap-3 py-1">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <div>
      <div className="mb-3 text-sm">
        <Segmented
          value={view}
          options={[
            { value: 'parcel', label: "Every home: the Muni's record" },
            { value: 'post', label: 'A few homes: a post' },
            { value: 'read', label: 'What we read in it' },
          ]}
          onChange={setView}
        />
      </div>
      <div className="min-h-52 text-sm">
        {view === 'parcel' ? (
          <div className="max-w-sm">{list}</div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <p className="rounded-lg border p-4 leading-relaxed">
              Available Jan 1! Cozy {mark('2 bed')} {mark('1 bath')} side of a duplex at {mark('123 Example St')}. {mark('$1,850/mo')}, {mark('heat included')}, $1,850 deposit. No smoking, cats ok. Message me!
            </p>
            {view === 'read' && <div>{list}</div>}
          </div>
        )}
      </div>
      <p className="text-muted-foreground mt-2 text-xs">A made-up home and post.</p>
    </div>
  );
};

const DROPPED: Record<string, string> = {
  'no price': 'No monthly rent given',
  'other market': 'Outside the Muni',
  repost: 'The same place posted again',
  'price out of range': 'Too cheap or dear to be a monthly rent',
  'posted too early': 'Posted too long ago',
};

/** How many rent posts are used, and why the others are not. */
export const Kept: FC<{ fitted: Fitted }> = ({ fitted: { evaluation, rent } }) => {
  const dropped = Object.entries(evaluation.rent.dropped).sort((a, b) => b[1] - a[1]);
  return (
    <div>
      <p className="text-muted-foreground mb-3 text-xs">Places offered for rent in the posts we have collected</p>
      <Bars
        rows={[
          ...dropped.map(([reason, n]) => ({ label: DROPPED[reason] ?? reason, value: n, shown: int(n) })),
          { label: 'Used', value: rent.examples.length, shown: int(rent.examples.length), ours: true },
          { label: '…of those, matched to a parcel', value: rent.matched, shown: int(rent.matched), ours: true },
        ]}
      />
    </div>
  );
};

const STEPS: Record<LadderStep, string> = {
  nothing: 'Nothing: guess the typical rent',
  area: '+ the community council',
  building: '+ kind of building and homes in it',
  values: '+ land and building value',
  year: '+ year built',
  bedrooms: '+ bedrooms',
  bathrooms: '+ bathrooms',
  everything: '+ all else a post says',
};
const FROM_PARCEL: LadderStep[] = ['area', 'building', 'values', 'year'];

/** The typical miss as the model is told more. */
export const Ladder: FC<{ fitted: Fitted }> = ({ fitted: { ladder, rent } }) => (
  <div>
    <p className="text-muted-foreground mb-3 text-xs">
      Typical miss on rents, for the {int(rent.matched)} posts matched to a parcel. Shorter is better. The Muni's record gives the first four facts for every home.
    </p>
    <Bars rows={ladder.map((s) => ({ label: STEPS[s.step], value: s.error, shown: pct1(s.error), ours: FROM_PARCEL.includes(s.step) }))} />
  </div>
);

/** Each sale offer's asking price against its appraisal, and the line the model draws. */
export const SaleDots: FC<{ fitted: Fitted }> = ({ fitted: { sales, sale, settings } }) => {
  const [left, right, top, bottom, most] = [52, 620, 14, 300, 1_200_000];
  const x = (v: number) => left + ((right - left) * v) / most;
  const y = (v: number) => bottom - ((bottom - top) * v) / most;
  const cell = sale.cells.find((c) => c.key === '|');
  if (!cell) return <p className="text-muted-foreground text-sm">No sale posts are matched to a parcel.</p>;
  const shown = sales.filter((s) => s.appraisedValue! <= most && s.price <= most);
  const end = (ratio: number) => Math.min(most, most / ratio);
  const band = `${x(0)},${y(0)} ${x(end(cell.high))},${y(end(cell.high) * cell.high)} ${x(most)},${y(most)} ${x(end(cell.low))},${y(end(cell.low) * cell.low)}`;
  return (
    <div>
      <p className="text-muted-foreground mb-1 text-xs">Asking price, by what the Muni says the place is worth</p>
      <div className="overflow-x-auto">
        <svg viewBox="0 0 640 340" className="block w-full min-w-[520px]" role="img" aria-label={`Asking prices rise in step with appraisals, at about ${cell.median.toFixed(2)} times them`}>
          {[0, 300_000, 600_000, 900_000, 1_200_000].map((v) => (
            <g key={v}>
              <line x1={left} x2={right} y1={y(v)} y2={y(v)} className="stroke-border" />
              <text x={left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" className="fill-muted-foreground">
                {money(v, true)}
              </text>
              <text x={x(v)} y={bottom + 16} fontSize={11} textAnchor="middle" className="fill-muted-foreground">
                {money(v, true)}
              </text>
            </g>
          ))}
          <polygon points={band} fill={COLOR.band} />
          <line x1={x(0)} y1={y(0)} x2={x(end(cell.median))} y2={y(end(cell.median) * cell.median)} stroke={COLOR.primary} strokeWidth={2} />
          {shown.map((s) => (
            <circle key={s.id} cx={x(s.appraisedValue!)} cy={y(s.price)} r={4} fill={GRAY} fillOpacity={0.6} className="stroke-background">
              <title>{`Appraised ${money(s.appraisedValue)}, asking ${money(s.price)}`}</title>
            </circle>
          ))}
          <text x={(left + right) / 2} y={bottom + 34} fontSize={11} textAnchor="middle" className="fill-muted-foreground">
            Muni's appraised value
          </text>
        </svg>
      </div>
      <p className="text-muted-foreground text-xs">
        Each dot is a home for sale. The line is {cell.median.toFixed(2)} × the appraisal, and {pct1(settings.intervalCoverage)} of dots fall in the band.
        {sales.length > shown.length && ` ${sales.length - shown.length} over ${money(most, true)} are not shown.`}
      </p>
    </div>
  );
};

/** The test: split the addresses in five, hide one part, guess it from the rest, and take turns. */
export const FoldTest: FC<{ folds: number }> = ({ folds }) => {
  const [turn, setTurn] = useState(0);
  const at = Math.min(turn, folds - 1);
  return (
    <div>
      <div className="flex gap-1.5" role="group" aria-label="Choose the part to hide">
        {Array.from({ length: folds }, (_, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={i === at}
            onClick={() => setTurn(i)}
            className="h-14 flex-1 rounded border-2 text-xs font-medium"
            style={i === at ? { borderColor: COLOR.primary, borderStyle: 'dashed' } : { background: COLOR.muted, borderColor: 'transparent', color: 'hsl(215 30% 20%)' }}
          >
            {i === at ? 'Hidden' : 'Learn'}
          </button>
        ))}
      </div>
      <p className="text-muted-foreground mt-2 text-xs">
        Turn {at + 1} of {folds}: learn from the gray parts, then guess the prices in the hidden one. Press another part to hide it.
      </p>
    </div>
  );
};

const TOLD: Record<Known, string> = {
  parcel: "Our model, from the Muni's record alone",
  bedrooms: '…and the bedrooms',
  bathrooms: '…and the bathrooms',
  everything: '…and all else the post says',
};

/** How far a total is off: "average 3% low". */
const lean = (bias: number) => (Math.abs(bias) < 0.005 ? 'average about right' : `average ${pct1(Math.abs(bias))} ${bias < 0 ? 'low' : 'high'}`);

/** The typical miss of the rent model, beside simpler guesses, and how far off its average is. */
export const Compared: FC<{ fitted: Fitted; offers: readonly OfferRow[]; fmr: readonly FmrRow[] }> = ({ fitted: { settings, rent }, offers, fmr }) => {
  const [likeStrs, setLikeStrs] = useState(true);
  const { rows: strs } = useRows<StrDwellingRow>(STR_DWELLING_ROWS_SQL);
  const evaluation = useMemo(() => evaluate(offers, fmr, settings, strs, rent).rent, [offers, fmr, settings, strs, rent]);
  const scores = (likeStrs && evaluation.likeStrs) || evaluation.matched;
  const row = (label: string, m: Metrics, ours = false) => ({ label, note: lean(m.bias), value: m.medianAbsPctError, shown: pct1(m.medianAbsPctError), ours });
  return (
    <div>
      <label className="mb-3 flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={likeStrs} onChange={(e) => setLikeStrs(e.target.checked)} />
        Count the posts so they are the same mix of kinds and sizes as short-term rentals
      </label>
      <p className="text-muted-foreground mb-3 text-xs">Typical miss on rents the model had not seen. Shorter is better.</p>
      <Bars
        rows={[
          ...(scores.hudFmr ? [row("HUD's Fair Market Rent", scores.hudFmr)] : []),
          row('The middle one with as many bedrooms', scores.bedroomMedian),
          ...(Object.keys(TOLD) as Known[]).map((known) => row(TOLD[known], scores.model[known], true)),
        ]}
      />
    </div>
  );
};

const LAST_BIN = 20;

/** How far off every estimate is, with the typical and the average miss marked. */
export const MissHistogram: FC<{ fitted: Fitted }> = ({ fitted: { misses } }) => {
  const [which, setWhich] = useState<'rent' | 'parcel' | 'sale'>('rent');
  const [trimmed, setTrimmed] = useState(false);
  const all = misses[which].map((m) => m.error).sort((a, b) => a - b);
  const errors = trimmed ? all.slice(0, Math.floor(0.95 * all.length)) : all;
  const typical = median(errors);
  const average = errors.reduce((sum, e) => sum + e, 0) / errors.length;
  const bins = Array.from({ length: LAST_BIN + 1 }, () => 0);
  for (const e of errors) bins[Math.min(LAST_BIN, Math.floor(e * 20))]!++;
  const [left, right, top, bottom] = [10, 630, 52, 190];
  const width = (right - left) / (LAST_BIN + 1);
  const x = (error: number) => left + Math.min(error * 20, LAST_BIN + 1) * width;
  const tallest = Math.max(...bins);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <Segmented
          value={which}
          options={[
            { value: 'rent', label: 'Rent, knowing bedrooms and bathrooms' },
            { value: 'parcel', label: "Rent, from the Muni's record alone" },
            { value: 'sale', label: 'Sale price' },
          ]}
          onChange={setWhich}
        />
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={trimmed} onChange={(e) => setTrimmed(e.target.checked)} />
          Leave out the worst 1 in 20
        </label>
      </div>
      {errors.length === 0 ? (
        <p className="text-muted-foreground text-sm">Too few posts to test on.</p>
      ) : (
        <div className="overflow-x-auto">
          <svg viewBox="0 0 640 226" className="block w-full min-w-[520px]" role="img" aria-label={`Half of the estimates miss by less than ${pct1(typical)}. The average miss is ${pct1(average)}.`}>
            {bins.map((n, i) => {
              const height = ((bottom - top) * n) / tallest;
              return (
                <rect key={i} x={left + i * width + 1} width={width - 2} y={bottom - height} height={height} rx={2} fill={COLOR.muted}>
                  <title>{`Off by ${5 * i}%${i === LAST_BIN ? ' or more' : ` to ${5 * i + 5}%`}: ${n} posts`}</title>
                </rect>
              );
            })}
            <line x1={left} x2={right} y1={bottom} y2={bottom} className="stroke-border" />
            {[
              { at: typical, name: 'Typical miss (median)', y: 14, color: COLOR.primary },
              { at: average, name: 'Average miss (mean)', y: 36, color: COLOR.booked },
            ].map((m) => (
              <g key={m.name}>
                <line x1={x(m.at)} x2={x(m.at)} y1={m.y - 9} y2={bottom} stroke={m.color} strokeWidth={2} />
                <text x={x(m.at) + 7} y={m.y} fontSize={12} fontWeight={600} className="fill-foreground">
                  {m.name}: {pct1(m.at)}
                </text>
              </g>
            ))}
            {[0, 0.25, 0.5, 0.75, 1].map((e) => (
              <text key={e} x={x(e)} y={bottom + 16} fontSize={11} textAnchor={e === 0 ? 'start' : 'middle'} className="fill-muted-foreground">
                {100 * e}%{e === 1 && '+'}
              </text>
            ))}
            <text x={(left + right) / 2} y={bottom + 33} fontSize={11} textAnchor="middle" className="fill-muted-foreground">
              How far the estimate is from the asking price
            </text>
          </svg>
        </div>
      )}
    </div>
  );
};

const WORST = 6;

/** The posts the rent model misses by most. */
export const Worst: FC<{ fitted: Fitted }> = ({ fitted: { misses } }) => (
  <div className="overflow-x-auto">
    <p className="text-muted-foreground mb-2 text-xs">The {WORST} worst misses on rent</p>
    <table className="w-full text-sm">
      <thead>
        <tr className="text-muted-foreground text-left text-xs">
          <th className="py-1 pr-3 font-normal">The home</th>
          <th className="py-1 pr-3 text-right font-normal">Asks</th>
          <th className="py-1 text-right font-normal">We guess</th>
        </tr>
      </thead>
      <tbody>
        {[...misses.rent]
          .sort((a, b) => b.error - a.error)
          .slice(0, WORST)
          .map(({ example: e, estimate }) => (
            <tr key={e.id} className="border-t">
              <td className="py-1.5 pr-3 first-letter:uppercase">
                {[e.bedrooms === null ? null : e.bedrooms === 0 ? 'Studio' : `${e.bedrooms} bedroom${e.bedrooms === 1 ? '' : 's'}`, buildingKindOf(e)?.replaceAll('_', ' '), e.area === e.market ? null : e.area].filter(Boolean).join(', ') || 'Nothing but a price'}
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{money(e.price)}</td>
              <td className="py-1.5 text-right tabular-nums">{money(estimate)}</td>
            </tr>
          ))}
      </tbody>
    </table>
  </div>
);
