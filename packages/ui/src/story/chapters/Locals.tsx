import type { FC } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { int, monthName, pct1 } from '../../format';
import { useRow, useRows } from '../../lib/query';
import { Chapter, ChapterGrid, useStepState } from '../Chapter';
import { useStory } from '../context';
import { useStartedMonths } from '../hooks';
import { axisProps, Caveat, CATEGORY, ChartBox, N, Segmented, Select, tooltipProps } from '../ui';
import { councilsSql, localsSummarySql, noResidentByCouncilSql } from '../../queries/story/locals';
import { useXf } from '../xf/context';
import { TABLE_COLUMNS, valueFill } from '../xf/table';
import { XfProvider } from '../xf/XfProvider';
import { XfSide } from '../xf/XfSide';

type View = 'councils' | 'noResident';
interface VisualState {
  view: View;
  month: string;
}

export const Locals: FC = () => {
  const { meta } = useStory();
  const focus = meta?.focusMonthSql ?? '';
  const { row: s } = useRow(localsSummarySql(focus), { enabled: !!focus });
  const month = meta ? monthName(meta.focusMonth) : '…';
  return (
    <Chapter
      id="q8"
      title="Where are the entire-home listings, and do their owners live there?"
      lede={
        <>
          An entire-home listing can be a full-time rental, a second home, or a primary home rented out while its
          owner is away. Here we show where these listings are, and what the Muni's records say about whether the
          owner lives there. The counts leave out rooms.
        </>
      }
      steps={[
        <>
          There are <N>{int(s?.entire)}</N> active entire-home listings on Airbnb. By community council, the most are
          in{' '}
          <N>{s?.topCouncil}</N>, with <N>{int(s?.topCouncilListings)}</N>. Click a bar to see that neighborhood's
          listings.
          <Caveat>
            We place a listing in a community council using the address on its Muni registration, so listings
            without one aren't counted here.
          </Caveat>
        </>,
        <>
          Of the <N>{int(s?.matched)}</N> entire-home listings we can match to an owner, <N>{int(s?.exempt)}</N> are on
          a parcel the owner claims as their own home. The rest have no such claim on record: the owner may live
          elsewhere, or live there and not have claimed it.
        </>,
        <>
          In <N>{month}</N>, <N>{int(s?.noResident)}</N> entire-home listings had a known owner with no such claim,
          and were
          open to guests or booked for at least half the month.
          <Caveat>
            This doesn't show how a dwelling would be used if it weren't listed, or that nobody lives there: a long-term
            tenant could, or an owner who hasn't claimed the exemption.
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
    { view: 'councils', month: focusMonth },
    { view: 'councils', month: focusMonth },
    { view: 'noResident', month: focusMonth },
  ]);
  return (
    <XfProvider chapterId="q8" month={state.month}>
      <ChapterGrid
        exploring={exploring}
        onReset={reset}
        controls={
          <>
            <Segmented
              value={state.view}
              options={[
                { value: 'councils', label: 'By community council' },
                { value: 'noResident', label: 'No owner claim, often open' },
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
        chart={state.view === 'councils' ? <Councils /> : <NoResident month={state.month} />}
        caption={
          state.view === 'councils'
            ? 'Entire-home listings on Airbnb by community council, split by whether the owner lives there. Click a bar to filter.'
            : "Entire-home listings with a known owner who doesn't claim the parcel as their home, and that were open to guests or booked at least half the month."
        }
        side={<XfSide colorBy="owner lives there?" columns={TABLE_COLUMNS.locals} />}
      />
    </XfProvider>
  );
};

const Councils: FC = () => {
  const xf = useXf();
  const picked = xf.view.picked('community council');
  const { rows, isLoading, error } = useRows(councilsSql({ table: xf.table, predicate: xf.view.predicateWithout({ column: 'community council' }) }));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
          <XAxis type="number" {...axisProps} />
          <YAxis type="category" dataKey="council" {...axisProps} width={130} interval={0} />
          <Tooltip {...tooltipProps} />
          <Legend iconSize={10} wrapperStyle={{ fontSize: 12 }} />
          <Bar
            dataKey="notExempt"
            name="Owner may live elsewhere"
            stackId="a"
            fill={valueFill('owner lives there?', 'Owner may live elsewhere')}
            cursor="pointer"
            onClick={(d: { council?: string }) => d.council && xf.view.toggle('community council', d.council)}
            isAnimationActive={false}
          >
            {rows.map((r) => (
              <Cell key={r.council} fillOpacity={picked.length > 0 && !picked.includes(r.council) ? 0.3 : 1} />
            ))}
          </Bar>
          <Bar dataKey="exempt" name="Owner lives there" stackId="a" fill={valueFill('owner lives there?', 'Owner lives there')} isAnimationActive={false} />
          <Bar dataKey="noParcel" name="Owner not known" stackId="a" fill={valueFill('owner lives there?', 'Owner not known')} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};

const NoResident: FC<{ month: string }> = ({ month }) => {
  const xf = useXf();
  const { rows, isLoading, error } = useRows(noResidentByCouncilSql(month, xf));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid horizontal={false} stroke="hsl(var(--border))" />
          <XAxis type="number" {...axisProps} />
          <YAxis type="category" dataKey="council" {...axisProps} width={130} interval={0} />
          <Tooltip {...tooltipProps} formatter={(v, name) => (name === 'share' ? pct1(v as number) : v)} />
          <Bar dataKey="listings" name="Entire-home listings" fill={CATEGORY[1]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};
