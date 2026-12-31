import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo, type FC } from 'react';

import { Select } from '../components/ui';
import { ALL, LARGE_AREAS } from '../owners/figures';
import type { Query } from '../queries/database';
import { useQuery } from '../records/sql';
import { areasOf, NONE, REST, searchOf, type Areas, type AreaSearch } from './areas';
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
  const { previous, loading, error } = useQuery(query, 'stock');
  return { rows: previous as Row[], loading, error };
}

/** The areas the link asks for, kept while they stay the same. */
export function useAreas(search: AreaSearch, councils: string[]): Areas {
  const { area, vs } = search;
  return useMemo(() => areasOf({ area, vs }, councils), [area, vs, councils]);
}

/** Picks the area the report is about and the one it is compared with, and leads to the other reports on the same one. */
export const AreaPicker: FC<{ page: AreaPage; areas: Areas; councils: string[] }> = ({ page, areas, councils }) => {
  const navigate = useNavigate();
  const { here, there } = areas;
  const go = (search: AreaSearch) => void navigate({ to: page, search, replace: true, resetScroll: false });
  const options = [...LARGE_AREAS.map((a) => ({ value: a.id, label: a.label })), ...councils.map((c) => ({ value: c, label: c }))];
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pb-2 text-sm">
      <Select label="Show" value={here.id} options={options} onChange={(area) => go(searchOf(area, there?.id ?? (here.id === ALL ? REST : null)))} />
      <Select
        label="Compare with"
        value={there?.id ?? NONE}
        options={[{ value: NONE, label: 'Nothing' }, ...(here.id === ALL ? [] : [{ value: REST, label: 'Rest of the Muni' }]), ...options.filter((o) => o.value !== here.id)]}
        onChange={(vs) => go(searchOf(here.id, vs === NONE ? null : vs))}
      />
      <nav aria-label="Reports on this area" className="flex gap-3 sm:ml-auto">
        {PAGES.map((p) =>
          p.page === page ? (
            <b key={p.page} className="font-medium" aria-current="page">
              {p.name}
            </b>
          ) : (
            <Link key={p.page} to={p.page} search={searchOf(here.id, there?.id ?? null)} className="text-muted-foreground hover:text-foreground underline underline-offset-2">
              {p.name}
            </Link>
          ),
        )}
      </nav>
    </div>
  );
};
