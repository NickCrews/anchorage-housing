import { LEFT_OUT } from '@anchorage-housing/registration-problems/problems';
import { SHORT_TERM_NIGHTS } from '@anchorage-housing/registration-problems/sql';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@sqlrooms/ui';
import type { FC, ReactNode } from 'react';
import { int, longDate } from '../../format';
import { MethodLink } from '../../methods/MethodLink';
import { CONTACT_EMAIL } from '../../site/links';
import type { Checked } from './cases';
import { ABOUT, focusDialog, kindsOf, Out, ProblemTag, returnFocus } from './parts';

const PROGRAM_URL = 'https://www.muni.org/Departments/Assembly/Clerk/Licensing/Pages/Short-Term-Rental-Registration-Program.aspx';
const LICENSING_EMAIL = 'MuniLicenses@anchorageak.gov';
const LICENSING_PHONE = '907-343-4311';

/** What the page is, the kinds of problem and how each is found, for a reader who knows nothing of the rules. */
export const AboutDialog: FC<{ checked: Checked | null; onClose: () => void }> = ({ checked, onClose }) => (
  <Dialog open onOpenChange={(open) => !open && onClose()}>
    <DialogContent
      onOpenAutoFocus={focusDialog}
      onCloseAutoFocus={(e) => returnFocus(e, ABOUT)}
      className="flex max-h-[calc(100dvh-3rem)] w-[min(44rem,calc(100vw-1.5rem))] max-w-none flex-col gap-0 rounded-lg p-0 outline-none"
    >
      <header className="border-b px-5 py-3.5 pr-12">
        <DialogTitle>What this page shows, and how we found it</DialogTitle>
        <DialogDescription className="mt-1.5">Being listed here does not mean a host broke a rule. Only the Muni decides that.</DialogDescription>
      </header>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4 text-sm leading-relaxed">
        <Section title="The rule">
          <p>
            In Anchorage, a dwelling or room rented for stays of under {SHORT_TERM_NIGHTS} days must be{' '}
            <Out href={PROGRAM_URL}>registered with the Municipality</Out> (“the Muni”). Each registration has a number, such as
            STR20260001 (STR stands for short-term rental), and the listing must show it. Hotels, hostels and similar lodging generally
            don't register, and can say “Exempt” instead.
          </p>
        </Section>
        <Section title="How we check">
          <p>
            Every day we read {checked ? `all ${int(checked.summary.active)}` : 'all the'} Airbnb listings in Anchorage, and the
            registrations the Muni publishes. We look up the number each listing shows, and compare the registered address with where
            Airbnb's map shows the rental. This page has the listings that don't match, where the records don't explain it.
          </p>
          <p>
            When the number seems wrong, we look for the right one: registrations close by that no listing shows, under the same
            business, the host's name or the listing's name.
          </p>
          {checked && checked.summary.listing_date !== null && checked.summary.license_date !== null && (
            <p className="text-muted-foreground">
              Listings as of {longDate(checked.summary.listing_date)}, registrations as of {longDate(checked.summary.license_date)}.
            </p>
          )}
        </Section>
        {checked && <Kinds checked={checked} />}
        {checked && <LeftOut checked={checked} />}
        <Section title="What can go wrong">
          <p>
            Airbnb's map and the Muni's addresses can be wrong. So can our guesses at what happened, which a computer makes from public
            records. We read only Airbnb, so
            rentals on other sites are not here, and this says little about whether those are registered: see{' '}
            <MethodLink method="coverage">what we miss</MethodLink>.
          </p>
        </Section>
        <Section title="Is one of these yours?">
          <p>
            If the number on your listing is wrong, correct it on Airbnb. If your registration is wrong or missing, contact the Muni's
            licensing office at <Mail to={LICENSING_EMAIL} /> or {LICENSING_PHONE}. If our data is wrong, tell us at{' '}
            <Mail to={CONTACT_EMAIL} />.
          </p>
          <p>Everyone else: please don't contact hosts because of this page.</p>
        </Section>
      </div>
    </DialogContent>
  </Dialog>
);

const Section: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="space-y-2">
    <h3 className="font-semibold">{title}</h3>
    {children}
  </section>
);

const Mail: FC<{ to: string }> = ({ to }) => (
  <a href={`mailto:${to}`} className="text-primary underline">
    {to}
  </a>
);

const Kinds: FC<{ checked: Checked }> = ({ checked }) => (
  <Section title="What we found">
    <ul className="space-y-4">
      {kindsOf(checked.cases).map((p) => (
        <li key={p.key} className="space-y-1 rounded-md border px-4 py-3">
          <p className="flex items-center gap-2">
            <ProblemTag problem={p.key} />
            <span className="text-muted-foreground text-xs">
              {int(p.count)} {p.count === 1 ? 'listing' : 'listings'}
            </span>
          </p>
          <p>{p.meaning}</p>
          <p>
            <strong>How we find these:</strong> {p.found}
          </p>
          <p>
            <strong>What may explain it:</strong> {p.explanations}
          </p>
        </li>
      ))}
    </ul>
  </Section>
);

const LeftOut: FC<{ checked: Checked }> = ({ checked: { leftOut } }) => {
  const shown = LEFT_OUT.flatMap(({ reason, what }) => {
    const n = leftOut.find((o) => o.reason === reason)?.listings ?? 0;
    return n > 0 ? [{ reason, what, n }] : [];
  });
  return (
    <Section title="What we leave out">
      <p>
        Another {int(shown.reduce((sum, { n }) => sum + n, 0))} listings don't plainly match a registration, but the records explain it
        or can't settle it, so they are not here.
      </p>
      <details>
        <summary className="text-primary cursor-pointer">The reasons</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {shown.map(({ reason, what, n }) => (
            <li key={reason}>
              <b>{int(n)}</b> {what}
            </li>
          ))}
        </ul>
      </details>
    </Section>
  );
};
