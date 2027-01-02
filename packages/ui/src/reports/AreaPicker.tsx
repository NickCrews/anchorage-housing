import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo, type FC, type ReactNode } from 'react';

import { ALL, formatPick, KINDS, LARGE_AREAS, pick, REST, type Pick } from '../owners/figures';
import type { Query } from '../queries/database';
import { useQuery } from '../records/sql';
import { areasOf, besideRest, comparable, MOST_GROUPS, picksOf, searchOf, type Area, type Areas, type GroupsSearch } from './areas';
import { SERIES_COLORS } from './colors';
import {
  EARNINGS_REPORT_PAGE, ECONOMY_REPORT_PAGE, HOUSING_REPORT_PAGE, OWNERS_REPORT_PAGE, OWNERSHIP_REPORT_PAGE, REGISTRATIONS_REPORT_PAGE, RENT_REPORT_PAGE, RULES_REPORT_PAGE, TAX_REPORT_PAGE, WHERE_REPORT_PAGE,
} from './paths';

/** The reports on one subject. The picker leads from each to the others with the same groups. */
const SUBJECTS = [
  [
    { page: HOUSING_REPORT_PAGE, name: 'Housing' },
    { page: OWNERSHIP_REPORT_PAGE, name: 'Owners' },
    { page: TAX_REPORT_PAGE, name: 'Taxes' },
    { page: RENT_REPORT_PAGE, name: 'Rent' },
  ],
  [
    { page: WHERE_REPORT_PAGE, name: 'Where' },
    { page: OWNERS_REPORT_PAGE, name: 'Owners' },
    { page: EARNINGS_REPORT_PAGE, name: 'Earnings' },
    { page: ECONOMY_REPORT_PAGE, name: 'Economy' },
    { page: RULES_REPORT_PAGE, name: 'Rules' },
  ],
  [{ page: REGISTRATIONS_REPORT_PAGE, name: 'Registrations' }],
] as const;

/** The reports with a picker. */
export type AreaPage = (typeof SUBJECTS)[number][number]['page'];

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
export function useAreas({ groups }: GroupsSearch, councils?: string[]): Areas {
  return useMemo(() => areasOf(picksOf({ groups }, councils)), [groups, councils]);
}

/** The groups of areas with no kinds. */
export const picksIn = ({ here, others }: Areas): Pick[] => [here, ...others].map((a) => pick(a.id));

/** Changes the groups of a page, in its link. */
export function useSetPicks(page: AreaPage): (picks: Pick[]) => void {
  const navigate = useNavigate();
  return (picks) => void navigate({ to: page, search: searchOf(comparable(picks)), replace: true, resetScroll: false });
}

const selectClass = 'bg-background h-7 w-full min-w-0 rounded-md border px-1 sm:px-1.5';

/**
 * Picks the groups a report is about: an area, and those it is compared with. Each has the color it has in the charts.
 * With `hasKinds`, a group can also be one kind of listed dwelling there.
 */
export const AreaPicker: FC<{
  page: AreaPage;
  picks: Pick[];
  /** The neighborhoods to choose from. One that is picked already is there too. */
  councils: string[];
  hasKinds?: boolean;
  /** The most groups at once. 1 for a page that filters and doesn't compare. */
  most?: number;
  /** More ways to choose, after the groups. */
  children?: ReactNode;
}> = ({ page, picks, councils, hasKinds = false, most = MOST_GROUPS, children }) => {
  const go = useSetPicks(page);
  const shown = picks.slice(0, most);
  const first = shown[0]!;
  const choose = (i: number, area: string) => {
    const next = shown.with(i, { ...shown[i]!, area });
    // An area picked in place of the whole Muni is set beside the rest of it.
    if (most > 1 && shown.length === 1 && first.area === ALL && !hasKinds) go(besideRest(area));
    else go(next);
  };
  const taken = new Set(shown.map(formatPick));
  const areas = (current?: Pick) => {
    const isFree = (area: string) => hasKinds || area === current?.area || !taken.has(area);
    const offered = [...new Set([...councils, ...(current && current.area !== REST && !LARGE_AREAS.some((a) => a.id === current.area) ? [current.area] : [])])].sort((a, b) => a.localeCompare(b));
    return (
      <>
        {[...(current !== first && first.area !== ALL ? [{ id: REST, label: 'Rest of the Muni' }] : []), ...LARGE_AREAS].filter((a) => isFree(a.id)).map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
        <optgroup label="Neighborhoods">
          {offered.filter(isFree).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </optgroup>
      </>
    );
  };
  const reports = SUBJECTS.find((s) => s.some((r) => r.page === page))!;
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1 pb-2 text-xs sm:text-sm">
      <div className="grid w-full grid-cols-2 items-start gap-x-3 gap-y-1 sm:flex sm:w-auto sm:flex-wrap">
        {shown.map((value, i) => (
          <fieldset key={i} className="flex min-w-0 items-start gap-1.5 sm:max-w-56">
            <legend className="sr-only">{i === 0 ? 'Show' : `Compare with, ${i}`}</legend>
            {shown.length > 1 && <span className="mt-2 size-2.5 shrink-0 rounded-sm" style={{ background: SERIES_COLORS[i] }} aria-hidden />}
            <span className="min-w-0 flex-1 space-y-1">
              <select aria-label="Where" className={`${selectClass} font-medium`} value={value.area} onChange={(e) => choose(i, e.target.value)}>
                {areas(value)}
              </select>
              {hasKinds && (
                <select aria-label="Which dwellings" className={selectClass} value={value.kind} onChange={(e) => go(shown.with(i, { ...value, kind: e.target.value }))}>
                  {KINDS.map(({ group, kinds }) => {
                    const options = kinds.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.label}
                      </option>
                    ));
                    return group ? (
                      <optgroup key={group} label={group}>
                        {options}
                      </optgroup>
                    ) : (
                      options
                    );
                  })}
                </select>
              )}
            </span>
            {shown.length > 1 && (
              <button type="button" aria-label={`Remove group ${i + 1}`} title="Remove" onClick={() => go(shown.toSpliced(i, 1))} className="text-muted-foreground hover:text-foreground h-7 shrink-0 px-1 text-base leading-none">
                ×
              </button>
            )}
          </fieldset>
        ))}
        {shown.length < most && (
          <select aria-label="Compare with another area" className={`${selectClass} sm:w-auto`} value="" onChange={(e) => go([...shown, pick(e.target.value)])}>
            <option value="" disabled>
              + Compare
            </option>
            {areas()}
          </select>
        )}
      </div>
      {children}
      {reports.length > 1 && (
        <nav aria-label="Reports on the same groups" className="flex flex-wrap gap-x-2 self-center sm:ml-auto sm:gap-x-3 sm:h-7 sm:items-center">
          {reports.map((r) =>
            r.page === page ? (
              <b key={r.page} className="font-medium" aria-current="page">
                {r.name}
              </b>
            ) : (
              <Link key={r.page} to={r.page} search={searchOf(shown)} className="text-muted-foreground hover:text-foreground underline underline-offset-2">
                {r.name}
              </Link>
            ),
          )}
        </nav>
      )}
    </div>
  );
};
