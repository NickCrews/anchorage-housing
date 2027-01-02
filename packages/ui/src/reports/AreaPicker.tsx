import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo, type FC } from 'react';

import { ALL, LARGE_AREAS } from '../owners/figures';
import type { Query } from '../queries/database';
import { useQuery } from '../records/sql';
import { areasOf, REST, searchOf, type Area, type Areas, type AreaSearch } from './areas';
import { GroupPicker } from './GroupPicker';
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

/** What a new area is: the first of these not there yet. */
const NEXT = [REST, ALL, 'Downtown', 'Girdwood', 'Spenard', 'bowl'];

/** Areas to pick in one step, in place of the ones there are. */
const PRESETS: { name: string; areas: [string, ...string[]] }[] = [
  { name: 'Whole Muni', areas: [ALL] },
  { name: 'Anchorage Bowl, Eagle River and Girdwood', areas: ['bowl', 'eagle-river', 'Girdwood'] },
  { name: 'Neighborhoods', areas: [ALL, 'Downtown', 'Girdwood'] },
];

/** Picks the areas a report compares, the first being the one its text is about, and leads to the other reports on the same ones. */
export const AreaPicker: FC<{ page: AreaPage; areas: Areas; councils: string[] }> = ({ page, areas, councils }) => {
  const navigate = useNavigate();
  const ids = [areas.here.id, ...areas.others.map((a) => a.id)];
  const go = ([area = ALL, ...vs]: string[]) => void navigate({ to: page, search: searchOf(area, vs), replace: true, resetScroll: false });
  const large = LARGE_AREAS.map((a) => ({ value: a.id, label: a.label }));
  const isKnown = (id: string) => LARGE_AREAS.some((a) => a.id === id) || councils.includes(id) || (id === REST && ids[0] !== ALL);
  /** Those an area can change to: itself, and those not there yet. */
  const optionsFor = (i: number) => {
    const free = (o: { value: string }) => o.value === ids[i] || !ids.includes(o.value);
    return [
      { heading: '', options: [...(i > 0 && ids[0] !== ALL ? [{ value: REST, label: 'Rest of the Muni' }] : []), ...large].filter(free) },
      { heading: 'Neighborhoods (community councils)', options: councils.map((c) => ({ value: c, label: c })).filter(free) },
    ];
  };
  /** The rest of the Muni is the rest of it without the first area, so it can't be first, or stand beside all of it. */
  const isRemovable = (i: number) => ids.length > 1 && (i > 0 || ids[1] !== REST);
  const change = (i: number, id: string) => {
    const next = ids.with(i, id).filter((other) => !(id === ALL && i === 0 && other === REST));
    // The first area chosen in place of the whole Muni alone is set beside the rest of it.
    go(ids.length === 1 && ids[0] === ALL ? [id, REST] : next);
  };
  const added = NEXT.find((id) => !ids.includes(id) && isKnown(id)) ?? councils.find((c) => !ids.includes(c));
  return (
    <GroupPicker
      groups={[areas.here, ...areas.others].map(({ id, label }, i) => ({
        label,
        choices: [{ name: 'Where', value: id, options: optionsFor(i), onChange: (to) => change(i, to) }],
        onRemove: isRemovable(i) ? () => go(ids.toSpliced(i, 1)) : undefined,
      }))}
      onAdd={() => added && go([...ids, added])}
      presets={PRESETS.filter((p) => p.areas.every(isKnown)).map(({ name, areas }) => ({ name, onPick: () => go(areas) }))}
    >
      <nav aria-label="Reports on these areas" className="flex gap-3 sm:ml-auto">
        {PAGES.map((p) =>
          p.page === page ? (
            <b key={p.page} className="font-medium" aria-current="page">
              {p.name}
            </b>
          ) : (
            <Link key={p.page} to={p.page} search={searchOf(ids[0]!, ids.slice(1))} className="text-muted-foreground hover:text-foreground underline underline-offset-2">
              {p.name}
            </Link>
          ),
        )}
      </nav>
    </GroupPicker>
  );
};
