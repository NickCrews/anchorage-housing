import { useLocation } from '@tanstack/react-router';
import { boundsOf } from '@anchorage-housing/registration-problems/places';
import { title, type Case } from '@anchorage-housing/registration-problems/problems';
import { PIN_OFFSET_METERS, type Problem } from '@anchorage-housing/registration-problems/sql';
import { brief } from '@anchorage-housing/registration-problems/story';
import { useEffect, useMemo, useState, type FC } from 'react';
import { Loading } from '../../components/Loading';
import { int } from '../../format';
import { pushHash, useRoute } from '../../records/route';
import { SiteHeader } from '../../site/SiteHeader';
import { clearHovered, setHovered } from '../../workspace/hover';
import { LayerMap } from '../../workspace/LayerMap';
import { css } from '../../workspace/palette';
import { REGISTRATIONS_REPORT_PAGE } from '../paths';
import { REPORTS } from '../reports';
import { AboutDialog } from './AboutDialog';
import { CaseDialog } from './CaseDialog';
import { useChecked } from './cases';
import { ABOUT, caseHash, kindsOf, layerOf, problemColor, ProblemTag } from './parts';

const REPORT = REPORTS.find((r) => r.page === REGISTRATIONS_REPORT_PAGE)!;
const openCase = (id: string) => pushHash(caseHash(id));
const close = () => pushHash('');

/**
 * The listings whose registration needs checking, in a table and on a map.
 * The hash says which dialog is open: `#case-<listing id>` or `#about`.
 */
export const RegistrationsPage: FC = () => {
  const { checked, error } = useChecked();
  const hash = useLocation({ select: (l) => l.hash });
  // A record opened from a case takes its place, and closing the record returns to the case.
  const covered = useRoute().open.length > 0;
  const opened = checked?.cases.find((c) => hash === caseHash(c.listing_id));
  return (
    <main className="bg-background flex h-full w-full flex-col">
      <SiteHeader />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-2 lg:flex-nowrap lg:px-8">
        <h1 className="shrink-0 text-lg font-semibold tracking-tight">{REPORT.title}</h1>
        <p className="text-muted-foreground text-sm">{REPORT.summary} There may be a good reason, so please don't contact hosts about it.</p>
        <button type="button" data-opens={ABOUT} className="hover:bg-muted shrink-0 rounded-md border px-2.5 py-1 text-sm lg:ml-auto" onClick={() => pushHash(ABOUT)}>
          About this page
        </button>
      </div>
      {checked && hash.startsWith(caseHash('')) && !opened && (
        <p className="bg-muted border-b px-4 py-2 text-sm lg:px-8">
          The listing in this link isn't on this page now. Its registration may match now, or it may no longer be on Airbnb.
        </p>
      )}
      {error ? (
        <pre className="text-destructive p-4 text-xs whitespace-pre-wrap">{error}</pre>
      ) : checked ? (
        <Cases cases={checked.cases} />
      ) : (
        <Loading message="Comparing listings with registrations" />
      )}
      {!covered && hash === ABOUT && <AboutDialog checked={checked} onClose={close} />}
      {!covered && opened && <CaseDialog c={opened} onClose={close} />}
    </main>
  );
};

const Cases: FC<{ cases: Case[] }> = ({ cases }) => {
  const [only, setOnly] = useState<Problem | null>(null);
  const kinds = useMemo(() => kindsOf(cases), [cases]);
  const layers = useMemo(
    () =>
      kinds
        .filter((p) => only === null || p.key === only)
        .map((p) =>
          layerOf(
            p.label,
            cases.filter((c) => c.problem === p.key).map((c) => ({ id: c.listing_id, label: title(c.listing_name), lng: c.listing_lng, lat: c.listing_lat })),
            { color: problemColor(p.key), size: 7 },
            'listing',
          ),
        ),
    [cases, kinds, only],
  );
  const fit = useMemo(() => boundsOf(cases.map((c) => ({ id: c.listing_id, label: '', lng: c.listing_lng, lat: c.listing_lat })), PIN_OFFSET_METERS), [cases]);
  useEffect(() => () => clearHovered('table'), []);
  if (cases.length === 0) return <p className="p-8 text-sm">Every listing matches the Municipality's records, or the records explain why not.</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row-reverse lg:overflow-visible">
      <div className="relative h-64 shrink-0 border-b lg:h-auto lg:flex-1 lg:border-b-0 lg:border-l">
        <LayerMap layers={layers} fit={fit} legend={false} onPick={openCase} />
      </div>
      <div className="flex shrink-0 flex-col lg:min-h-0 lg:max-w-2xl lg:flex-1 lg:shrink">
        <div className="flex flex-wrap gap-1.5 border-b px-4 py-2.5 text-xs lg:pl-8" role="group" aria-label="Show">
          <Chip on={only === null} label="All" count={cases.length} onClick={() => setOnly(null)} />
          {kinds.map((p) => (
            <Chip key={p.key} on={only === p.key} label={p.label} count={p.count} color={css(problemColor(p.key))} onClick={() => setOnly(only === p.key ? null : p.key)} />
          ))}
        </div>
        <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="bg-muted sticky top-0 text-xs">
              <tr>
                <th className="px-4 py-2 font-medium lg:pl-8">Airbnb listing</th>
                <th className="px-4 py-2 font-medium">What doesn't match</th>
              </tr>
            </thead>
            <tbody>
              {cases
                .filter((c) => only === null || c.problem === only)
                .map((c) => (
                  <Row key={c.listing_id} c={c} />
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

const Chip: FC<{ on: boolean; label: string; count: number; color?: string; onClick: () => void }> = ({ on, label, count, color, onClick }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${on ? 'border-foreground bg-muted font-medium' : 'hover:bg-muted'}`}
  >
    {color && <span className="size-2.5 rounded-full" style={{ background: color }} />}
    {label} <span className="text-muted-foreground tabular-nums">{int(count)}</span>
  </button>
);

const Row: FC<{ c: Case }> = ({ c }) => (
  <tr
    className="cursor-pointer border-b align-top hover:bg-blue-50"
    onClick={() => openCase(c.listing_id)}
    onMouseEnter={() => setHovered({ on: 'table', type: 'listing', id: c.listing_id, place: { lng: c.listing_lng, lat: c.listing_lat } })}
    onMouseLeave={() => clearHovered('table')}
  >
    <td className="px-4 py-2.5 lg:pl-8">
      <button type="button" data-opens={caseHash(c.listing_id)} className="text-left font-medium break-words hover:underline">
        {title(c.listing_name)}
      </button>
      <div className="text-muted-foreground text-xs">{title(c.host_name)}</div>
    </td>
    <td className="px-4 py-2.5">
      <ProblemTag problem={c.problem} />
      <div className="text-muted-foreground mt-1 text-xs">{brief(c)}</div>
    </td>
  </tr>
);
