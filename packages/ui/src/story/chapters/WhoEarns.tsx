import { useMemo, type FC } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { int, money, monthName, pct1 } from '../../format';
import { useRow, useRows } from '../../lib/query';
import { Chapter, ChapterGrid, useStepState } from '../Chapter';
import { useStory } from '../context';
import { useStartedMonths } from '../hooks';
import { axisProps, Caveat, ChartBox, N, Segmented, Select, tooltipProps } from '../ui';
import { ownerGroupsSql, ownerSummarySql, topOwnersSql, type OwnerMetric } from '../../queries/story/whoEarns';
import { useXf } from '../xf/context';
import { TABLE_COLUMNS, valueFill } from '../xf/table';
import { XfProvider } from '../xf/XfProvider';
import { XfSide } from '../xf/XfSide';

const MAILING = ['In the Muni', 'Elsewhere in Alaska', 'Outside Alaska'] as const;

type View = 'groups' | 'owners';
interface VisualState {
  view: View;
  month: string;
  metric: OwnerMetric;
}

export const WhoEarns: FC = () => {
  const { meta } = useStory();
  const focus = meta?.focusMonthSql ?? '';
  const { row: s } = useRow(ownerSummarySql(focus), { enabled: !!focus });
  const month = meta ? monthName(meta.focusMonth) : '…';
  return (
    <Chapter
      id="q10"
      title="Who owns them?"
      lede={
        <>
          The Muni's parcel records name each parcel's owner and the address where its tax bill is sent.
          That tells us whether the owner is a person, a family trust or a company, and roughly where they are. We
          can find the owner only for listings that show a Muni registration.
        </>
      }
      steps={[
        <>
          We found the owner for <N>{int(s?.matched)}</N> of {int(s?.listings)} listings. Of those,{' '}
          <N>{pct1(s?.muniIndividual)}</N> are owned by people whose tax bill goes to an address in the
          Muni.
        </>,
        <>
          Companies (LLCs, corporations, partnerships) own <N>{pct1(s?.company)}</N> of those listings, which took in{' '}
          <N>{pct1(s?.companyRevenue)}</N> of the earnings in <N>{month}</N>. A company can be large, or one person
          holding a single property in an LLC. Click a bar to see their listings.
        </>,
        <>
          Owners whose tax bill goes outside the Muni hold <N>{pct1(s?.outside)}</N> of the listings, which took in{' '}
          <N>{pct1(s?.outsideRevenue)}</N> of the earnings.
          <Caveat>
            A mailing address is where the tax bill goes, not proof of where someone lives: a local owner can use an
            out-of-state address, and an out-of-town owner can use a local manager's.
          </Caveat>
        </>,
        <>
          Owners in order of how many listings they have. Names are as the Muni records them, so one owner may appear
          under several
          spellings.
          <Caveat>
            The owner isn't always who runs the listing: a management company can run many owners' dwellings under
            one host.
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
    { view: 'groups', month: focusMonth, metric: 'listings' },
    { view: 'groups', month: focusMonth, metric: 'revenue' },
    { view: 'groups', month: focusMonth, metric: 'revenue' },
    { view: 'owners', month: focusMonth, metric: 'listings' },
  ]);
  return (
    <XfProvider chapterId="q10" month={state.month}>
      <ChapterGrid
        exploring={exploring}
        onReset={reset}
        controls={
          <>
            <Segmented
              value={state.view}
              options={[
                { value: 'groups', label: 'Kinds of owner' },
                { value: 'owners', label: 'By owner' },
              ]}
              onChange={(view) => update({ view })}
            />
            {state.view === 'groups' && (
              <Segmented
                label="Count"
                value={state.metric}
                options={[
                  { value: 'listings', label: 'Listings' },
                  { value: 'revenue', label: 'Earnings' },
                ]}
                onChange={(metric) => update({ metric })}
              />
            )}
            <Select
              label="Month"
              value={state.month}
              options={months.map((m) => ({ value: m.value, label: m.label }))}
              onChange={(month) => update({ month })}
            />
          </>
        }
        chart={state.view === 'groups' ? <Groups state={state} /> : <Owners state={state} />}
        caption={
          state.view === 'groups'
            ? 'Click a bar to filter. A company is an owner named as an LLC, corporation, partnership or similar; a trust is named as a trust.'
            : "Owner names as the Muni's assessor records them; one owner may be spelled several ways."
        }
        side={<XfSide colorBy="owner's mail goes to" columns={TABLE_COLUMNS.owners} />}
      />
    </XfProvider>
  );
};

interface PanelProps {
  state: VisualState;
}

const Groups: FC<PanelProps> = ({ state }) => {
  const xf = useXf();
  const { model } = useStory();
  const { rows, isLoading, error } = useRows(ownerGroupsSql(state.metric, state.month, model, { table: xf.table, predicate: xf.view.predicateWithout({ column: 'owner type' }) }));
  const data = useMemo(
    () =>
      ['Individual', 'Trust', 'Company'].map((kind) => {
        const entry: Record<string, string | number> = { kind };
        for (const m of MAILING) entry[m] = rows.find((r) => r.kind === kind && r.mailing === m)?.v ?? 0;
        return entry;
      }),
    [rows],
  );
  const picked = xf.view.picked('owner type');
  const fmt = (v: number) => (state.metric === 'listings' ? int(v) : money(v, true));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="kind" {...axisProps} />
          <YAxis {...axisProps} width={52} tickFormatter={(n: number) => fmt(n)} />
          <Tooltip {...tooltipProps} formatter={(v) => fmt(v as number)} />
          <Legend iconSize={10} wrapperStyle={{ fontSize: 12 }} />
          {MAILING.map((m) => (
            <Bar
              key={m}
              dataKey={m}
              name={`Tax bill goes ${m.toLowerCase().replace('in the muni', 'to the Muni').replace('elsewhere in alaska', 'elsewhere in Alaska').replace('outside alaska', 'outside Alaska')}`}
              stackId="a"
              fill={valueFill("owner's mail goes to", m)}
              cursor="pointer"
              onClick={(d: { kind?: string }) => d.kind && xf.view.toggle('owner type', d.kind)}
              isAnimationActive={false}
            >
              {data.map((d) => (
                <Cell key={String(d.kind)} fillOpacity={picked.length > 0 && !picked.includes(String(d.kind)) ? 0.3 : 1} />
              ))}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};

const Owners: FC<PanelProps> = ({ state }) => {
  const xf = useXf();
  const { model } = useStory();
  const { rows, isLoading, error } = useRows(topOwnersSql(state.month, model, xf));
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <div className="h-full overflow-auto">
        <table className="w-full text-xs">
          <thead className="bg-card text-muted-foreground sticky top-0 text-left">
            <tr>
              <th className="py-1 pr-2 font-normal">Owner of record</th>
              <th className="py-1 pr-2 font-normal">Tax bill goes to</th>
              <th className="py-1 pr-2 text-right font-normal">Listings</th>
              <th className="py-1 pr-2 text-right font-normal">Parcels</th>
              <th className="py-1 text-right font-normal">Earned</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.owner} className="border-t">
                <td className="py-1 pr-2">
                  {r.owner} <span className="text-muted-foreground">· {r.kind}</span>
                </td>
                <td className="py-1 pr-2">{r.mailing}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{r.listings}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{r.parcels}</td>
                <td className="py-1 text-right tabular-nums">{money(r.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartBox>
  );
};
