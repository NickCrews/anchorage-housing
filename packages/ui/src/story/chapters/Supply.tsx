import type { FC } from 'react';
import { Bar, BarChart, Cell, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { int, pct1, shortDate } from '../../format';
import { useRow, useRows } from '../../lib/query';
import { Chapter, ChapterGrid, useStepState } from '../Chapter';
import { useStory } from '../context';
import { axisProps, Caveat, ChartBox, COLOR, N, Segmented, tooltipProps } from '../ui';
import { listingsByAreaSql, listingsByDaySql, registrationCountsSql, SUPPLY_SUMMARY_SQL } from '../../queries/story/supply';
import { useXf } from '../xf/context';
import { REGISTRATION_VALUES } from '@anchorage-housing/booking-model/listings';
import { TABLE_COLUMNS, valueFill } from '../xf/table';
import { XfProvider } from '../xf/XfProvider';
import { XfSide } from '../xf/XfSide';

type Top = 'trend' | 'registration' | 'mix';

export const Supply: FC = () => {
  const { row: s } = useRow(SUPPLY_SUMMARY_SQL);
  const { meta } = useStory();
  return (
    <Chapter
      id="q5"
      title="How many are there, and what registrations do they show?"
      lede={
        <>
          Everything here starts with a count of Airbnb listings. A listing is one page on Airbnb, which isn't
          quite the same as one dwelling: a house can be listed whole and room by room, and a duplex can be listed as
          one big rental.
        </>
      }
      steps={[
        <>
          As of our latest look, <N>{int(s?.active)}</N> listings were on Airbnb in the Muni,{' '}
          <N>{int(s?.entire)}</N> of them entire homes rather than rooms.
          <Caveat>
            When the count dips by about a hundred for a single day and bounces back, that is most likely our
            data collection missing some listings that day, not listings leaving.
          </Caveat>
        </>,
        <>
          Since July 31, 2026, the Muni has required every short-term rental listing to show its registration
          id. Hotels, hostels and similar lodging generally don't register, and <N>{int(s?.lodging)}</N> listings
          are in one. Of the rest, <N>{pct1(s && s.registered / (s.active - s.lodging))}</N> show an active registration,{' '}
          <N>{int(s?.exempt)}</N> say they are exempt, and{' '}
          <N>{s?.noId === 0 ? 'none' : int(s?.noId)}</N> are missing one. We found registrations for{' '}
          <N>{int(s?.matched)}</N> listings that don't show theirs. Click a bar to see those listings on the map.
        </>,
        <>
          The Muni has <N>{int(s?.registrations)}</N> active registrations. <N>{int(s?.regsNotOnAirbnb)}</N> of them
          aren't shown on any Airbnb listing: they may be rented on Vrbo or directly, listed without the id,
          or not rented at all.
        </>,
        <>
          Listings by part of town, split into entire homes and rooms. A room is usually in a dwelling someone lives
          in; an entire home may be a full-time rental, or someone's home that they rent out while away.
        </>,
      ]}
      visual={(step) => <Visual step={step} focusMonth={meta?.focusMonthSql ?? ''} />}
    />
  );
};

const Visual: FC<{ step: number; focusMonth: string }> = ({ step, focusMonth }) => {
  const { state, update, exploring, reset } = useStepState<{ top: Top }>(step, [
    { top: 'trend' },
    { top: 'registration' },
    { top: 'registration' },
    { top: 'mix' },
  ]);
  return (
    <XfProvider chapterId="q5" month={focusMonth}>
      <ChapterGrid
        exploring={exploring}
        onReset={reset}
        controls={
          <Segmented
            value={state.top}
            options={[
              { value: 'trend', label: 'Over time' },
              { value: 'registration', label: 'Muni registration' },
              { value: 'mix', label: 'By area' },
            ]}
            onChange={(top) => update({ top })}
          />
        }
        chart={state.top === 'trend' ? <Trend /> : state.top === 'registration' ? <Registration /> : <Mix />}
        caption={
          state.top === 'registration'
            ? "Click a bar to filter. 'Id not on file' can be a typo, a registration newer than our last check, or one the Muni does not publish. 'Claims exempt' is what the listing says; no Muni record confirms it. 'Registered, not shown' is a listing we matched to a registration it leaves out, whatever it shows instead."
            : 'Listings on Airbnb each day, as filtered below.'
        }
        side={<XfSide colorBy="registration" columns={TABLE_COLUMNS.supply} />}
      />
    </XfProvider>
  );
};

const Trend: FC = () => {
  const xf = useXf();
  const { rows, isLoading, error } = useRows(listingsByDaySql(xf));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="day" {...axisProps} tickFormatter={(v: number) => shortDate(v)} minTickGap={32} />
          <YAxis {...axisProps} width={44} />
          <Tooltip {...tooltipProps} labelFormatter={(v) => shortDate(v as number)} />
          <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
          <Line dataKey="listings" name="Listings on Airbnb" stroke={COLOR.primary} dot={false} strokeWidth={2} isAnimationActive={false} />
          <Line dataKey="entire" name="Entire-home listings" stroke={COLOR.booked} dot={false} strokeWidth={2} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};

/** Listings by registration status; clicking a bar filters the chapter to it. */
const Registration: FC = () => {
  const xf = useXf();
  const { rows, isLoading, error } = useRows(
    // Its own filter is left out, so every bar stays clickable.
    registrationCountsSql({ table: xf.table, predicate: xf.view.predicateWithout({ column: 'registration' }) }),
  );
  const data = REGISTRATION_VALUES.map((status) => ({ status, n: rows.find((r) => r.status === status)?.n ?? 0 }));
  const picked = xf.view.picked('registration');
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 0, left: 8 }}>
          <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
          <XAxis type="number" {...axisProps} />
          <YAxis type="category" dataKey="status" {...axisProps} width={130} />
          <Tooltip {...tooltipProps} formatter={(v) => int(v as number)} />
          <Bar
            dataKey="n"
            name="Listings"
            cursor="pointer"
            isAnimationActive={false}
            onClick={(d: { status?: string }) => d.status && xf.view.toggle('registration', d.status)}
          >
            {data.map((d) => (
              <Cell key={d.status} fill={picked.length > 0 && !picked.includes(d.status) ? COLOR.muted : valueFill('registration', d.status)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};

const Mix: FC = () => {
  const xf = useXf();
  const { rows, isLoading, error } = useRows(listingsByAreaSql(xf));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="area" {...axisProps} />
          <YAxis {...axisProps} width={44} />
          <Tooltip {...tooltipProps} />
          <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="entire" name="Entire home" stackId="a" fill={valueFill('type', 'Entire home')} isAnimationActive={false} />
          <Bar dataKey="room" name="Room" stackId="a" fill={valueFill('type', 'Room')} isAnimationActive={false} />
          <Bar dataKey="other" name="Hotel, hostel or unknown" stackId="a" fill={valueFill('type', 'Unknown')} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};
