import { useMemo, useState, type FC } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { int, money, monthLabel, pct1 } from '../../format';
import { useRow, useRows } from '../../lib/query';
import { Chapter, ChapterGrid, useStepState } from '../Chapter';
import { useStory } from '../context';
import { useStartedMonths } from '../hooks';
import { revenueCol } from '../../model/assumptions';
import { axisProps, Caveat, CATEGORY, ChartBox, COLOR, N, Segmented, Select, tooltipProps } from '../ui';
import { selectedListingsSql, useXf } from '../xf/context';
import { TABLE_COLUMNS } from '../xf/table';
import { XfProvider } from '../xf/XfProvider';
import { XfSide } from '../xf/XfSide';

/** Anchorage host listing portfolio sizes, as bins. Where a casual host ends is the reader's call. */
const SIZE_BIN = `CASE
  WHEN listings = 1 THEN '1'
  WHEN listings = 2 THEN '2'
  WHEN listings <= 5 THEN '3–5'
  WHEN listings <= 10 THEN '6–10'
  ELSE '11+'
END`;

/**
 * CTEs for one month's listings with calendar data. `h` has the listings and
 * revenue of each host or co-host, so a listing counts for everyone who runs
 * it; `largest` has each listing once, with how many the largest of them runs.
 */
const hostsSql = (month: string, col: string, where = 'true') => `
  g AS (
    SELECT manager, name, listing_id, coalesce(m.${col}, 0) AS revenue
    FROM est_listing_months m
    JOIN est_listings l USING (listing_id)
    JOIN est_listing_managers USING (listing_id)
    WHERE m.month = DATE '${month}' AND ${where}
  ),
  h AS (
    SELECT manager, any_value(name) AS name, count(*) AS listings, sum(revenue) AS revenue
    FROM g GROUP BY manager
  ),
  largest AS (
    SELECT listing_id, any_value(g.revenue) AS revenue, max(h.listings) AS listings
    FROM g JOIN h USING (manager) GROUP BY listing_id
  )
`;

type Top = 'sizes' | 'top' | 'host';
interface VisualState {
  top: Top;
  month: string;
}

export const HostRevenue: FC = () => {
  const { meta } = useStory();
  const focus = meta?.focusMonthSql ?? '';
  const [hostId, setHostId] = useState<string | null>(null);

  const { row: s } = useRow<{
    hosts: number;
    singleShareHosts: number;
    singleShareRevenue: number;
    bigShareHosts: number;
    bigShareRevenue: number;
    topHostId: string;
    topHostName: string;
    topHostListings: number;
    topHostRevenue: number;
  }>(
    `WITH ${hostsSql(focus, 'revenue')},
     r AS (
       SELECT sum(revenue) FILTER (WHERE listings = 1) / sum(revenue) AS single,
              sum(revenue) FILTER (WHERE listings >= 6) / sum(revenue) AS big
       FROM largest
     )
     SELECT
       count(*)::INT AS hosts,
       count(*) FILTER (WHERE listings = 1) / count(*) AS "singleShareHosts",
       (SELECT single FROM r) AS "singleShareRevenue",
       count(*) FILTER (WHERE listings >= 6) / count(*) AS "bigShareHosts",
       (SELECT big FROM r) AS "bigShareRevenue",
       arg_max(manager, revenue) AS "topHostId",
       arg_max(coalesce(name, '(unnamed)'), revenue) AS "topHostName",
       arg_max(listings, revenue)::INT AS "topHostListings",
       max(revenue) AS "topHostRevenue"
     FROM h`,
    { enabled: !!focus },
  );

  return (
    <Chapter
      id="q2"
      title="Who runs them, and how much do they make?"
      lede={
        <>
          Every listing is run by a host, the Airbnb account behind it, and often by co-hosts too. Either might be
          a homeowner renting out one place, or a management company running dozens for different owners. We count
          a listing for each of them, and only listings in Anchorage, so hosts with listings elsewhere are bigger
          than they look here.
        </>
      }
      steps={[
        <>
          Of <N>{int(s?.hosts)}</N> hosts and co-hosts, <N>{pct1(s?.singleShareHosts)}</N> run just one listing.
          Listings run only by them earned <N>{pct1(s?.singleShareRevenue)}</N> of the money.
        </>,
        <>
          Those with six or more listings are only <N>{pct1(s?.bigShareHosts)}</N> of them, but the listings they
          run earned <N>{pct1(s?.bigShareRevenue)}</N> of the money. Drag across the <em>host's listings</em> column at the top of
          the table to see where the biggest operations are.
          <Caveat>There is no official line between a hobby and a business; compare the groups yourself.</Caveat>
        </>,
        <>
          The hosts and co-hosts whose listings earned the most. The top one, <N>{s?.topHostName}</N>, ran{' '}
          <N>{int(s?.topHostListings)}</N> listings that earned about <N>{money(s?.topHostRevenue)}</N> in the month,
          some of it owed to the owners. Click a row to see that host month by month.
        </>,
        <>What one host's listings earned month by month. Faded months haven't happened yet.</>,
      ]}
      visual={(step) => (
        <Visual step={step} focusMonth={focus} hostId={hostId ?? s?.topHostId ?? null} onPickHost={setHostId} />
      )}
    />
  );
};

const Visual: FC<{ step: number; focusMonth: string; hostId: string | null; onPickHost: (id: string) => void }> = ({
  step,
  focusMonth,
  hostId,
  onPickHost,
}) => {
  const months = useStartedMonths();
  const { state, update, exploring, reset } = useStepState<VisualState>(step, [
    { top: 'sizes', month: focusMonth },
    { top: 'sizes', month: focusMonth },
    { top: 'top', month: focusMonth },
    { top: 'host', month: focusMonth },
  ]);
  return (
    <XfProvider chapterId="q2" month={state.month}>
      <ChapterGrid
      exploring={exploring}
      onReset={reset}
      controls={
        <>
          <Segmented
            value={state.top}
            options={[
              { value: 'sizes', label: 'By size of host' },
              { value: 'top', label: 'Largest hosts' },
              { value: 'host', label: 'One host' },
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
        state.top === 'sizes' ? (
          <Sizes state={state} />
        ) : state.top === 'top' ? (
          <TopHosts
            state={state}
            onPick={(id) => {
              onPickHost(id);
              update({ top: 'host' });
            }}
          />
        ) : (
          <OneHost hostId={hostId} />
        )
      }
      caption="Hosts and co-hosts grouped by how many Anchorage listings they run. A listing and its earnings go to the group of whoever runs the most."
      side={<XfSide colorBy="host's listings" columns={TABLE_COLUMNS.host} />}
    />
  </XfProvider>
  );
};

const Sizes: FC<{ state: VisualState }> = ({ state }) => {
  const xf = useXf();
  const { model } = useStory();
  const { rows, isLoading, error } = useRows<{ size: string; hosts: number; listings: number; revenue: number }>(
    `WITH ${hostsSql(state.month, revenueCol(model), selectedListingsSql(xf, 'l'))},
     people AS (SELECT ${SIZE_BIN} AS size, min(listings) AS smallest, count(*) AS n FROM h GROUP BY size),
     run AS (SELECT ${SIZE_BIN} AS size, count(*) AS n, sum(revenue) AS revenue FROM largest GROUP BY size)
     SELECT size,
       people.n / sum(people.n) OVER () AS hosts,
       coalesce(run.n, 0) / sum(run.n) OVER () AS listings,
       coalesce(run.revenue, 0) / nullif(sum(run.revenue) OVER (), 0) AS revenue
     FROM people LEFT JOIN run USING (size) ORDER BY smallest`,
  );
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 8, bottom: 12, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="size" {...axisProps} label={{ value: 'Listings per host or co-host', position: 'insideBottom', offset: -6, fontSize: 11 }} />
          <YAxis {...axisProps} width={40} tickFormatter={(n: number) => pct1(n)} />
          <Tooltip {...tooltipProps} formatter={(n) => pct1(n as number)} />
          <Legend verticalAlign="top" height={20} iconSize={10} wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="hosts" name="Share of hosts and co-hosts" fill={CATEGORY[5]} isAnimationActive={false} />
          <Bar dataKey="listings" name="Share of listings" fill={CATEGORY[0]} isAnimationActive={false} />
          <Bar dataKey="revenue" name="Share of earnings" fill={COLOR.booked} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
};

const TopHosts: FC<{ state: VisualState; onPick: (id: string) => void }> = ({ state, onPick }) => {
  const xf = useXf();
  const { model } = useStory();
  const { rows, isLoading, error } = useRows<{ hostId: string; hostName: string; listings: number; revenue: number; share: number }>(
    `WITH ${hostsSql(state.month, revenueCol(model), selectedListingsSql(xf, 'l'))}
     SELECT manager AS "hostId", coalesce(name, '(unnamed)') AS "hostName", listings::INT AS listings, revenue,
       revenue / nullif((SELECT sum(revenue) FROM largest), 0) AS share
     FROM h
     ORDER BY revenue DESC LIMIT 40`,
  );
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <div className="h-full overflow-auto">
        <table className="w-full text-xs">
          <thead className="bg-card text-muted-foreground sticky top-0 text-left">
            <tr>
              <th className="py-1 pr-2 font-normal">#</th>
              <th className="py-1 pr-2 font-normal">Host (click for month by month)</th>
              <th className="py-1 pr-2 text-right font-normal">Listings</th>
              <th className="py-1 pr-2 text-right font-normal">Listings earned</th>
              <th className="py-1 text-right font-normal">Share of all</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.hostId} onClick={() => onPick(r.hostId)} className="hover:bg-muted cursor-pointer border-t">
                <td className="text-muted-foreground py-1 pr-2">{i + 1}</td>
                <td className="py-1 pr-2">
                  {r.hostName}{' '}
                  <a
                    href={`https://www.airbnb.com/users/${r.hostId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-muted-foreground underline"
                    onClick={(e) => e.stopPropagation()}
                  >
                    profile
                  </a>
                </td>
                <td className="py-1 pr-2 text-right tabular-nums">{r.listings}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{money(r.revenue)}</td>
                <td className="py-1 text-right tabular-nums">{pct1(r.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartBox>
  );
};

const OneHost: FC<{ hostId: string | null }> = ({ hostId }) => {
  const { model } = useStory();
  const col = revenueCol(model);
  const id = `'${(hostId ?? '').replaceAll("'", "''")}'`;
  const { row: info } = useRow<{ name: string | null }>(`SELECT any_value(name) AS name FROM est_listing_managers WHERE manager = ${id}`, {
    enabled: hostId != null,
  });
  const { rows, isLoading, error } = useRows<{ month: number; listingName: string; revenue: number; isPast: boolean }>(
    `WITH m AS (
       SELECT m.month, l.listing_id, l.name, coalesce(m.${col}, 0) AS revenue, m.is_past
       FROM est_listing_months m JOIN est_listings l USING (listing_id)
       WHERE l.listing_id IN (SELECT listing_id FROM est_listing_managers WHERE manager = ${id})
     ),
     top AS (SELECT listing_id FROM m GROUP BY listing_id ORDER BY sum(revenue) DESC LIMIT 7)
     SELECT month,
       CASE WHEN listing_id IN (SELECT listing_id FROM top) THEN name ELSE 'Other listings' END AS "listingName",
       sum(revenue) AS revenue, bool_and(is_past) AS "isPast"
     FROM m GROUP BY ALL ORDER BY month`,
    { enabled: hostId != null },
  );
  const { data, names } = useMemo(() => {
    const byMonth = new Map<number, Record<string, number | string>>();
    const names: string[] = [];
    for (const r of rows) {
      if (!names.includes(r.listingName)) names.push(r.listingName);
      const entry = byMonth.get(r.month) ?? { label: monthLabel(r.month) + (r.isPast ? '' : '*') };
      entry[r.listingName] = r.revenue;
      byMonth.set(r.month, entry);
    }
    return { data: [...byMonth.values()], names };
  }, [rows]);
  return (
    <ChartBox isLoading={isLoading} error={error}>
      <div className="flex h-full flex-col">
        <div className="truncate px-1 text-xs">
          <span className="font-medium">{info?.name ?? 'One host'}</span>
          <span className="text-muted-foreground"> · earnings by month · * booked so far</span>
        </div>
        <div className="min-h-0 flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} width={48} tickFormatter={(n: number) => money(n, true)} />
              <Tooltip {...tooltipProps} formatter={(n) => money(n as number)} />
              {names.map((name, i) => (
                <Bar key={name} dataKey={name} stackId="a" fill={CATEGORY[i % CATEGORY.length]} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </ChartBox>
  );
};
