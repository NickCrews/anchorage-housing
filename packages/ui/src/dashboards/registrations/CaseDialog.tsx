import { PROBLEM, title, walkthrough, type Case, type Step } from '@anchorage-housing/registration-problems/problems';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@sqlrooms/ui';
import type { FC } from 'react';
import { RecordBadge } from '../../records/Badge';
import { CaseMap } from './CaseMap';
import { Out, ProblemTag } from './parts';

/** One case: what the problem is, where its records are, and how it was found, step by step. */
export const CaseDialog: FC<{ c: Case; onClose: () => void }> = ({ c, onClose }) => {
  const { meaning, explanations, next } = PROBLEM[c.problem];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-3rem)] w-[min(46rem,calc(100vw-1.5rem))] max-w-none flex-col gap-0 rounded-lg p-0">
        <header className="space-y-1.5 border-b px-5 py-3.5 pr-12">
          <ProblemTag problem={c.problem} />
          <DialogTitle className="leading-snug">{title(c.listing_name)}</DialogTitle>
          <DialogDescription>{meaning}</DialogDescription>
        </header>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4 text-sm leading-relaxed">
          <CaseMap key={c.listing_id} c={c} />
          <ol className="space-y-5">
            {walkthrough(c).map((step, i) => (
              <StepItem key={step.title} step={step} number={i + 1} c={c} />
            ))}
          </ol>
          <div className="bg-muted space-y-2 rounded-md px-4 py-3">
            <p>
              <strong>What may explain it:</strong> {explanations}
            </p>
            <p>
              <strong>What would settle it:</strong> {next}
            </p>
            <p>This is a lead to check. It does not mean the host broke a rule.</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const StepItem: FC<{ step: Step; number: number; c: Case }> = ({ step, number, c }) => (
  <li className="flex gap-3">
    <span className="bg-foreground text-background mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold" aria-hidden>
      {number}
    </span>
    <div className="min-w-0 flex-1 space-y-1.5">
      <h3 className="font-semibold">{step.title}</h3>
      <p className="break-words">{step.text}</p>
      {step.listing && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <RecordBadge type="listing" id={c.listing_id} label={title(c.listing_name)} />
          {c.host_id && <RecordBadge type="host" id={c.host_id} label={title(c.host_name)} />}
          {c.listing_url && <Out href={c.listing_url}>See it on Airbnb</Out>}
        </div>
      )}
      {step.registrations?.map(({ id, url }) => (
        <div key={id} className="flex flex-wrap items-center gap-2 text-xs">
          <RecordBadge type="registration" id={id} />
          {url && <Out href={url}>See it on the Muni's site</Out>}
        </div>
      ))}
    </div>
    {step.listing && c.photo_url && (
      <img
        src={`${c.photo_url}?im_w=480`}
        alt=""
        onError={(e) => (e.currentTarget.hidden = true)}
        className="bg-muted h-20 w-28 shrink-0 rounded object-cover"
      />
    )}
  </li>
);
