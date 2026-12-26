import { distance, PROBLEM, title, type Case } from '@anchorage-housing/registration-problems/problems';
import { PIN_OFFSET_METERS } from '@anchorage-housing/registration-problems/sql';
import { candidates, CONFIDENCE, facts, story, unrelated, type Candidate, type Confidence } from '@anchorage-housing/registration-problems/story';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@sqlrooms/ui';
import { useCallback, useEffect, type FC, type ReactNode } from 'react';
import { RecordBadge } from '../../records/Badge';
import { clearHovered, setHovered } from '../../workspace/hover';
import { CaseMap } from './CaseMap';
import { caseHash, focusDialog, Out, ProblemTag, returnFocus } from './parts';

/** How far the open case is scrolled, kept while a record opened from it takes its place. */
let scrolled = { id: '', top: 0 };

/** One case: what probably happened, the registrations it could be, and the records that say so. */
export const CaseDialog: FC<{ c: Case; onClose: () => void }> = ({ c, onClose }) => {
  const { meaning, explanations, next } = PROBLEM[c.problem];
  const { confidence, text } = story(c);
  // A callback, since the dialog's contents are mounted after its own effects run.
  const restoreScroll = useCallback(
    (body: HTMLDivElement | null) => {
      if (body && scrolled.id === c.listing_id) body.scrollTop = scrolled.top;
    },
    [c.listing_id],
  );
  const close = () => {
    scrolled = { id: '', top: 0 };
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        onOpenAutoFocus={focusDialog}
        onCloseAutoFocus={(e) => returnFocus(e, caseHash(c.listing_id))}
        className="flex max-h-[calc(100dvh-3rem)] w-[min(50rem,calc(100vw-1.5rem))] max-w-none flex-col gap-0 rounded-lg p-0 outline-none"
      >
        <header className="flex gap-4 border-b px-5 py-3.5 pr-12">
          <div className="min-w-0 flex-1 space-y-1.5">
            <ProblemTag problem={c.problem} />
            <DialogTitle className="leading-snug break-words">{title(c.listing_name)}</DialogTitle>
            <DialogDescription>{meaning}</DialogDescription>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {c.host_id && (
                <span className="flex items-center gap-1.5">
                  Hosted by <RecordBadge type="host" id={c.host_id} label={title(c.host_name)} />
                </span>
              )}
              {c.listing_url && <Out href={c.listing_url}>See it on Airbnb</Out>}
            </div>
          </div>
          {c.photo_url && (
            <img
              src={`${c.photo_url}?im_w=480`}
              alt=""
              onError={(e) => (e.currentTarget.hidden = true)}
              className="bg-muted hidden h-24 w-32 shrink-0 rounded object-cover sm:block"
            />
          )}
        </header>
        <div
          ref={restoreScroll}
          onScroll={(e) => (scrolled = { id: c.listing_id, top: e.currentTarget.scrollTop })}
          className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4 text-sm leading-relaxed"
        >
          <Section title="What probably happened" aside={<Sure confidence={confidence} />}>
            <p className="text-base leading-relaxed break-words">{text}</p>
            {confidence === 'unknown' && (
              <p>
                <strong>What may explain it:</strong> {explanations}
              </p>
            )}
          </Section>
          <CaseMap key={c.listing_id} c={c} />
          <Nearby c={c} />
          <Section title="How we know">
            <dl className="space-y-2">
              {facts(c).map((fact) => (
                <div key={fact.title} className="sm:flex sm:gap-3">
                  <dt className="text-muted-foreground shrink-0 sm:w-36">{fact.title}</dt>
                  <dd className="min-w-0 break-words">
                    {fact.text}
                    {fact.registration && (
                      <>
                        {' '}
                        <Out href={fact.registration.url}>See it on the Muni's site</Out>
                      </>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
          <div className="bg-muted space-y-2 rounded-md px-4 py-3">
            <p>
              <strong>What would settle it:</strong> {next}
            </p>
            <p>This page can be wrong, and being on it does not mean the host broke a rule.</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const Section: FC<{ title: string; aside?: ReactNode; children: ReactNode }> = ({ title: heading, aside, children }) => (
  <section className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="font-semibold">{heading}</h3>
      {aside}
    </div>
    {children}
  </section>
);

const SURE_CLASS: Record<Confidence, string> = {
  likely: 'bg-green-100 text-green-900',
  possible: 'bg-amber-100 text-amber-900',
  unknown: 'bg-slate-200 text-slate-800',
};
const Sure: FC<{ confidence: Confidence }> = ({ confidence }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SURE_CLASS[confidence]}`}>{CONFIDENCE[confidence]}</span>
);

/** The registrations near the listing that may be its own, the likeliest first. */
const Nearby: FC<{ c: Case }> = ({ c }) => {
  useEffect(() => () => clearHovered('table'), []);
  const found = candidates(c);
  const rest = unrelated(c);
  return (
    <Section title="Registrations nearby that could be this rental's">
      {found.length > 0 ? (
        <ul className="space-y-2">
          {found.map((candidate) => (
            <CandidateItem key={candidate.registrations[0]!.registration_id} candidate={candidate} exact={c.listing_pin_is_exact} />
          ))}
        </ul>
      ) : (
        <p>We found none.</p>
      )}
      {rest && <p className="text-muted-foreground">{rest}</p>}
    </Section>
  );
};

const CandidateItem: FC<{ candidate: Candidate; exact: boolean }> = ({ candidate: { registrations, best, place, shown, reasons }, exact }) => {
  const [first] = registrations;
  const { registration_id, business_name, distance_m, lng, lat, free } = first!;
  return (
    <li
      className={`space-y-1.5 rounded-md border px-4 py-3 ${best ? 'border-green-700 bg-green-50' : 'hover:bg-muted'} ${free ? '' : 'text-muted-foreground'}`}
      onMouseEnter={() => setHovered({ on: 'table', type: 'registration', id: registration_id, place: { lng, lat } })}
      onMouseLeave={() => clearHovered('table')}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-foreground font-semibold">{place}</span>
        {registrations.length > 1 && <span>{registrations.length} registrations</span>}
        {best && <span className="rounded-full bg-green-700 px-2 py-0.5 text-xs font-medium text-white">Most likely</span>}
        <span className="text-muted-foreground text-xs sm:ml-auto">
          {!exact && distance_m <= PIN_OFFSET_METERS ? 'Within the area Airbnb shows' : `${distance(distance_m)} away`}
        </span>
      </div>
      <p className="break-words">
        {business_name && <>Registered to “{title(business_name)}”. </>}
        {shown}
      </p>
      <p className="text-foreground break-words">
        <strong>Why it may be this rental's:</strong> {reasons.map((reason) => `${reason}.`).join(' ')}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {registrations.map((r) => (
          <span key={r.registration_id} className="tabular-nums">
            {r.license_url ? <Out href={r.license_url}>{r.registration_id}</Out> : r.registration_id}
          </span>
        ))}
      </div>
    </li>
  );
};
