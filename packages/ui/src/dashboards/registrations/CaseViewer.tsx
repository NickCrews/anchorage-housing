import { caseText, distance, PROBLEM_LABEL, PROBLEM_NEXT, title, type Case } from '@anchorage-housing/registration-problems/problems';
import { NEAR_METERS } from '@anchorage-housing/registration-problems/sql';
import { useEffect, type FC } from 'react';
import { useRoute } from '../../records/route';
import { clearHovered } from '../../workspace/hover';
import { CaseDiagram } from './CaseDiagram';
import { CaseMap } from './CaseMap';
import { ProblemTag, RegistrationLink } from './parts';

const BUTTON = 'hover:bg-muted rounded-md border px-2.5 py-1 whitespace-nowrap';
/** How many other registrations are listed; the map shows them all. */
const MAX_OTHERS = 8;

/** One case: what the records show, the records themselves, and where they are. The arrow keys step through the cases. */
export const CaseViewer: FC<{ cases: Case[]; index: number; onShow: (index: number) => void }> = ({ cases, index, onShow }) => {
  const c = cases[index]!;
  const step = (by: number) => onShow((index + by + cases.length) % cases.length);
  const covered = useRoute().open.length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (covered || e.metaKey || e.ctrlKey || e.altKey) return;
      // A focused map moves with the arrows, and a field moves its cursor.
      if ((e.target as HTMLElement).closest('input, select, textarea, canvas, [role=menu]')) return;
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  useEffect(() => () => clearHovered('table'), [c.listing_id]);

  const others = c.registrations_near_listing.filter((r) => r.reasons.length === 0);
  return (
    <div className="flex flex-col gap-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold">
          {index + 1} of {cases.length}: {title(c.listing_name)}
          <ProblemTag problem={c.problem} />
        </h3>
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
          <button type="button" className={BUTTON} onClick={() => step(-1)}>
            ← Previous
          </button>
          <select value={index} onChange={(e) => onShow(Number(e.target.value))} aria-label="Choose a listing" className="bg-background w-56 rounded-md border px-1.5 py-1">
            {cases.map((o, i) => (
              <option key={o.listing_id} value={i}>
                {i + 1}. {title(o.listing_name).slice(0, 48)} · {PROBLEM_LABEL[o.problem]}
              </option>
            ))}
          </select>
          <button type="button" className={BUTTON} onClick={() => step(1)}>
            Next →
          </button>
        </div>
      </div>
      <div className="bg-muted border-foreground space-y-2 border-l-4 px-4 py-3 break-words">
        <p>{caseText(c)}</p>
        <p>
          <strong>What would clear it up:</strong> {PROBLEM_NEXT[c.problem]}
        </p>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <CaseDiagram c={c} />
        <CaseMap c={c} />
      </div>
      {others.length > 0 && (
        <div className="text-xs">
          <h4 className="text-sm font-semibold">Other registrations within {distance(NEAR_METERS)}</h4>
          <p className="text-muted-foreground mt-1">Gray on the map. None matches the listing by name, though one may still cover it.</p>
          <ul className="mt-2 space-y-1.5">
            {others.slice(0, MAX_OTHERS).map((r) => (
              <li key={r.registration_id} className="flex flex-wrap items-center gap-x-2">
                <RegistrationLink id={r.registration_id} url={r.license_url} />
                {title(r.business_name)}
                <span className="text-muted-foreground">
                  {title(r.address)} · {distance(r.distance_m)}
                </span>
              </li>
            ))}
            {others.length > MAX_OTHERS && <li className="text-muted-foreground">and {others.length - MAX_OTHERS} more</li>}
          </ul>
        </div>
      )}
    </div>
  );
};
