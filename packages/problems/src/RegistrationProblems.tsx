import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { date, int, isoDate, pinLabel } from './format';
import { useRow, useRows } from './db';
import { caseText, classify, distance, placeNote, PROBLEM_FIX, PROBLEM_LABEL, registeredPlace, PROBLEMS, sortCases, title, type Case, type Problem } from './problems';
import { CASES_SQL, FAR_METERS, NEAR_METERS, SUMMARY_SQL, type CaseRow, type SummaryRow } from './sql';
import { CaseDiagram, HostLink } from './CaseDiagram';
import { highlighted, listingKey, parcelKey, regKey } from './keys';
import './problems.css';

const REPO_URL = 'https://github.com/NickCrews/anchorage-housing';
const CONTACT_EMAIL = 'nicholas.b.crews@gmail.com';
const PROGRAM_URL = 'https://www.muni.org/Departments/Assembly/Clerk/Licensing/Pages/Short-Term-Rental-Registration-Program.aspx';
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
  const hasNoIdKind = has('not-shown', 'no-id', 'doubtful-exemption');
  const suggestsFor = [
    ...(has('no-id') ? ['no id'] : []),
    ...(has('doubtful-exemption') ? ['a doubtful exemption claim'] : []),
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
            <p>
              <strong>Likely cause:</strong> {p.story}
            </p>
            <h4>How we detect it</h4>
            <p>{p.detection}</p>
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
              <strong>Suggested fix:</strong> {p.fix}
            </p>
          </article>
        );
      })}
    </div>
  );

  if (error) return <pre className="muted">{error.message}</pre>;

  return (
    <main>
      <h1>Airbnb listings with a registration problem</h1>
      <p className="dateline">
        Airbnb listings as of {date(summary?.listing_date) || <Skeleton width="8em" />}. Registrations as of{' '}
        {date(summary?.license_date) || <Skeleton width="8em" />}.
      </p>

      <section>
        <p>
          Since July 31, 2026, every short-term rental in the Municipality must show its registration id on its
          listings. Each registration records the rental's street address (AMC 10.90.020).
        </p>
        <p>
          {isLoading || !summary
            ? <SkeletonLines lines={3} />
            : `On ${date(summary.listing_date)}, ${int(cases.length)} of ${int(summary.active)} active Airbnb listings had a problem` +
              (cases.length > 0
                ? `: ${orList([
                    ...(has('not-shown') ? ['a registration it does not show'] : []),
                    ...(has('no-id') ? ['no id'] : []),
                    ...(has('doubtful-exemption') ? ['a doubtful exemption claim'] : []),
                    ...(has('not-on-file') ? ['an id not on file'] : []),
                    ...(has('lapsed') ? ['a lapsed registration'] : []),
                    ...(hasFar ? [`a registered address more than ${distance(FAR_METERS)} away`] : []),
                  ])}.`
                : '.')}
        </p>
        <p>
          Check each case before acting on it, since the data can be wrong or incomplete.
        </p>
      </section>

      <section>
        <h2>Problems</h2>
        {isLoading ? <SkeletonLines lines={6} /> : kindCards(shownKinds)}
      </section>

      <CaseTable cases={cases} current={index} isLoading={isLoading} onPick={(i) => show(i, true)} listingDate={summary?.listing_date ?? null} />

      <section className="viewer-section">
        <h2 ref={viewerRef}>Case by case</h2>
        {cases.length > 0 && <Viewer cases={cases} index={index} onShow={(i) => show(i)} />}
      </section>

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
            most pins by up to about 200 m to hide the exact address.
            {summary &&
              ` Of ${int(summary.compared)} listings compared, ${int(summary.within_200_m)} are within 200 m, ` +
                `${int(summary.from_200_to_500_m)} from 200 m to 500 m, ${int(summary.from_500_m_to_1_km)} from 500 m to 1 km, ` +
                `and ${int(summary.over_1_km)} over 1 km away.`}
          </p>
        )}
        <p>
          <strong>Order.</strong> A listing that fits several problems gets the first of these that applies:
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
        {hasNoIdKind && (
          <p>
            Lodging means a listing Airbnb types as a hotel, boutique hotel, hostel, serviced apartment or hotel room.
          </p>
        )}
        {suggestsFor.length > 0 && (
          <p>
            For listings with {orList(suggestsFor)}, the table's last column suggests any registration within{' '}
            {NEAR_METERS} m whose business name matches the host's name or the listing's title.
          </p>
        )}
        <p>
          <strong>Limits.</strong> Airbnb pins and geocoded addresses can be wrong, and name matches need checking.{' '}
          {hasFar &&
            `Listings ${NEAR_METERS} m to ${distance(FAR_METERS)} from their registered address are not flagged for distance, nor are those whose address could not be mapped. `}
          {hasNoIdKind &&
            'Listings without an id are left out when Airbnb types them as lodging or their type is unknown. Hosts choose the type, so some of those may be short-term rentals.'}
        </p>
        <p>
          <strong>Reporting.</strong> Report a rental to the Muni through{' '}
          <a href={ANCWORKS_URL} target="_blank" rel="noreferrer">
            ANCWorks
          </a>{' '}
          (choose "Other") or the Code Enforcement Hotline, 907-343-4141. For registration questions, contact
          MuniLicenses@anchorageak.gov or 907-343-4311.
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

/** The order the problems are tested in. */
const TEST_ORDER: Problem[] = ['not-shown', 'no-id', 'doubtful-exemption', 'not-on-file', 'lapsed', 'wrong-id', 'second-place', 'not-at-address'];

/** 'a, b, or c'. */
const orList = (items: string[]) =>
  items.length > 2 ? `${items.slice(0, -1).join(', ')}, or ${items.at(-1)}` : items.join(' or ');

const Tag: FC<{ problem: Problem }> = ({ problem }) => (
  <span className={`finding-tag f-${problem}`}>{PROBLEM_LABEL[problem]}</span>
);

const EXPORT_COLUMNS: [string, (c: Case, i: number) => unknown][] = [
  ['Case', (_c, i) => i + 1],
  ['Problem', (c) => PROBLEM_LABEL[c.problem]],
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
  ['Airbnb URL', (c) => c.listing_url],
  ['Airbnb host', (c) => title(c.host_name)],
  ['Airbnb host ID', (c) => c.host_id],
  ['Airbnb pin', (c) => pinLabel(c.listing_pin_is_exact)],
  ['Airbnb lat', (c) => c.listing_lat],
  ['Airbnb lng', (c) => c.listing_lng],
  ['Distance (m)', (c) => c.distance_m],
  ['Listings showing this id', (c) => (c.registration_id ? c.listings_on_registration.length : '')],
  ["Host's Anchorage listings", (c) => c.host_listings.length || ''],
  ["Host's listings claiming an exemption", (c) => (c.host_listings.length ? c.host_listings.filter((o) => o.claims_exempt).length : '')],
  ['Matching registrations near the listing', (c) => c.suggested_registrations.map((r) => `${r.registration_id} ${title(r.business_name)}`).join('; ')],
  ['Explanation', (c) => caseText(c)],
  ['Suggested fix', (c) => PROBLEM_FIX[c.problem]],
];

const CaseTable: FC<{
  cases: Case[];
  current: number;
  isLoading: boolean;
  onPick: (index: number) => void;
  listingDate: number | null;
}> = ({ cases, current, isLoading, onPick, listingDate }) => {
  const [problem, setProblem] = useState<Problem | 'all'>('all');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return cases
      .map((c, i) => [c, i] as const)
      .filter(
        ([c]) =>
          (problem === 'all' || c.problem === problem) &&
          (!needle ||
            [c.listing_name, c.host_name, c.registration_id, c.business_name, c.registered_address, c.place_address, c.listing_id].some((v) =>
              v?.toLowerCase().includes(needle),
            )),
      );
  }, [cases, problem, search]);

  const exportRows = () => [EXPORT_COLUMNS.map(([h]) => h), ...shown.map(([c, i]) => EXPORT_COLUMNS.map(([, f]) => f(c, i)))];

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
      download: `str-registration-problems${listingDate ? `-${isoDate(listingDate)}` : ''}.csv`,
    });
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section>
      <h2>All cases</h2>
      <p className="muted">Select a row to see it on the map below.</p>
      <div className="toolbar">
        <select value={problem} onChange={(e) => setProblem(e.target.value as Problem | 'all')} aria-label="Problem">
          <option value="all">Every problem</option>
          {PROBLEMS.filter((p) => cases.some((c) => c.problem === p.key)).map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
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
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Id shown</th>
              <th>Airbnb listing</th>
              <th>Distance</th>
              <th>Problem</th>
              <th>Suggested fix</th>
              <th>Matching registration nearby</th>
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
                    if (!(e.target as HTMLElement).closest('a')) onPick(i);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onPick(i);
                  }}
                >
                  <td className="num">{i + 1}</td>
                  <td>
                    {c.registration_id == null ? (
                      <span className="muted">none</span>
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
                        <span className="muted">{c.newer_than_newest ? 'newer than any id on file' : 'not on file'}</span>
                      </>
                    )}
                  </td>
                  <td>
                    <a href={c.listing_url ?? undefined} target="_blank" rel="noreferrer">
                      {c.listing_id}
                    </a>
                    <br />
                    {title(c.listing_name)}
                    <br />
                    <span className="muted">
                      Host: <HostLink id={c.host_id} name={c.host_name} />
                    </span>
                  </td>
                  <td className="num">{distance(c.distance_m)}</td>
                  <td>
                    <Tag problem={c.problem} />
                  </td>
                  <td className="fix-cell">{PROBLEM_FIX[c.problem]}</td>
                  <td>
                    {c.suggested_registrations.length === 0 ? (
                      <span className="muted">—</span>
                    ) : (
                      <>
                        {c.suggested_registrations.slice(0, 2).map((r) => (
                          <div key={r.registration_id}>
                            {r.registration_id} <span className="muted">{title(r.business_name)}</span>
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
          Case {index + 1} of {cases.length}: {c.registration_id ?? title(c.listing_name)} <Tag problem={c.problem} />
        </h3>
        <div className="toolbar" style={{ margin: 0 }}>
          <button type="button" onClick={prev} aria-label="Previous case">
            ← Previous
          </button>
          <select className="case-select" value={index} onChange={(e) => onShow(Number(e.target.value))} aria-label="Choose a case">
            {cases.map((o, i) => (
              <option key={o.listing_id} value={i}>
                {i + 1}. {o.registration_id ?? 'No id'} · {title(o.listing_name).slice(0, 48)}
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
          <strong>Suggested fix:</strong> {PROBLEM_FIX[c.problem]}
        </p>
      </div>
      <div className="case-grid">
        <CaseDiagram c={c} hovered={hovered} onHover={setHovered} />
        <CaseMap c={c} hovered={hovered} onHover={setHovered} />
      </div>
      {others.length > 0 && (
        <>
          <h3>Other registrations within {NEAR_METERS} m</h3>
          <p className="muted small">Gray squares on the map. None matches the listing by name.</p>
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
          Matching registration nearby
        </span>
        <span>
          <i className="swatch" style={{ background: 'var(--other)', borderRadius: 2 }} />
          Other registrations nearby
        </span>
      </div>
      <p className="muted" style={{ fontSize: '.82rem', margin: 0 }}>
        The rental is somewhere in the shaded circle: within 200 m of an approximate pin, or 50 m of an exact one.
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
