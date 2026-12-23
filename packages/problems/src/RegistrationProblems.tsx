import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { date, int, isoDate, pinLabel } from './format';
import { useRow, useRows } from './db';
import { caseText, classify, distance, placeNote, PROBLEM_LABEL, PROBLEM_NEXT, parcelId, registeredPlace, rented, rentedLabel, street, PROBLEMS, sortCases, title, type Case, type Problem } from './problems';
import {
  CASES_SQL,
  FAR_METERS,
  ID_LEEWAY,
  LEFT_OUT_SQL,
  LODGINGS_SQL,
  NEAR_METERS,
  PIN_OFFSET_METERS,
  SHORT_TERM_NIGHTS,
  STALE_PAGE_DAYS,
  SUMMARY_SQL,
  type CaseRow,
  type LeftOut,
  type LeftOutRow,
  type LodgingRow,
  type SummaryRow,
} from './sql';
import { CaseDiagram, HostLink } from './CaseDiagram';
import { highlighted, listingKey, parcelKey, regKey } from './keys';
import './problems.css';

const REPO_URL = 'https://github.com/NickCrews/anchorage-housing';
const CONTACT_EMAIL = 'nicholas.b.crews@gmail.com';
const PROGRAM_URL = 'https://www.muni.org/Departments/Assembly/Clerk/Licensing/Pages/Short-Term-Rental-Registration-Program.aspx';
const LICENSING_EMAIL = 'MuniLicenses@anchorageak.gov';
const LICENSING_PHONE = '907-343-4311';
const ANCWORKS_URL = 'https://www.muni.org/anchorageworks/CRM/ServiceRequest/ServiceRequestCategory';


/**
 * Every active Airbnb listing with a registration problem: the kinds of
 * problem with an example of each, a table of every case, and each case on a
 * map beside the listing and its registration. Laid out like the report in
 * docs/research/registration-location-mismatch.
 */
export const RegistrationProblems: FC = () => (
  <div className="report">
    <Report />
  </div>
);

const Report: FC = () => {
  const { rows, isLoading, error } = useRows<CaseRow>(CASES_SQL);
  const { row: summary } = useRow<SummaryRow>(SUMMARY_SQL);
  const { rows: leftOut } = useRows<LeftOutRow>(LEFT_OUT_SQL);
  const { rows: lodgings } = useRows<LodgingRow>(LODGINGS_SQL);
  const lodgingCount = leftOut.find((o) => o.reason === 'lodging')?.listings ?? 0;
  const cases = useMemo(() => sortCases(rows.map(classify)), [rows]);
  const [current, setCurrent] = useState(() => {
    const fromHash = /^#case-(\d+)$/.exec(location.hash);
    return fromHash ? Number(fromHash[1]) - 1 : 0;
  });
  const viewerRef = useRef<HTMLHeadingElement | null>(null);
  const index = Math.min(Math.max(current, 0), Math.max(cases.length - 1, 0));

  const show = (i: number, scroll = false) => {
    setCurrent(i);
    history.replaceState(null, '', `#case-${i + 1}`);
    if (scroll) viewerRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // The page only mentions kinds that have listings, so none until the cases load.
  const present = new Set(cases.map((c) => c.problem));
  const has = (...kinds: Problem[]) => kinds.some((k) => present.has(k));
  const shownKinds = PROBLEMS.filter((p) => present.has(p.key));
  const hasFar = has('wrong-id', 'second-place', 'not-at-address');
  const suggestsFor = [
    ...(has('no-id') ? ['no id'] : []),
    ...(has('doubtful-exemption') ? ['an exemption to confirm'] : []),
    ...(has('not-on-file') ? ['an id not on file'] : []),
  ];

  /** A card per kind of case: its count, meaning, an example and the suggested fix. */
  const kindCards = (kinds: typeof PROBLEMS) => (
    <div className="kinds">
      {kinds.map((p) => {
        const matching = cases.filter((c) => c.problem === p.key);
        const example = matching.find((c) => p.example && c.registration_id === p.example) ?? matching[0];
        return (
          <article key={p.key} className={`kind f-${p.key}`}>
            <div className="kind-count">
              <b>{int(matching.length)}</b>
              {matching.length === 1 ? 'listing' : 'listings'}
            </div>
            <h3>{p.label}</h3>
            <p>{p.meaning}</p>
            <p>
              <strong>What may explain it:</strong> {p.explanations}
            </p>
            {example && (
              <p className="example">
                <strong>Example:</strong> {caseText(example)}{' '}
                <a
                  href={`#case-${cases.indexOf(example) + 1}`}
                  onClick={(e) => {
                    e.preventDefault();
                    show(cases.indexOf(example), true);
                  }}
                >
                  See it on the map
                </a>
              </p>
            )}
            <p className="fix">
              <strong>What would clear it up:</strong> {p.next}
            </p>
            <details>
              <summary>The exact test</summary>
              <p>{p.detection}</p>
            </details>
          </article>
        );
      })}
    </div>
  );

  if (error) return <pre className="muted">{error.message}</pre>;

  return (
    <main>
      <h1>Anchorage Airbnb registrations to check</h1>
      <p className="dateline">
        Airbnb listings as of {date(summary?.listing_date) || <Skeleton width="8em" />}. Registrations as of{' '}
        {date(summary?.license_date) || <Skeleton width="8em" />}.
      </p>

      <section>
        <p>
          In Anchorage, a home or a room offered for stays of under {SHORT_TERM_NIGHTS} days must be registered with the
          Municipality (the Muni). That includes bed and breakfasts and rooms in the owner's own home. Each registration
          gets an id, STR and eight digits, which must appear on the listing. Hotels, inns, hostels and similar lodging
          generally don't register, and their listings can say “Exempt” instead.
        </p>
        <p>
          This page compares every Anchorage Airbnb listing with the Muni's public registrations, and lists those that
          don't line up.
        </p>
        <p className="caution">
          <strong>Being listed here does not mean a host broke a rule.</strong> Each case is a question the public
          records leave open. Many have innocent explanations, and our data can be wrong. Only the Municipality decides
          whether a rental complies.
        </p>
        {summary && !isLoading && leftOut.length > 0 ? (
          <div className="tally">
            <div>
              <b>{int(summary.active)}</b> active Airbnb listings
            </div>
            <div>
              <b>{int(summary.showing_id)}</b> show a registration id
            </div>
            <div>
              <b>{int(lodgingCount)}</b> appear to be in hotels, hostels and similar, which generally don't register
            </div>
            <div className="tally-cases">
              <b>{int(cases.length)}</b> {cases.length === 1 ? 'listing' : 'listings'} to check, most of which show an id or say “Exempt”
            </div>
          </div>
        ) : (
          <SkeletonLines lines={3} />
        )}
        <p>
          <strong>Is one of these yours?</strong> If the id on your listing is wrong, correct it on Airbnb. If your
          registration is wrong or missing, contact the Muni's licensing office at{' '}
          <a href={`mailto:${LICENSING_EMAIL}`}>{LICENSING_EMAIL}</a> or {LICENSING_PHONE}. If our data is wrong,{' '}
          <a href={`mailto:${CONTACT_EMAIL}`}>email us</a> and we will correct it.
        </p>
        <p>
          <strong>Just looking?</strong> Pick a listing below to see its records. Please don't contact hosts because of
          this page.
        </p>
      </section>

      <section>
        <h2>What there is to check</h2>
        {isLoading ? <SkeletonLines lines={6} /> : kindCards(shownKinds)}
      </section>

      <CaseTable cases={cases} current={index} isLoading={isLoading} onPick={(i) => show(i, true)} listingDate={summary?.listing_date ?? null} licenseDate={summary?.license_date ?? null} />

      <section className="viewer-section">
        <h2 ref={viewerRef}>One listing at a time</h2>
        {cases.length > 0 && <Viewer cases={cases} index={index} onShow={(i) => show(i)} />}
      </section>

      <LeftOutSection leftOut={leftOut} lodgings={lodgings} />

      <section>
        <h2>Method</h2>
        <p>
          <strong>Sources.</strong> Listings, their registration ids and their map pins come from Airbnb's public search
          and listing pages, read daily. Registrations come from the Municipal Clerk's public license pages, and the
          Muni's geocoder places their addresses on the map.
        </p>
        {hasFar && (
          <p>
            <strong>Distance.</strong> We measure from each listing's map pin to its registered address. Airbnb offsets
            most pins by up to about {distance(PIN_OFFSET_METERS)} to hide the exact address.
            {summary &&
              ` Of ${int(summary.compared)} listings compared, ${int(summary.within_200_m)} are within ${distance(NEAR_METERS)}, ` +
                `${int(summary.from_200_to_500_m)} from there to ${distance(FAR_METERS)}, ` +
                `and ${int(summary.from_500_m_to_1_km + summary.over_1_km)} farther.`}
          </p>
        )}
        <p>
          <strong>Order.</strong> A listing that fits several kinds gets the first of these that applies:
        </p>
        <ol>
          {TEST_ORDER.filter((k) => has(k)).map((k) => (
            <li key={k}>
              <Tag problem={k} />
            </li>
          ))}
        </ol>
        {(has('wrong-id') || suggestsFor.length > 0) && (
          <p>
            <strong>Matching.</strong> Names match ignoring case, punctuation and words like "LLC". A listing's title
            matches when it starts like the business name. A matching street name or an id one digit off is supporting
            evidence only.
          </p>
        )}
        {suggestsFor.length > 0 && (
          <p>
            For listings with {orList(suggestsFor)}, the table's last column gives any registration within{' '}
            {distance(NEAR_METERS)} that matches by name.
          </p>
        )}
        <p>
          <strong>Limits.</strong> Airbnb pins and geocoded addresses can be wrong, and name matches need checking.{' '}
          {hasFar &&
            `Some hosts show one registration on several listings, and the public records don't say which units it was meant to cover. `}
          We read only Airbnb, so rentals on other sites are not here.
        </p>
        <p>
          <strong>Questions and concerns.</strong> For questions about a registration or an exemption, contact the
          Muni's licensing office at {LICENSING_EMAIL} or {LICENSING_PHONE}. This page alone is not a reason to file a
          complaint. For a separate concern about a rental, the Muni takes reports through{' '}
          <a href={ANCWORKS_URL} target="_blank" rel="noreferrer">
            ANCWorks
          </a>{' '}
          (choose "Other") or the Code Enforcement Hotline, 907-343-4141.
        </p>
      </section>

      <footer>
        <p>
          Requirements are from the Municipal Clerk's{' '}
          <a href={PROGRAM_URL} target="_blank" rel="noreferrer">
            Short Term Rental Registration Program
          </a>
          . The code and data are on{' '}
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
          . Maps and imagery © Esri and its data providers.
        </p>
        <p>
          Contact: Nick Crews, <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      </footer>
    </main>
  );
};

/** Why each listing was left out, for the reader. */
const LEFT_OUT: { reason: LeftOut; what: string }[] = [
  {
    reason: 'lodging',
    what: "appear to be in a hotel, motel, inn, hostel or similar lodging, which generally doesn't register.",
  },
  { reason: 'maybe-lodging', what: 'are typed as a serviced apartment on Airbnb, which may be extended-stay lodging.' },
  {
    reason: 'hidden-page',
    what: `show an id with no published license page. The Muni hides some pages, and the number is no more than ${ID_LEEWAY} past the newest for its year, so we assume it is real.`,
  },
  {
    reason: 'not-a-home',
    what: 'say “Exempt” at a place where property records show no home but another use, such as a hall or outbuildings, so it may be a camp or lodge.',
  },
  {
    reason: 'pin-moved',
    what: "have a map pin that was near the registered address and has since moved, so the pin may be what is wrong.",
  },
  {
    reason: 'other-street',
    what: "show a registration whose street looks mistyped: the same business has registrations at the same house number on the listing's own street.",
  },
  { reason: 'unmapped', what: "show a registration whose address the Muni's map could not place, so we can't compare locations." },
  { reason: 'maybe-near', what: `are over ${distance(FAR_METERS)} from the registered address only by the ${distance(PIN_OFFSET_METERS)} Airbnb moves pins.` },
  { reason: 'long-stay', what: `take only stays of ${SHORT_TERM_NIGHTS} nights or more, which are not short-term rentals.` },
  { reason: 'unread', what: `have details we have not read, or not in the last ${STALE_PAGE_DAYS} days.` },
];

const KIND_LABEL: Record<string, string> = { extended_stay: 'extended stay', roominghouse: 'rooming house', vacation_camp: 'vacation camp' };

/** The listings that don't plainly match a registration and are not cases, with the lodging they are in. */
const LeftOutSection: FC<{ leftOut: LeftOutRow[]; lodgings: LodgingRow[] }> = ({ leftOut, lodgings }) => {
  const shown = LEFT_OUT.flatMap(({ reason, what }) => {
    const n = leftOut.find((o) => o.reason === reason)?.listings ?? 0;
    return n > 0 ? [{ reason, what, n }] : [];
  });
  const named = lodgings.filter((l) => l.lodging_name != null);
  const unnamed = lodgings.filter((l) => l.lodging_name == null).reduce((n, l) => n + l.listings, 0);
  if (shown.length === 0) return null;
  return (
    <section>
      <h2>What we left out, and why</h2>
      <p>These listings also don't plainly match a registration. We leave them out because the records explain it, or can't settle it.</p>
      <ul className="left-out">
        {shown.map(({ reason, what, n }) => (
          <li key={reason}>
            <b>{int(n)}</b> {what}
          </li>
        ))}
      </ul>
      {named.length > 0 && (
        <details>
          <summary>
            The {named.length} hotels, hostels and similar we identified, with {int(named.reduce((n, l) => n + l.listings, 0))} of those listings
          </summary>
          <div className="table-wrap">
            <table className="lodgings">
              <thead>
                <tr>
                  <th>Lodging</th>
                  <th>Kind</th>
                  <th>Address</th>
                  <th>Property number (parcel)</th>
                  <th>Listings</th>
                  <th>How we know</th>
                </tr>
              </thead>
              <tbody>
                {named.map((l) => (
                  <tr key={l.lodging_name}>
                    <td>{l.lodging_name}</td>
                    <td>{KIND_LABEL[l.lodging_kind] ?? l.lodging_kind}</td>
                    <td>{street(l.parcel_address)}</td>
                    <td className="rented">{parcelId(l.parcel_id)}</td>
                    <td className="num">{int(l.listings)}</td>
                    <td>{l.evidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            These are our identifications, not the Muni's. We have not checked guest room counts, which the code uses to
            define hotels and inns.
            {unnamed > 0 &&
              ` ${int(unnamed)} more ${unnamed === 1 ? 'listing is' : 'listings are'} typed as a hotel or hostel on Airbnb, which we have not confirmed.`}
          </p>
        </details>
      )}
    </section>
  );
};

/** The order the problems are tested in. */
const TEST_ORDER: Problem[] = ['no-id', 'doubtful-exemption', 'not-on-file', 'lapsed', 'wrong-id', 'second-place', 'not-at-address'];

/** 'a, b, or c'. */
const orList = (items: string[]) =>
  items.length > 2 ? `${items.slice(0, -1).join(', ')}, or ${items.at(-1)}` : items.join(' or ');

const Tag: FC<{ problem: Problem }> = ({ problem }) => (
  <span className={`finding-tag f-${problem}`}>{PROBLEM_LABEL[problem]}</span>
);

/** Every row carries it, so a row copied out of the file keeps it. */
const EXPORT_NOTE = 'A lead to check, not a finding of non-compliance. Only the Municipality decides that.';

const EXPORT_COLUMNS: [string, (c: Case, i: number) => unknown][] = [
  ['Case', (_c, i) => i + 1],
  ['To check', (c) => PROBLEM_LABEL[c.problem]],
  ['Registration shown', (c) => c.registration_id],
  ['Registration status', (c) => c.registration_status],
  ['Registered business name', (c) => title(c.business_name)],
  ['Registered address', (c) => title(c.registered_address)],
  ['Mapped at', (c) => title(c.place_address)],
  ['Mapped from', (c) => c.place_source ?? ''],
  ['Registered lat', (c) => c.registered_lat],
  ['Registered lng', (c) => c.registered_lng],
  ['License page', (c) => c.license_url],
  ['Airbnb listing ID', (c) => c.listing_id],
  ['Airbnb listing title', (c) => title(c.listing_name)],
  ['Guest rents', (c) => rented(c).what],
  ['Building', (c) => rented(c).building ?? ''],
  ['Airbnb URL', (c) => c.listing_url],
  ['Airbnb host', (c) => title(c.host_name)],
  ['Airbnb host ID', (c) => c.host_id],
  ['Listing last read', (c) => (c.listing_seen_date == null ? '' : isoDate(c.listing_seen_date))],
  ['Airbnb pin', (c) => pinLabel(c.listing_pin_is_exact)],
  ['Airbnb lat', (c) => c.listing_lat],
  ['Airbnb lng', (c) => c.listing_lng],
  ['Distance (m)', (c) => c.distance_m],
  ['Listings showing this id', (c) => (c.registration_id ? c.listings_on_registration.length : '')],
  ["Host's Anchorage listings", (c) => c.host_listings.length || ''],
  ["Host's listings that say Exempt", (c) => (c.host_listings.length ? c.host_listings.filter((o) => o.claims_exempt).length : '')],
  ['Matching registrations near the listing', (c) => c.suggested_registrations.map((r) => `${r.registration_id} ${title(r.business_name)}`).join('; ')],
  ['What the records show', (c) => caseText(c)],
  ['What may explain it', (c) => PROBLEMS.find((p) => p.key === c.problem)?.explanations],
  ['What would clear it up', (c) => PROBLEM_NEXT[c.problem]],
  ['Note', () => EXPORT_NOTE],
];

const CaseTable: FC<{
  cases: Case[];
  current: number;
  isLoading: boolean;
  onPick: (index: number) => void;
  listingDate: number | null;
  licenseDate: number | null;
}> = ({ cases, current, isLoading, onPick, listingDate, licenseDate }) => {
  const [problem, setProblem] = useState<Problem | 'all'>('all');
  const [type, setType] = useState('all');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return cases
      .map((c, i) => [c, i] as const)
      .filter(
        ([c]) =>
          (problem === 'all' || c.problem === problem) &&
          (type === 'all' || rented(c).what === type) &&
          (!needle ||
            [c.listing_name, rentedLabel(c), c.host_name, c.registration_id, c.business_name, c.registered_address, c.place_address, c.listing_id].some((v) =>
              v?.toLowerCase().includes(needle),
            )),
      );
  }, [cases, problem, type, search]);

  const exportRows = () => [
    [...EXPORT_COLUMNS.map(([h]) => h), 'Registrations as of'],
    ...shown.map(([c, i]) => [...EXPORT_COLUMNS.map(([, f]) => f(c, i)), licenseDate ? isoDate(licenseDate) : '']),
  ];

  const copy = async () => {
    const tsv = exportRows()
      .map((row) => row.map((v) => String(v ?? '').replace(/[\t\n\r]+/g, ' ')).join('\t'))
      .join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setStatus('Copied. Paste into a spreadsheet.');
    } catch {
      setStatus('Copy was blocked by the browser; use Download CSV.');
    }
    setTimeout(() => setStatus(''), 4000);
  };

  const download = () => {
    const csv = exportRows()
      .map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: `anchorage-registrations-to-check${listingDate ? `-${isoDate(listingDate)}` : ''}.csv`,
    });
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section>
      <h2>Every listing to check</h2>
      <p className="muted">
        Select a row to see its records and a map below. “Guest rents” is what the host chose on Airbnb.
      </p>
      <div className="toolbar">
        <select value={problem} onChange={(e) => setProblem(e.target.value as Problem | 'all')} aria-label="What to check">
          <option value="all">Everything to check</option>
          {PROBLEMS.filter((p) => cases.some((c) => c.problem === p.key)).map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="What the guest rents">
          <option value="all">Homes and rooms</option>
          {[...new Set(cases.map((c) => rented(c).what))].sort().map((what) => (
            <option key={what} value={what}>
              {what}
            </option>
          ))}
        </select>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search listing, host, id, business name or address"
          aria-label="Search"
        />
        <button type="button" onClick={copy}>
          Copy table
        </button>
        <button type="button" onClick={download}>
          Download CSV
        </button>
        <span className="muted">{isLoading ? <Skeleton width="3em" /> : int(shown.length)} listings</span>
        <span className="status" role="status">
          {status}
        </span>
      </div>
      <div className="table-wrap">
        <table className="cases">
          <thead>
            <tr>
              <th>#</th>
              <th>Airbnb listing</th>
              <th>Guest rents</th>
              <th>What to check</th>
              <th>Registration shown</th>
              <th>Pin to registered address</th>
              <th>Nearby registration that may match</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <>
                <tr>
                  <td colSpan={7} className="muted">
                    Loading…
                  </td>
                </tr>
                {Array.from({ length: 8 }, (_, i) => (
                  <tr key={i} aria-hidden>
                    {Array.from({ length: 7 }, (_, j) => (
                      <td key={j}>
                        <Skeleton width={j === 0 ? '1.5em' : '80%'} />
                      </td>
                    ))}
                  </tr>
                ))}
              </>
            ) : (
              shown.map(([c, i]) => (
                <tr
                  key={c.listing_id}
                  tabIndex={0}
                  className={i === current ? 'active' : undefined}
                  onClick={(e) => {
                    if (!(e.target as HTMLElement).closest('a, button')) onPick(i);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && e.target === e.currentTarget) onPick(i);
                  }}
                >
                  <td className="num">{i + 1}</td>
                  <td>
                    <a href={c.listing_url ?? undefined} target="_blank" rel="noreferrer">
                      {title(c.listing_name) || c.listing_id}
                    </a>
                    <br />
                    <span className="muted">
                      Host: <HostLink id={c.host_id} name={c.host_name} />
                    </span>
                    <br />
                    <button type="button" className="see" onClick={() => onPick(i)}>
                      See records and map
                    </button>
                  </td>
                  <td className="rented" data-label="Guest rents">
                    {rented(c).what}{' '}
                    {rented(c).building && (
                      <>
                        <br />
                        <span className="muted">{rented(c).building}</span>
                      </>
                    )}
                  </td>
                  <td data-label="What to check">
                    <Tag problem={c.problem} />
                  </td>
                  <td data-label="Registration shown">
                    {c.registration_id == null ? (
                      <span className="muted">{c.claims_exempt ? 'Says “Exempt”' : 'none'}</span>
                    ) : c.license_url ? (
                      <a href={c.license_url} target="_blank" rel="noreferrer">
                        {c.registration_id}
                      </a>
                    ) : (
                      c.registration_id
                    )}
                    {c.business_name && (
                      <>
                        <br />
                        {title(c.business_name)}
                      </>
                    )}
                    {(c.registered_address || c.place_address) && (
                      <>
                        <br />
                        <span className="muted">{registeredPlace(c)}</span>
                      </>
                    )}
                    {c.problem === 'not-on-file' && (
                      <>
                        <br />
                        <span className="muted">not on file</span>
                      </>
                    )}
                  </td>
                  <td className="num" data-label="Pin to registered address">{distance(c.distance_m) || '—'}</td>
                  <td data-label="Nearby registration that may match">
                    {c.suggested_registrations.length === 0 ? (
                      <span className="muted">—</span>
                    ) : (
                      <>
                        {c.suggested_registrations.slice(0, 2).map((r) => (
                          <div key={r.registration_id}>
                            {r.registration_id}{' '}
                            <span className="muted">
                              {title(r.business_name)}
                              {r.listings_showing > 0 && ' (on another listing)'}
                            </span>
                          </div>
                        ))}
                        {c.suggested_registrations.length > 2 && (
                          <span className="muted">+{c.suggested_registrations.length - 2} more</span>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};

const Viewer: FC<{ cases: Case[]; index: number; onShow: (index: number) => void }> = ({ cases, index, onShow }) => {
  const c = cases[index]!;
  const prev = () => onShow((index - 1 + cases.length) % cases.length);
  const next = () => onShow((index + 1) % cases.length);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') onShow((index - 1 + cases.length) % cases.length);
      if (e.key === 'ArrowRight') onShow((index + 1) % cases.length);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [index, cases.length, onShow]);

  const others = c.registrations_near_listing.filter((r) => r.reasons.length === 0);
  const [hovered, setHovered] = useState<string | null>(null);
  useEffect(() => setHovered(null), [c.listing_id]);

  return (
    <div className="viewer">
      <div className="viewer-head">
        <h3>
          {index + 1} of {cases.length}: {title(c.listing_name)} <Tag problem={c.problem} />
        </h3>
        <div className="toolbar" style={{ margin: 0 }}>
          <button type="button" onClick={prev} aria-label="Previous case">
            ← Previous
          </button>
          <select className="case-select" value={index} onChange={(e) => onShow(Number(e.target.value))} aria-label="Choose a case">
            {cases.map((o, i) => (
              <option key={o.listing_id} value={i}>
                {i + 1}. {title(o.listing_name).slice(0, 48)} · {PROBLEM_LABEL[o.problem]}
              </option>
            ))}
          </select>
          <button type="button" onClick={next} aria-label="Next case">
            Next →
          </button>
        </div>
      </div>
      <div className={`finding f-${c.problem}`}>
        <p>{caseText(c)}</p>
        <p>
          <strong>What would clear it up:</strong> {PROBLEM_NEXT[c.problem]}
        </p>
      </div>
      <div className="case-grid">
        <CaseDiagram c={c} hovered={hovered} onHover={setHovered} />
        <CaseMap c={c} hovered={hovered} onHover={setHovered} />
      </div>
      {others.length > 0 && (
        <>
          <h3>Other registrations within {distance(NEAR_METERS)}</h3>
          <p className="muted small">Gray squares on the map. None matches the listing by name, though one may still cover it.</p>
          <ul className="mini-list">
            {others.slice(0, 8).map((r) => (
              <li key={r.registration_id}>
                <a href={r.license_url ?? undefined} target="_blank" rel="noreferrer">
                  {r.registration_id}
                </a>{' '}
                {title(r.business_name)}{' '}
                <span className="muted">
                  · {title(r.address)} · {distance(r.distance_m)}
                </span>
              </li>
            ))}
            {others.length > 8 && <li className="muted">and {others.length - 8} more</li>}
          </ul>
        </>
      )}
    </div>
  );
};

const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

const pin = (cls: string, label: string, size = 22) =>
  L.divIcon({
    className: '',
    html: `<div class="pin ${cls}" style="width:${size}px;height:${size}px">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });

/** One case on a Leaflet map: the listing, its registered address, the other listings on its id, and nearby registrations. */
const CaseMap: FC<{ c: Case; hovered: string | null; onHover: (key: string | null) => void }> = ({ c, hovered, onHover }) => {
  const el = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const baseZ = useRef(new Map<L.Marker, number>());
  const hoverRef = useRef(onHover);
  hoverRef.current = onHover;
  const hasRegistered = c.registered_lat != null && c.registered_lng != null;

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { scrollWheelZoom: false });
    const streets = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Map © Esri, HERE, Garmin, OpenStreetMap contributors',
    }).addTo(m);
    const imagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    });
    L.control.layers({ Streets: streets, Satellite: imagery }, undefined, { collapsed: false }).addTo(m);
    L.control.scale({ imperial: true, metric: true }).addTo(m);
    m.on('click', () => m.scrollWheelZoom.enable());
    map.current = m;
    layer.current = L.layerGroup().addTo(m);
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    markers.current.clear();
    baseZ.current.clear();
    /** Registers a pin under its card's key, so hovering either highlights the other. */
    const keyed = (marker: L.Marker, ...keys: string[]) => {
      for (const key of keys) markers.current.set(key, marker);
      baseZ.current.set(marker, marker.options.zIndexOffset ?? 0);
      const [first] = keys;
      if (first) {
        marker.on('mouseover', () => hoverRef.current(first));
        marker.on('mouseout', () => hoverRef.current(null));
      }
      return marker;
    };
    const listingLL: L.LatLngTuple = [c.listing_lat, c.listing_lng];

    L.circle(listingLL, { radius: c.listing_pin_is_exact ? 50 : 200, color: '#1f5fbf', weight: 1, fillOpacity: 0.1 }).addTo(g);

    for (const r of c.registrations_near_listing) {
      const matched = r.reasons.length > 0;
      keyed(
        L.marker([r.lat, r.lng], {
          icon: pin(matched ? 'pin-match' : 'pin-other', matched ? '✓' : '', matched ? 18 : 12),
          zIndexOffset: matched ? 200 : 0,
        }),
        regKey(r.registration_id),
      )
        .bindPopup(
          `<b>${esc(r.registration_id)}</b><br>${esc(title(r.business_name))}<br>${esc(title(r.address))}` +
            (matched ? `<br><span style="color:var(--match)">${esc(r.reasons.join('; '))}</span>` : ''),
        )
        .addTo(g);
    }
    for (const o of c.listings_on_registration) {
      if (o.listing_id === c.listing_id) continue;
      keyed(L.marker([o.lat, o.lng], { icon: pin('pin-sibling', '', 16), zIndexOffset: 300 }), listingKey(o.listing_id))
        .bindPopup(
          `<b>Also shows ${esc(c.registration_id)}</b><br>${esc(title(o.name))}` +
            (o.distance_m != null ? `<br>${distance(o.distance_m)} from the registered address` : ''),
        )
        .addTo(g);
    }

    const points: L.LatLngTuple[] = [listingLL, ...c.listings_on_registration.map((o): L.LatLngTuple => [o.lat, o.lng])];
    if (hasRegistered) {
      const registeredLL: L.LatLngTuple = [c.registered_lat!, c.registered_lng!];
      points.push(registeredLL);
      if (c.distance_m != null && c.distance_m > NEAR_METERS) {
        L.polyline([listingLL, registeredLL], { color: '#1c2128', weight: 2, dashArray: '6 6' })
          .bindTooltip(distance(c.distance_m), { permanent: true, direction: 'center', className: 'distance' })
          .addTo(g);
      }
      keyed(
        L.marker(registeredLL, { icon: pin('pin-registered', 'R', 24), zIndexOffset: 1000 }),
        regKey(c.registration_id!),
        ...(c.place_parcel_id ? [parcelKey(c.place_parcel_id)] : []),
      )
        .bindPopup(
          `<b>Registered address of ${esc(c.registration_id)}</b><br>${esc(registeredPlace(c))}` +
            `<br><span class="muted">${esc(placeNote(c))}</span>`,
        )
        .addTo(g);
    } else {
      points.push(...c.registrations_near_listing.map((r): L.LatLngTuple => [r.lat, r.lng]));
    }
    keyed(L.marker(listingLL, { icon: pin('pin-listing', 'A', 24), zIndexOffset: 1100 }), listingKey(c.listing_id))
      .bindPopup(`<b>Airbnb location</b><br>${esc(title(c.listing_name))}<br>${pinLabel(c.listing_pin_is_exact)} pin`)
      .addTo(g);

    m.invalidateSize();
    m.fitBounds(L.latLngBounds(points).pad(0.05), { padding: [36, 36], maxZoom: 17 });
  }, [c, hasRegistered]);

  useEffect(() => {
    const lit = highlighted(c, hovered);
    for (const [key, marker] of markers.current) {
      const on = lit.has(key);
      marker.getElement()?.classList.toggle('hl', on);
      marker.setZIndexOffset(on ? 5000 : (baseZ.current.get(marker) ?? 0));
    }
  }, [c, hovered]);

  const zoomTo = (ll: L.LatLngTuple, zoom: number) => map.current?.setView(ll, zoom);
  return (
    <div className="map-wrap">
      <div className="toolbar" style={{ margin: 0 }}>
        {hasRegistered && (
          <button
            type="button"
            onClick={() =>
              map.current?.fitBounds(
                L.latLngBounds([
                  [c.listing_lat, c.listing_lng],
                  [c.registered_lat!, c.registered_lng!],
                ]),
                { padding: [36, 36], maxZoom: 17 },
              )
            }
          >
            Show both
          </button>
        )}
        <button type="button" onClick={() => zoomTo([c.listing_lat, c.listing_lng], 17)}>
          Zoom to Airbnb location
        </button>
        {hasRegistered && (
          <button type="button" onClick={() => zoomTo([c.registered_lat!, c.registered_lng!], 18)}>
            Zoom to registered address
          </button>
        )}
      </div>
      <div ref={el} className="map" role="img" aria-label="Map of the Airbnb location and the registered address" />
      <div className="legend">
        <span>
          <i className="swatch" style={{ background: 'var(--listing)', borderRadius: '50%' }} />
          This listing
        </span>
        <span>
          <i className="swatch" style={{ background: 'var(--registered)', borderRadius: 2 }} />
          Registered address
        </span>
        <span>
          <i className="swatch" style={{ background: '#7aa7e6', borderRadius: '50%' }} />
          Other listings with this id
        </span>
        <span>
          <i className="swatch" style={{ background: 'var(--match)', borderRadius: 2 }} />
          Nearby registration that may match
        </span>
        <span>
          <i className="swatch" style={{ background: 'var(--other)', borderRadius: 2 }} />
          Other registrations nearby
        </span>
      </div>
      <p className="muted" style={{ fontSize: '.82rem', margin: 0 }}>
        The rental is somewhere in the shaded circle: within about {distance(PIN_OFFSET_METERS)} of an approximate pin, or {distance(50)} of an exact one.
      </p>
    </div>
  );
};

/** A shimmering placeholder for a value that is still loading. */
const Skeleton: FC<{ width: string }> = ({ width }) => (
  <span className="skeleton" style={{ width }} aria-label="Loading" role="status" />
);

/** Shimmering placeholder lines for a paragraph that is still loading. */
const SkeletonLines: FC<{ lines: number }> = ({ lines }) => (
  <span className="skeleton-lines" aria-label="Loading" role="status">
    {Array.from({ length: lines }, (_, i) => (
      <span key={i} className="skeleton" style={{ width: i === lines - 1 ? '60%' : '100%' }} />
    ))}
  </span>
);
