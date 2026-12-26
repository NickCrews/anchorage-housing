import { useMemo, type FC } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  ErrorBar,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { int, money, monthLabel, monthName, pct1 } from '../../format';
import { useRow, useRows } from '../../lib/query';
import { ROOM_TAX_RATE } from '@anchorage-housing/booking-model/estimates';
import { Chapter, ChapterGrid, useStepState } from '../Chapter';
import { useStory } from '../context';
import { useStartedMonths } from '../hooks';
import { axisProps, Caveat, ChartBox, COLOR, N, Segmented, Select, tooltipProps } from '../ui';
import { decilesSql, lorenzCurve, revenuesSql, taxByMonthSql, taxSummarySql } from '../../queries/story/muniIncome';
import { useXf } from '../xf/context';
import { TABLE_COLUMNS } from '../xf/table';
import { XfProvider } from '../xf/XfProvider';
import { XfSide } from '../xf/XfSide';

type View = 'lorenz' | 'deciles' | 'months';
interface VisualState {
  view: View;
  month: string;
}

export const MuniIncome: FC = () => {
  const { meta } = useStory();
  const focus = meta?.focusMonthSql ?? '';
  const { row: s } = useRow(taxSummarySql(focus), { enabled: !!focus });
  const month = meta ? monthName(meta.focusMonth) : '…';
  return (
    <Chapter
      id="q9"
      title="How much room tax do their guests pay?"
      lede={
        <>
          Guests pay the Muni a {pct1(ROOM_TAX_RATE)} room tax on stays under 30 days, and Airbnb collects it for
          the Muni. The tax is a share of the price, so a listing's room tax rises with its earnings. These are our
          estimates, not the Muni's records.
        </>
      }
      steps={[
        <>
          In <N>{month}</N>, the highest-earning fifth of listings took in <N>{pct1(s?.top20)}</N> of all earnings, so
          their guests
          paid about that share of the room tax. The lower-earning half took in <N>{pct1(s?.bottom50)}</N>.
        </>,
        <>
          <N>{int(s?.zero)}</N> of {int(s?.listings)} listings probably had no guests that month, so no room tax was due. Each
          row of the table above holds a tenth of the listings, from the highest earnings to the lowest.
        </>,
        <>
          Our estimate of the room tax Airbnb guests paid in {month}: about <N>{money(s?.tax)}</N>, somewhere between{' '}
          <N>{money(s?.taxLow)}</N> and <N>{money(s?.taxHigh)}</N>.
          <Caveat>
            The tax is also due on cleaning fees, which we don't see, so this likely runs a little low. The Muni's
            own records of what Airbnb paid would check it.
          </Caveat>
        </>,
      ]}
      visual={(step) => <Visual step={step} focusMonth={focus} />}
    />
  );
};

const Visual: FC<{ step: number; focusMonth: string }> = ({ step, focusMonth }) => {
  const months = useStartedMonths();
  const { state, update, exploring, reset } = useStepState<VisualState>(step, [
    { view: 'lorenz', month: focusMonth },
    { view: 'deciles', month: focusMonth },
    { view: 'months', month: focusMonth },
  ]);
  return (
    <XfProvider chapterId="q9" month={state.month}>
      <ChapterGrid
        exploring={exploring}
        onReset={reset}
        controls={
          <>
            <Segmented
              value={state.view}
              options={[
                { value: 'lorenz', label: 'Share by listing' },
                { value: 'deciles', label: 'By tenths' },
                { value: 'months', label: 'Tax by month' },
              ]}
              onChange={(view) => update({ view })}
            />
            <Select
              label="Month"
              value={state.month}
              options={months.map((m) => ({ value: m.value, label: m.label }))}
              onChange={(month) => update({ month })}
            />
          </>
        }
        chart={
          state.view === 'lorenz' ? <Lorenz state={state} /> : state.view === 'deciles' ? <Deciles state={state} /> :
          <TaxByMonth />
        }
        caption={
          state.view === 'lorenz'
            ? 'Listings lined up from highest to lowest earner. If every listing earned the same, the curve would follow the dashed line.'
            : state.view === 'months'
              ? 'Lines show the range from the low to the high estimate. * Bookings so far. The first month is only partly recorded.'
              : `Room tax is ${pct1(ROOM_TAX_RATE)} of estimated revenue.`
        }
        side={<XfSide colorBy="revenue" columns={TABLE_COLUMNS.tax} />}
      />
    </XfProvider>
  );
};

interface PanelProps {
  state: VisualState;
}

const Lorenz: FC<PanelProps> = ({ state }) => {
  const xf = useXf();
  const { model } = useStory();
  const { rows, isLoading, error } = useRows(revenuesSql(state.month, model, xf));
  const data = useMemo(() => lorenzCurve(rows.map((r) => r.v)), [rows]);
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
          <CartesianGrid stroke="hsl(var(--border))" />
          <XAxis
            dataKey="listings"
            type="number"
            domain={[0, 1]}
            {...axisProps}
            tickFormatter={(n: number) => pct1(n)}
            label={{ value: 'Top share of listings', position: 'insideBottom', offset: -8, fontSize: 11 }}
          />
          <YAxis domain={[0, 1]} {...axisProps} width={40} tickFormatter={(n: number) => pct1(n)} />
          <Tooltip
            {...tooltipProps}
            labelFormatter={(v) => `Top ${pct1(v as number)} of listings`}
            formatter={(v, name) => [pct1(v as number), name === 'revenue' ? 'of earnings and room tax' : 'if everyone earned the same']}
          />
          <Area dataKey="revenue" fill={COLOR.band} stroke={COLOR.primary} strokeWidth={2} isAnimationActive={false} />
          <Line dataKey="even" stroke="hsl(var(--muted-foreground))" strokeDasharray="4 3" dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};

const Deciles: FC<PanelProps> = ({ state }) => {
  const xf = useXf();
  const { model } = useStory();
  const { rows, isLoading, error } = useRows(decilesSql(state.month, model, xf));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <div className="h-full overflow-auto">
        <table className="w-full text-xs">
          <thead className="bg-card text-muted-foreground sticky top-0 text-left">
            <tr>
              <th className="py-1 pr-2 font-normal">Listings ranked by earnings</th>
              <th className="py-1 pr-2 text-right font-normal">Listings</th>
              <th className="py-1 pr-2 text-right font-normal">Nights booked, average</th>
              <th className="py-1 pr-2 text-right font-normal">Earned</th>
              <th className="py-1 pr-2 text-right font-normal">Room tax</th>
              <th className="py-1 font-normal">Share of tax</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.decile} className="border-t">
                <td className="py-1.5 pr-2">{r.decile === 1 ? 'Top tenth' : r.decile === 10 ? 'Bottom tenth' : `${r.decile}`}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{int(r.listings)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{r.nights.toFixed(1)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{money(r.revenue, true)}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums">{money(r.tax, true)}</td>
                <td className="w-1/3 py-1.5">
                  <div className="flex items-center gap-2">
                    <div className="h-2.5 rounded-sm" style={{ width: `${Math.max(1, 100 * r.share)}%`, background: COLOR.primary }} />
                    <span className="tabular-nums">{pct1(r.share)}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartBox>
  );
};

const TaxByMonth: FC = () => {
  const xf = useXf();
  const { model } = useStory();
  const { rows, isLoading, error } = useRows(taxByMonthSql(model, xf));
  const data = rows.map((r) => ({ ...r, label: monthLabel(r.month) + (r.isPast ? '' : '*'), err: r.high > r.low ? [r.tax - r.low, r.high - r.tax] : null }));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="label" {...axisProps} />
          <YAxis {...axisProps} width={52} tickFormatter={(n: number) => money(n, true)} />
          <Tooltip {...tooltipProps} formatter={(v) => (Array.isArray(v) ? '' : money(v as number))} />
          <Bar dataKey="tax" name="Room tax" fill={COLOR.primary} isAnimationActive={false}>
            <ErrorBar dataKey="err" width={6} stroke="hsl(var(--foreground))" strokeOpacity={0.6} />
          </Bar>
        </ComposedChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};
