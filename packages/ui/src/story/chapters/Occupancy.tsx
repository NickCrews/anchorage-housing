import type { FC } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { int, monthLabel, monthName, pct1, shortDate } from '../../format';
import { useRow, useRows } from '../../lib/query';
import { FREH_BOOKED_NIGHTS, FREH_OFFERED_NIGHTS, FREH_WINDOW_NIGHTS, FREHM_MIN_NIGHTS } from '@anchorage-housing/booking-model/freh';
import { Estimated } from '../../estimates/Estimated';
import { Chapter, ChapterGrid, useStepState } from '../Chapter';
import { useStory } from '../context';
import { useStartedMonths } from '../hooks';
import { ESTIMATES_PAGE } from '../../reports/paths';
import { Link } from '@tanstack/react-router';
import { axisProps, Caveat, ChartBox, COLOR, N, Segmented, Select, Swatch, tooltipProps } from '../ui';
import { frehmCountsSql, FREHM_SUMMARY_SQL, NO_GUESTS_LATELY_SQL, nightsSql, occupancyByMonthSql, occupancySummarySql } from '../../queries/story/occupancy';
import { FREHM_VALUES } from '../../queries/story/table';
import { useXf } from '../xf/context';
import { TABLE_COLUMNS, valueFill } from '../xf/table';
import { XfHistogram } from '../xf/XfHistogram';
import { XfProvider } from '../xf/XfProvider';
import { XfSide } from '../xf/XfSide';

type Top = 'nights' | 'distribution' | 'months' | 'frehm';
interface VisualState {
  top: Top;
  month: string;
}

export const Occupancy: FC = () => {
  const { meta } = useStory();
  const focus = meta?.focusMonthSql ?? '';
  const { row: s } = useRow(occupancySummarySql(focus), { enabled: !!focus });
  const month = meta ? monthName(meta.focusMonth) : '…';
  const { row: f } = useRow(FREHM_SUMMARY_SQL);

  const { row: z } = useRow(NO_GUESTS_LATELY_SQL);

  return (
    <Chapter
      id="q4"
      title="How often are they booked?"
      lede={
        <>
          Airbnb shows which nights on a listing's calendar are open and which are closed, but not why a night is
          closed: a guest may have booked it, or the host may have closed it to stay there themselves, take a
          break or rent to a long-term tenant. So we estimate. Occupancy here is the share of the nights a listing
          was offered that guests booked.
        </>
      }
      steps={[
        <>
          Every night of every listing, colored by what its calendar showed the last time we looked before it. Nights
          that close together are one event: a guest, or the host closing the calendar. The longer it is, the less likely a
          guest, unless one left a review. So each night counts by its chance of being booked.{' '}
          <Link to={ESTIMATES_PAGE} className="text-foreground underline">How we know</Link>.
        </>,
        <>
          In <N>{month}</N>, <N>{pct1(s?.blockedShare)}</N> of all nights on these listings were closed by hosts, and{' '}
          <N>{int(s?.mostlyBlocked)}</N> listings were closed for more than half the month. Drag across the{' '}
          <em>nights closed</em> column at the top of the table to see which.
        </>,
        <>
          Of the nights they offered in {month}, the typical listing was booked <N>{pct1(s?.p50)}</N> of the time.
          Most were booked between <N>{pct1(s?.p20)}</N> and <N>{pct1(s?.p80)}</N> of the time. Many listings with no bookings that month had some in other months, so a zero rarely means a listing is
          abandoned. The <em>status</em> column looks at the last 90 nights instead: <N>{int(z?.closed)}</N> active listings
          were mostly closed by their host, and <N>{int(z?.open)}</N> were open but nobody came.
          <Caveat>
            Counting only short bookings we saw happen and stays guests reviewed, the typical listing was booked {pct1(s?.p50Low)} of the time;
            counting every closing of up to 60 nights as a guest, {pct1(s?.p50High)}. <Estimated>See how to choose</Estimated>.
          </Caveat>
        </>,
        <>
          Month by month. Months that haven't happened yet show only bookings made so far, so they will rise as
          the dates get closer. A full year of records will show the seasons.
        </>,
        <>
          Which of these listings could become long-term housing? An entire home rented out most of the year is
          probably being used mainly as a short-term rental, not as someone's home or long-term rental that is
          only rented out now and then. Housing researchers call these <em>frequently rented entire homes</em>{' '}
          (FREH): housing stock that is an opportunity for conversion to long-term housing. A listing is FREH if,
          over a year, it was open or booked at least {FREH_OFFERED_NIGHTS} nights and booked at least{' '}
          {FREH_BOOKED_NIGHTS}. We don't have a year yet, only <N>{int(f?.nights)}</N> nights, so we use the same
          test scaled down to the nights we have, and call it FREHM. By that test, <N>{int(f?.middle)}</N> of the <N>{int(f?.entireHomes)}</N> entire-home listings on
          Airbnb are FREHM. Click a bar to see them; each row of the table says why.
          <Caveat>
            Between {int(f?.low)} and {int(f?.high)} depending on how closed nights are counted. These are fall
            nights, and summer is busier, so a full year may look different. And this counts listings, not
            dwellings: one dwelling listed twice counts twice.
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
    { top: 'nights', month: focusMonth },
    { top: 'nights', month: focusMonth },
    { top: 'distribution', month: focusMonth },
    { top: 'months', month: focusMonth },
    { top: 'frehm', month: focusMonth },
  ]);
  return (
    <XfProvider chapterId="q4" month={state.month}>
      <ChapterGrid
      exploring={exploring}
      onReset={reset}
      controls={
        <>
          <Segmented
            value={state.top}
            options={[
              { value: 'nights', label: 'Every night' },
              { value: 'distribution', label: 'All listings' },
              { value: 'months', label: 'By month' },
              { value: 'frehm', label: 'FREHM' },
            ]}
            onChange={(top) => update({ top })}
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
        state.top === 'nights' ? (
          <Nights />
        ) : state.top === 'distribution' ? (
          <XfHistogram column="occupancy %" label="Share of offered nights that were booked (%)" bins={20} />
        ) : state.top === 'months' ? (
          <ByMonth />
        ) : (
          <Frehm />
        )
      }
      caption={
        state.top === 'nights' ? (
          <span className="flex flex-wrap gap-3">
            <Swatch color={COLOR.booked} label="Booked (seen happen)" />
            <Swatch color={COLOR.bookedInferred} label="Probably booked (long, or closed when we first looked)" />
            <Swatch color={COLOR.blocked} label="Closed by host" />
            <Swatch color={COLOR.unsold} label="Closed too briefly for a stay" />
            <Swatch color={COLOR.available} label="Open" />
            <span>Dashed line: today. Later nights show bookings so far.</span>
          </span>
        ) : state.top === 'frehm' ? (
          `Listings by whether they are probably used mainly as short-term rentals: whether they pass the FREH test scaled to the nights on record: open or booked at least ${FREH_OFFERED_NIGHTS} of every ${FREH_WINDOW_NIGHTS} nights and booked at least ${FREH_BOOKED_NIGHTS}. Rooms are never FREHM; listings with fewer than ${FREHM_MIN_NIGHTS} nights on record are unknown.`
        ) : state.top === 'months' ? (
          'The shaded band covers the middle 60% of listings and the line is the typical one; dashes show the low and high estimates. * Bookings so far.'
        ) : (
          'Number of listings by how booked they were. A listing closed all month offered no nights and is left out.'
        )
      }
      side={
        <XfSide
          colorBy={state.top === 'frehm' ? 'FREHM?' : 'occupancy %'}
          columns={TABLE_COLUMNS.occupancy}
        />
      }
    />
  </XfProvider>
  );
};

const Nights: FC = () => {
  const xf = useXf();
  const { meta } = useStory();
  const { rows, isLoading, error } = useRows(nightsSql(xf));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="night" {...axisProps} tickFormatter={(v: number) => shortDate(v)} minTickGap={32} />
          <YAxis {...axisProps} width={40} />
          <Tooltip {...tooltipProps} labelFormatter={(v) => shortDate(v as number)} />
          {meta && <ReferenceLine x={meta.latestRunDate} stroke="hsl(var(--foreground))" strokeDasharray="4 3" />}
          <Area dataKey="booked" name="Booked, observed" stackId="a" fill={COLOR.booked} stroke="none" fillOpacity={0.9} isAnimationActive={false} />
          <Area dataKey="inferred" name="Booked, inferred" stackId="a" fill={COLOR.bookedInferred} stroke="none" fillOpacity={0.9} isAnimationActive={false} />
          <Area dataKey="blocked" name="Blocked" stackId="a" fill={COLOR.blocked} stroke="none" fillOpacity={0.8} isAnimationActive={false} />
          <Area dataKey="unsold" name="Closed, but too briefly for a stay" stackId="a" fill={COLOR.unsold} stroke="none" fillOpacity={0.8} isAnimationActive={false} />
          <Area dataKey="available" name="Open" stackId="a" fill={COLOR.available} stroke="none" fillOpacity={0.6} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};

const ByMonth: FC = () => {
  const xf = useXf();
  const { model } = useStory();
  const { rows, isLoading, error } = useRows(occupancyByMonthSql(model, xf));
  const data = rows.map((r) => ({ ...r, label: monthLabel(r.month) + (r.isPast ? '' : '*'), band: [r.p20, r.p80] as [number, number] }));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="label" {...axisProps} />
          <YAxis {...axisProps} width={40} domain={[0, 1]} tickFormatter={(n: number) => pct1(n)} />
          <Tooltip {...tooltipProps} formatter={(v) => (Array.isArray(v) ? v.map((x) => pct1(x as number)).join(' – ') : pct1(v as number))} />
          <Area dataKey="band" name="Middle 60%" stroke="none" fill={COLOR.band} isAnimationActive={false} />
          <Line dataKey="p50" name="Typical" stroke={COLOR.primary} strokeWidth={2} isAnimationActive={false} />
          <Line dataKey="p50Low" name="Low estimate" stroke="hsl(var(--muted-foreground))" strokeDasharray="3 3" dot={false} isAnimationActive={false} />
          <Line dataKey="p50High" name="High estimate" stroke="hsl(var(--muted-foreground))" strokeDasharray="3 3" dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};

/** Listings by FREHM; clicking a bar filters the chapter to it. */
const Frehm: FC = () => {
  const xf = useXf();
  const { rows, isLoading, error } = useRows(
    // Its own filter is left out, so every bar stays clickable.
    frehmCountsSql({ table: xf.table, predicate: xf.view.predicateWithout({ column: 'FREHM?' }) }),
  );
  const data = FREHM_VALUES.map((value) => ({ value, n: rows.find((r) => r.value === value)?.n ?? 0 }));
  const picked = xf.view.picked('FREHM?');
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 0, left: 8 }}>
          <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
          <XAxis type="number" {...axisProps} />
          <YAxis type="category" dataKey="value" {...axisProps} width={80} />
          <Tooltip {...tooltipProps} formatter={(v) => int(v as number)} />
          <Bar
            dataKey="n"
            name="Listings"
            cursor="pointer"
            isAnimationActive={false}
            // recharts puts the bar's count in `value`, over the row's own.
            onClick={(d: { payload?: { value: string } }) => d.payload && xf.view.toggle('FREHM?', d.payload.value)}
          >
            {data.map((d) => (
              <Cell key={d.value} fill={picked.length > 0 && !picked.includes(d.value) ? COLOR.muted : valueFill('FREHM?', d.value)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};
