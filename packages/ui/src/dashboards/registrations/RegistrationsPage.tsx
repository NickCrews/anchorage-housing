import { Link, useLocation } from '@tanstack/react-router';
import {
  caseText,
  distance,
  LEFT_OUT,
  parcelId,
  PROBLEMS,
  street,
  TEST_ORDER,
  type Case,
  type Problem,
} from '@anchorage-housing/registration-problems/problems';
import { FAR_METERS, NEAR_METERS, PIN_OFFSET_METERS, SHORT_TERM_NIGHTS } from '@anchorage-housing/registration-problems/sql';
import { useEffect, useRef, type FC, type ReactNode } from 'react';
import { Loading } from '../../components/Loading';
import { tabClass } from '../../components/tabs';
import { int, longDate } from '../../format';
import { replaceHash } from '../../records/route';
import { CONTACT_EMAIL, REPO_URL } from '../../site/links';
import { DashboardPage } from '../DashboardPage';
import { dashboardPage, DASHBOARDS, REGISTRATIONS_SLUG } from '../dashboards';
import { useChecked, type Checked } from './cases';
import { CaseTable } from './CaseTable';
import { CaseViewer } from './CaseViewer';
import { Out, ProblemTag } from './parts';

const DASHBOARD = DASHBOARDS.find((d) => d.slug === REGISTRATIONS_SLUG)!;
const PROGRAM_URL = 'https://www.muni.org/Departments/Assembly/Clerk/Licensing/Pages/Short-Term-Rental-Registration-Program.aspx';
const LICENSING_EMAIL = 'MuniLicenses@anchorageak.gov';
const LICENSING_PHONE = '907-343-4311';
const ANCWORKS_URL = 'https://www.muni.org/anchorageworks/CRM/ServiceRequest/ServiceRequestCategory';

const page = dashboardPage(REGISTRATIONS_SLUG);

const Tabs: FC<{ all?: boolean }> = ({ all = false }) => (
  <nav className="flex gap-4 text-sm">
    <Link to={page} className={tabClass(!all)} aria-current={all ? undefined : 'page'}>
      Listings to check
    </Link>
    <Link to={`${page}/all`} className={tabClass(all)} aria-current={all ? 'page' : undefined}>
      All listings and registrations
    </Link>
  </nav>
);

/** Every listing and registration, in the workspace. */
export const AllRegistrations: FC = () => <DashboardPage dashboard={DASHBOARD} tabs={<Tabs all />} />;

/**
 * Every active listing with a registration problem: the kinds of problem with
 * an example of each, a table of every case, each case beside its records and
 * map, and what was left out. Each case has a link, `#case-<listing id>`.
 */
export const RegistrationsToCheck: FC = () => {
  const { checked, error } = useChecked();
  return (
    <DashboardPage dashboard={DASHBOARD} tabs={<Tabs />}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-8 text-sm leading-relaxed lg:px-8">
          <Introduction checked={checked} />
          {error ? <pre className="text-destructive text-xs whitespace-pre-wrap">{error}</pre> : checked ? <Cases checked={checked} /> : <Loading message="Comparing listings with registrations" />}
        </div>
      </div>
    </DashboardPage>
  );
};

const Section: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="flex flex-col gap-3">
    <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
    {children}
  </section>
);

const Text: FC<{ children: ReactNode }> = ({ children }) => <p className="max-w-3xl">{children}</p>;

const Introduction: FC<{ checked: Checked | null }> = ({ checked }) => (
  <section className="flex flex-col gap-3">
    <h2 className="text-2xl font-semibold tracking-tight">Airbnb registrations to check</h2>
    {checked && (
      <p className="text-muted-foreground">
        {checked.summary.listing_date !== null && `Airbnb listings as of ${longDate(checked.summary.listing_date)}. `}
        {checked.summary.license_date !== null && `Registrations as of ${longDate(checked.summary.license_date)}.`}
      </p>
    )}
    <Text>
      In Anchorage, a home or a room offered for stays of under {SHORT_TERM_NIGHTS} days must be registered with the
      Municipality (the Muni). That includes bed and breakfasts and rooms in the owner's own home. Each registration gets an
      id, STR and eight digits, which must appear on the listing. Hotels, inns, hostels and similar lodging generally don't
      register, and their listings can say “Exempt” instead.
    </Text>
    <Text>This page compares every Anchorage Airbnb listing with the Muni's public registrations, and lists those that don't line up.</Text>
    <p className="max-w-3xl rounded border-l-4 border-amber-500 bg-amber-50 px-4 py-3 text-slate-900">
      <strong>Being listed here does not mean a host broke a rule.</strong> Each case is a question the public records leave
      open. Many have innocent explanations, and our data can be wrong. Only the Muni decides whether a rental complies.
    </p>
    {checked && <Tally checked={checked} />}
    <Text>
      <strong>Is one of these yours?</strong> If the id on your listing is wrong, correct it on Airbnb. If your registration is
      wrong or missing, contact the Muni's licensing office at <LicensingEmail /> or {LICENSING_PHONE}. If our data is wrong,{' '}
      <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary underline">
        email us
      </a>{' '}
      and we will correct it.
    </Text>
    <Text>
      <strong>Just looking?</strong> Pick a listing below to see its records. Please don't contact hosts because of this page.
    </Text>
  </section>
);

const LicensingEmail: FC = () => (
  <a href={`mailto:${LICENSING_EMAIL}`} className="text-primary underline">
    {LICENSING_EMAIL}
  </a>
);

const Tally: FC<{ checked: Checked }> = ({ checked: { summary, leftOut, cases } }) => {
  const items = [
    { n: summary.active, what: 'active Airbnb listings' },
    { n: summary.showing_id, what: 'show a registration id' },
    { n: leftOut.find((o) => o.reason === 'lodging')?.listings ?? 0, what: "appear to be in hotels, hostels and similar, which generally don't register" },
    { n: cases.length, what: `${cases.length === 1 ? 'listing' : 'listings'} to check, most of which show an id or say “Exempt”` },
  ];
  return (
    <dl className="my-2 grid max-w-4xl grid-cols-2 gap-3 md:grid-cols-4">
      {items.map(({ n, what }, i) => (
        <div key={what} className={`flex flex-col-reverse justify-end rounded-lg border px-3 py-2 ${i === items.length - 1 ? 'border-foreground' : ''}`}>
          <dt className="text-muted-foreground text-xs">{what}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{int(n)}</dd>
        </div>
      ))}
    </dl>
  );
};

/** The listing a link names: `#case-53815925`. */
const linkedCase = (hash: string) => /^#?case-(\d+)$/.exec(hash)?.[1] ?? null;

const Cases: FC<{ checked: Checked }> = ({ checked }) => {
  const { cases, summary } = checked;
  const linked = linkedCase(useLocation({ select: (l) => l.hash }));
  const found = cases.findIndex((c) => c.listing_id === linked);
  const index = Math.max(found, 0);
  const viewer = useRef<HTMLDivElement>(null);
  // A link to a case opens the page at it.
  const start = useRef(linked);
  useEffect(() => {
    if (start.current) viewer.current?.scrollIntoView();
  }, []);

  const show = (i: number) => replaceHash(`case-${cases[i]!.listing_id}`);
  const pick = (i: number) => {
    show(i);
    viewer.current?.scrollIntoView({ behavior: 'smooth' });
  };
  return (
    <>
      <Section title="What there is to check">
        <Kinds cases={cases} onPick={pick} />
      </Section>
      <Section title="Every listing to check">
        <CaseTable cases={cases} current={index} onPick={pick} listingDate={summary.listing_date} licenseDate={summary.license_date} />
      </Section>
      <div ref={viewer} className="scroll-mt-4">
        <Section title="One listing at a time">
          {linked && found < 0 && (
            <p className="text-muted-foreground">
              The listing this link names is not among those to check now. Its records may line up now, or it may no longer be on Airbnb.
            </p>
          )}
          {cases[index] && <CaseViewer cases={cases} index={index} onShow={show} />}
        </Section>
      </div>
      <LeftOutSection checked={checked} />
      <Method checked={checked} />
    </>
  );
};

/** A card per kind of case that has listings: its count, meaning, an example and what would settle it. */
const Kinds: FC<{ cases: Case[]; onPick: (index: number) => void }> = ({ cases, onPick }) => (
  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
    {PROBLEMS.map((p) => {
      const matching = cases.filter((c) => c.problem === p.key);
      const example = matching.find((c) => p.example && c.registration_id === p.example) ?? matching[0];
      if (!example) return null;
      return (
        <article key={p.key} className="flex flex-col gap-2.5 rounded-lg border p-4">
          <p className="text-muted-foreground">
            <b className="text-foreground text-2xl font-semibold tabular-nums">{int(matching.length)}</b> {matching.length === 1 ? 'listing' : 'listings'}
          </p>
          <h3>
            <ProblemTag problem={p.key} />
          </h3>
          <p>{p.meaning}</p>
          <p>
            <strong>What may explain it:</strong> {p.explanations}
          </p>
          <p className="bg-muted rounded p-3 break-words">
            <strong>Example:</strong> {caseText(example)}{' '}
            <button type="button" className="text-primary underline" onClick={() => onPick(cases.indexOf(example))}>
              See its records
            </button>
          </p>
          <p>
            <strong>What would clear it up:</strong> {p.next}
          </p>
          <details>
            <summary className="text-primary cursor-pointer">The exact test</summary>
            <p className="text-muted-foreground mt-1">{p.detection}</p>
          </details>
        </article>
      );
    })}
  </div>
);

const KIND_LABEL: Record<string, string> = { extended_stay: 'extended stay', roominghouse: 'rooming house', vacation_camp: 'vacation camp' };

/** The listings that don't plainly match a registration and are not cases, with the lodging they are in. */
const LeftOutSection: FC<{ checked: Checked }> = ({ checked: { leftOut, lodgings } }) => {
  const shown = LEFT_OUT.flatMap(({ reason, what }) => {
    const n = leftOut.find((o) => o.reason === reason)?.listings ?? 0;
    return n > 0 ? [{ reason, what, n }] : [];
  });
  const named = lodgings.filter((l) => l.lodging_name !== null);
  const unnamed = lodgings.filter((l) => l.lodging_name === null).reduce((n, l) => n + l.listings, 0);
  if (shown.length === 0) return null;
  return (
    <Section title="What we left out, and why">
      <Text>These listings also don't plainly match a registration. We leave them out because the records explain it, or can't settle it.</Text>
      <ul className="max-w-3xl list-disc space-y-1.5 pl-5">
        {shown.map(({ reason, what, n }) => (
          <li key={reason}>
            <b>{int(n)}</b> {what}
          </li>
        ))}
      </ul>
      {named.length > 0 && (
        <details>
          <summary className="text-primary cursor-pointer">
            The {named.length} hotels, hostels and similar we identified, with {int(named.reduce((n, l) => n + l.listings, 0))} of those listings
          </summary>
          <div className="mt-3 overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[48rem] text-left text-xs">
              <thead>
                <tr className="bg-muted border-b">
                  {['Lodging', 'Kind', 'Address', 'Property number (parcel)', 'Listings', 'How we know'].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {named.map((l) => (
                  <tr key={`${l.lodging_name} ${l.parcel_id}`} className="border-b align-top last:border-0">
                    <td className="px-3 py-2">{l.lodging_name}</td>
                    <td className="px-3 py-2">{KIND_LABEL[l.lodging_kind] ?? l.lodging_kind}</td>
                    <td className="px-3 py-2">{street(l.parcel_address)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{parcelId(l.parcel_id)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{int(l.listings)}</td>
                    <td className="px-3 py-2">{l.evidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-muted-foreground mt-2 max-w-3xl text-xs">
            These are our identifications, not the Muni's. We have not checked guest room counts, which the code uses to define hotels and inns.
            {unnamed > 0 && ` ${int(unnamed)} more ${unnamed === 1 ? 'listing is' : 'listings are'} typed as a hotel or hostel on Airbnb, which we have not confirmed.`}
          </p>
        </details>
      )}
    </Section>
  );
};

/** 'a, b, or c'. */
const orList = (items: string[]) => (items.length > 2 ? `${items.slice(0, -1).join(', ')}, or ${items.at(-1)}` : items.join(' or '));

/** How listings are compared. It explains only the kinds of case there are. */
const Method: FC<{ checked: Checked }> = ({ checked: { cases, summary } }) => {
  const present = new Set(cases.map((c) => c.problem));
  const has = (...kinds: Problem[]) => kinds.some((k) => present.has(k));
  const hasFar = has('wrong-id', 'second-place', 'not-at-address');
  const suggestsFor = [
    ...(has('no-id') ? ['no id'] : []),
    ...(has('doubtful-exemption') ? ['an exemption to confirm'] : []),
    ...(has('not-on-file') ? ['an id not on file'] : []),
  ];
  return (
    <Section title="Method">
      <Text>
        <strong>Sources.</strong> Listings, their registration ids and their map pins come from Airbnb's public search and listing
        pages, read daily. Registrations come from the Municipal Clerk's public license pages, and the Muni's geocoder places their
        addresses on the map.
      </Text>
      {hasFar && (
        <Text>
          <strong>Distance.</strong> We measure from each listing's map pin to its registered address. Airbnb offsets most pins by up
          to about {distance(PIN_OFFSET_METERS)} to hide the exact address. Of {int(summary.compared)} listings compared,{' '}
          {int(summary.within_200_m)} are within {distance(NEAR_METERS)}, {int(summary.from_200_to_500_m)} from there to{' '}
          {distance(FAR_METERS)}, and {int(summary.from_500_m_to_1_km + summary.over_1_km)} farther.
        </Text>
      )}
      <Text>
        <strong>Order.</strong> A listing that fits several kinds gets the first of these that applies:
      </Text>
      <ol className="list-decimal space-y-1 pl-6">
        {TEST_ORDER.filter((k) => has(k)).map((k) => (
          <li key={k}>
            <ProblemTag problem={k} />
          </li>
        ))}
      </ol>
      {(has('wrong-id') || suggestsFor.length > 0) && (
        <Text>
          <strong>Matching.</strong> Names match ignoring case, punctuation and words like "LLC". A listing's title matches when it
          starts like the business name. A matching street name or an id one digit off is supporting evidence only.
        </Text>
      )}
      {suggestsFor.length > 0 && (
        <Text>
          For listings with {orList(suggestsFor)}, the table's last column gives any registration within {distance(NEAR_METERS)} that
          matches by name.
        </Text>
      )}
      <Text>
        <strong>Limits.</strong> Airbnb pins and geocoded addresses can be wrong, and name matches need checking.{' '}
        {hasFar && "Some hosts show one registration on several listings, and the public records don't say which units it was meant to cover. "}
        We read only Airbnb, so rentals on other sites are not here.
      </Text>
      <Text>
        <strong>Questions and concerns.</strong> For questions about a registration or an exemption, contact the Muni's licensing
        office at <LicensingEmail /> or {LICENSING_PHONE}. This page alone is not a reason to file a complaint. For a separate concern
        about a rental, the Muni takes reports through <Out href={ANCWORKS_URL}>ANCWorks</Out> (choose "Other") or the Code Enforcement
        Hotline, 907-343-4141.
      </Text>
      <p className="text-muted-foreground max-w-3xl text-xs">
        Requirements are from the Municipal Clerk's <Out href={PROGRAM_URL}>Short Term Rental Registration Program</Out>. The code and
        data are on <Out href={REPO_URL}>GitHub</Out>.
      </p>
    </Section>
  );
};
