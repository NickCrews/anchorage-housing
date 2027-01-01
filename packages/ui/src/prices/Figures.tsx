import { useState, type FC } from 'react';

import type { LadderStep } from '@anchorage-housing/price-model/misses';
import { median } from '@anchorage-housing/price-model/prepare';

import { int, money, pct1 } from '../format';
import { COLOR, Segmented } from '../components/ui';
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

/** A made-up post, what is read from it, and what the Muni's record of the address adds. */
export const ReadPost: FC = () => {
  const [view, setView] = useState<'post' | 'read' | 'parcel'>('post');
  const mark = (text: string) => (view === 'post' ? text : <mark className="rounded-sm bg-amber-200 px-0.5 text-gray-900">{text}</mark>);
  const facts =
    view === 'read'
      ? [['Rent', '$1,850 a month'], ['Bedrooms', '2'], ['Bathrooms', '1'], ['Kind', 'Duplex'], ['Heat included', 'Yes'], ['Address', '123 Example St']]
      : [['Land value', '$140,000'], ['Building value', '$320,000'], ['Dwellings on the parcel', '2'], ['Year built', '1978'], ['Parcel type', 'Residential'], ['Community council', 'Spenard']];
  return (
    <div>
      <div className="mb-3 text-sm">
        <Segmented
          value={view}
          options={[
            { value: 'post', label: 'The post' },
            { value: 'read', label: 'What we read' },
            { value: 'parcel', label: "What the Muni's record adds" },
          ]}
          onChange={setView}
        />
      </div>
      <div className="grid gap-4 text-sm sm:grid-cols-2">
        <p className="rounded-lg border p-4 leading-relaxed">
          Available Jan 1! Cozy {mark('2 bed')} {mark('1 bath')} side of a {mark('duplex')} at {mark('123 Example St')}. {mark('$1,850/mo')}, {mark('heat included')}, $1,850 deposit. No smoking, cats ok. Message me!
        </p>
        <div className="min-h-44">
          {view === 'post' ? (
            <p className="text-muted-foreground pt-4">A made-up post. People write these any way they like.</p>
          ) : (
            <dl className="divide-y">
              {facts.map(([name, value]) => (
                <div key={name} className="flex justify-between gap-3 py-1">
                  <dt className="text-muted-foreground">{name}</dt>
                  <dd className="tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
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
export const Kept: FC<{ fitted: Fitted }> = ({ fitted: { evaluation, misses } }) => {
  const dropped = Object.entries(evaluation.rent.dropped).sort((a, b) => b[1] - a[1]);
  return (
    <div>
      <p className="text-muted-foreground mb-3 text-xs">Places offered for rent in the posts we have collected</p>
      <Bars
        rows={[
          ...dropped.map(([reason, n]) => ({ label: DROPPED[reason] ?? reason, value: n, shown: int(n) })),
          { label: 'Used', value: evaluation.rent.model.n, shown: int(evaluation.rent.model.n), ours: true },
          { label: '…of those, matched to a parcel', value: misses.parcel.length, shown: int(misses.parcel.length), ours: true },
        ]}
      />
    </div>
  );
};

const STEPS: Record<LadderStep, string> = {
  nothing: 'Nothing: guess the typical rent',
  area: '+ the community council',
  dwellings: '+ parcel type and dwellings on it',
  values: '+ land and building value',
  year: '+ year built',
  bedrooms: '+ bedrooms, from the post',
};

/** The typical miss as the model is told more. */
export const Ladder: FC<{ fitted: Fitted }> = ({ fitted: { ladder, evaluation } }) => (
  <div>
    <p className="text-muted-foreground mb-3 text-xs">Typical miss on rents, for the {int(evaluation.rent.modelOnParcels.n)} posts matched to a parcel. Shorter is better.</p>
    <Bars
      rows={[
        ...ladder.map((s) => ({ label: STEPS[s.step], value: s.error, shown: pct1(s.error) })),
        {
          label: 'The full model',
          note: `all the post says, learned from all ${int(evaluation.rent.model.n)} posts`,
          value: evaluation.rent.modelOnParcels.medianAbsPctError,
          shown: pct1(evaluation.rent.modelOnParcels.medianAbsPctError),
          ours: true,
        },
      ]}
    />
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
        Each dot is a dwelling for sale. The line is {cell.median.toFixed(2)} × the appraisal, and {pct1(settings.intervalCoverage)} of dots fall in the band.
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

/** The typical miss of each model, beside simpler guesses. */
export const Compared: FC<{ fitted: Fitted }> = ({ fitted: { evaluation: e } }) => (
  <div>
    <p className="text-muted-foreground mb-3 text-xs">Typical miss on prices the model had not seen. Shorter is better.</p>
    <Bars
      rows={[
        ...(e.rent.hudFmr ? [{ label: "Rent: HUD's Fair Market Rent", value: e.rent.hudFmr.medianAbsPctError, shown: pct1(e.rent.hudFmr.medianAbsPctError) }] : []),
        { label: 'Rent: the middle one with as many bedrooms', value: e.rent.bedroomMedian.medianAbsPctError, shown: pct1(e.rent.bedroomMedian.medianAbsPctError) },
        { label: 'Rent: our model', note: `${int(e.rent.model.n)} posts`, value: e.rent.model.medianAbsPctError, shown: pct1(e.rent.model.medianAbsPctError), ours: true },
        { label: '…when the post is matched to a parcel', note: `${int(e.rent.modelOnParcels.n)} posts`, value: e.rent.modelOnParcels.medianAbsPctError, shown: pct1(e.rent.modelOnParcels.medianAbsPctError), ours: true },
        ...(e.rent.parcelOnly ? [{ label: "…knowing only the Muni's record", note: `${int(e.rent.parcelOnly.n)} posts`, value: e.rent.parcelOnly.medianAbsPctError, shown: pct1(e.rent.parcelOnly.medianAbsPctError), ours: true }] : []),
        { label: 'Sale price: our model', note: `${int(e.sale.model.n)} posts`, value: e.sale.model.medianAbsPctError, shown: pct1(e.sale.model.medianAbsPctError), ours: true },
      ]}
    />
  </div>
);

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
            { value: 'rent', label: 'Rent' },
            { value: 'parcel', label: "Rent, from the Muni's record" },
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
          <th className="py-1 pr-3 font-normal">The post, as we read it</th>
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
                {[e.bedrooms === null ? null : e.bedrooms === 0 ? 'Studio' : `${e.bedrooms} bedroom${e.bedrooms === 1 ? '' : 's'}`, e.buildingKind?.replaceAll('_', ' '), e.area === e.market ? null : e.area].filter(Boolean).join(', ') || 'Nothing but a price'}
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{money(e.price)}</td>
              <td className="py-1.5 text-right tabular-nums">{money(estimate)}</td>
            </tr>
          ))}
      </tbody>
    </table>
  </div>
);
