import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo, type FC } from 'react';

import { Select } from '../components/ui';
import { ALL, LARGE_AREAS } from '../owners/figures';
import type { Query } from '../queries/database';
import { useQuery } from '../records/sql';
import { areasOf, MOST_OTHERS, REST, searchOf, type Area, type Areas, type AreaSearch } from './areas';
import { SERIES_COLORS } from './colors';
import { HOUSING_REPORT_PAGE, OWNERSHIP_REPORT_PAGE, TAX_REPORT_PAGE } from './paths';

/** The reports on all housing, which share an area. */
export type AreaPage = typeof HOUSING_REPORT_PAGE | typeof OWNERSHIP_REPORT_PAGE | typeof TAX_REPORT_PAGE;

const PAGES: { page: AreaPage; name: string }[] = [
  { page: HOUSING_REPORT_PAGE, name: 'Housing' },
  { page: OWNERSHIP_REPORT_PAGE, name: 'Owners' },
  { page: TAX_REPORT_PAGE, name: 'Taxes' },
];

/** The rows of a query over the `stock_*` tables. The last ones stay while the next ones load. */
export function useStock<Row>(query: Query<Row> | null): { rows: Row[]; loading: boolean; error: string | null } {
  const { previous, loading, error } = useQuery(query);
  return { rows: previous as Row[], loading, error };
}

/**
 * The rows of a query for each of the areas compared.
 * It runs as many queries as there can be areas, since hooks can't be called in a loop of changing length.
 */
export function useStocks<Row>(areas: Areas, queryOf: (area: Area) => Query<Row>): { mine: Row[]; theirs: Row[][] } {
  const query = (i: number) => (areas.others[i] ? queryOf(areas.others[i]) : null);
  const mine = useStock(queryOf(areas.here)).rows;
  // While a query loads, its place may still hold the rows of an area that was there before.
  const theirs = [useStock(query(0)), useStock(query(1)), useStock(query(2))].map(({ rows, loading }) => (loading ? [] : rows));
  return { mine, theirs: areas.others.map((_, i) => theirs[i]!) };
}

/** The areas the link asks for, kept while they stay the same. */
export function useAreas(search: AreaSearch, councils: string[]): Areas {
  const { area, vs } = search;
  return useMemo(() => areasOf({ area, vs }, councils), [area, vs, councils]);
}

const REMOVE = 'remove';

/** Picks the area the report is about and those it is compared with, and leads to the other reports on the same ones. Each has the color it has in the charts. */
export const AreaPicker: FC<{ page: AreaPage; areas: Areas; councils: string[] }> = ({ page, areas, councils }) => {
  const navigate = useNavigate();
  const { here, others } = areas;
  const ids = others.map((a) => a.id);
  const go = (area: string, vs: string[]) => void navigate({ to: page, search: searchOf(area, vs), replace: true, resetScroll: false });
  const options = [...LARGE_AREAS.map((a) => ({ value: a.id, label: a.label })), ...councils.map((c) => ({ value: c, label: c }))];
  const comparable = [...(here.id === ALL ? [] : [{ value: REST, label: 'Rest of the Muni' }]), ...options.filter((o) => o.value !== here.id)];
  const free = comparable.filter((o) => !ids.includes(o.value));
  const swatch = (i: number) => <span className="size-2.5 shrink-0 rounded-sm" style={{ background: SERIES_COLORS[i] }} aria-hidden />;
  return (
    <div className="grid grid-cols-2 items-center gap-x-3 gap-y-1 pb-2 text-xs sm:flex sm:flex-wrap sm:text-sm [&_label]:min-w-0 [&_label]:flex-1 [&_select]:w-full sm:[&_select]:[field-sizing:content]">
      <span className="flex min-w-0 items-center gap-1.5">
        {others.length > 0 && swatch(0)}
        <Select
          name="Show"
          value={here.id}
          options={options}
          onChange={(area) => {
            const kept = ids.filter((id) => id !== area && !(id === REST && area === ALL));
            go(area, kept.length > 0 || (ids.length === 0 && here.id !== ALL) ? kept : [REST]);
          }}
        />
      </span>
      {others.map((other, i) => (
        <span key={other.id} className="flex min-w-0 items-center gap-1.5">
          {swatch(i + 1)}
          <Select name={`Compare with, ${i + 1}`} value={other.id} options={[{ value: REMOVE, label: 'Remove' }, other.id === REST ? { value: REST, label: other.label } : options.find((o) => o.value === other.id)!, ...free]} onChange={(id) => go(here.id, id === REMOVE ? ids.toSpliced(i, 1) : ids.with(i, id))} />
        </span>
      ))}
      {others.length < MOST_OTHERS && <Select name="Compare with another area" value="" options={[{ value: '', label: '+ Compare' }, ...free]} onChange={(id) => go(here.id, [...ids, id])} />}
      <nav aria-label="Reports on this area" className="col-span-full flex gap-3 sm:ml-auto">
        {PAGES.map((p) =>
          p.page === page ? (
            <b key={p.page} className="font-medium" aria-current="page">
              {p.name}
            </b>
          ) : (
            <Link key={p.page} to={p.page} search={searchOf(here.id, ids)} className="text-muted-foreground hover:text-foreground underline underline-offset-2">
              {p.name}
            </Link>
          ),
        )}
      </nav>
    </div>
  );
};
