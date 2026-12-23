import { useCallback, useLayoutEffect, useRef, useState, type FC, type ReactNode } from 'react';
import { date, mapsLink, pinLabel } from './format';
import { buildingLabel, distance, hostClaims, parcelId, placeNote, rentedLabel, title, type Case, type Suggestion } from './problems';
import { highlighted, listingKey, parcelKey, regKey } from './keys';
import { NEAR_METERS, type ListingOnRegistration } from './sql';

/**
 * A line from a field on one card to the card it names. `shows`: a listing
 * shows that registration's id. `suggests`: a registration near the listing
 * that matches it by name. `parcel`: the license's address is that parcel's id.
 */
type LinkKind = 'shows' | 'suggests' | 'parcel';
type Link = { from: string; field: string; to: string; kind: LinkKind };

/** How many other listings on the id and matching registrations get a card; the map shows them all. */
const MAX_SIBLINGS = 4;
const MAX_SUGGESTIONS = 3;

/**
 * The case as cards: the Airbnb listings on the left, the Muni records on the
 * right, and a dotted line from each field that names another record to that
 * record's card. Hovering a card highlights it, its lines and its pin.
 */
export const CaseDiagram: FC<{ c: Case; hovered: string | null; onHover: (key: string | null) => void }> = ({
  c,
  hovered,
  onHover,
}) => {
  const container = useRef<HTMLDivElement | null>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const [paths, setPaths] = useState<{ link: Link; d: string; start: [number, number] }[]>([]);

  const siblings = c.registration_id
    ? c.listings_on_registration.filter((o) => o.listing_id !== c.listing_id).slice(0, MAX_SIBLINGS)
    : [];
  const moreSiblings = c.registration_id ? c.listings_on_registration.length - 1 - siblings.length : 0;
  const suggestions = c.suggested_registrations.slice(0, MAX_SUGGESTIONS);
  const me = listingKey(c.listing_id);
  const shown = c.registration_id ? regKey(c.registration_id) : null;
  const parcel = c.place_source === 'parcel' && c.place_parcel_id ? parcelKey(c.place_parcel_id) : null;

  const links: Link[] = [];
  if (shown) links.push({ from: me, field: 'shows', to: shown, kind: 'shows' });
  for (const s of suggestions) links.push({ from: me, field: `suggests:${s.registration_id}`, to: regKey(s.registration_id), kind: 'suggests' });
  if (shown && parcel) links.push({ from: shown, field: 'address', to: parcel, kind: 'parcel' });
  if (shown) for (const o of siblings) links.push({ from: listingKey(o.listing_id), field: 'shows', to: shown, kind: 'shows' });

  const ref = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) nodes.current.set(key, el);
      else nodes.current.delete(key);
    },
    [],
  );
  const linksKey = JSON.stringify(links);

  // Lines are measured from the laid-out cards, so they follow any reflow:
  // a photo loading, the window resizing, the columns stacking on a phone.
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const draw = () => {
      const origin = root.getBoundingClientRect();
      const rel = (r: DOMRect) => ({
        left: r.left - origin.left,
        right: r.right - origin.left,
        top: r.top - origin.top,
        bottom: r.bottom - origin.top,
      });
      const next: typeof paths = [];
      for (const link of JSON.parse(linksKey) as Link[]) {
        const field = nodes.current.get(`field:${link.from}:${link.field}`);
        const fromCard = nodes.current.get(`card:${link.from}`);
        const toCard = nodes.current.get(`card:${link.to}`);
        if (!field || !fromCard || !toCard) continue;
        const f = rel(field.getBoundingClientRect());
        const a = rel(fromCard.getBoundingClientRect());
        const b = rel(toCard.getBoundingClientRect());
        const x1 = a.right;
        const y1 = (f.top + f.bottom) / 2;
        const y2 = b.top + 16;
        let d: string;
        if (b.left >= a.right - 1) {
          // The target is in the column to the right.
          const x2 = b.left;
          const dx = Math.max((x2 - x1) / 2, 16);
          d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
        } else {
          // The target is in the same column: loop around its right side.
          const x2 = b.right;
          const bulge = 26 + Math.min(Math.abs(y2 - y1) / 12, 20);
          d = `M ${x1} ${y1} C ${x1 + bulge} ${y1}, ${x2 + bulge} ${y2}, ${x2} ${y2}`;
        }
        next.push({ link, d, start: [x1, y1] });
      }
      setPaths(next);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(root);
    for (const el of root.querySelectorAll('.ecard')) observer.observe(el);
    window.addEventListener('resize', draw);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', draw);
    };
  }, [linksKey]);

  const lit = highlighted(c, hovered);
  const hover = (key: string) => ({
    onMouseEnter: () => onHover(key),
    onMouseLeave: () => onHover(null),
    onFocus: () => onHover(key),
    onBlur: () => onHover(null),
  });
  const cardClass = (key: string, kind: string) => `ecard ${kind}${lit.has(key) ? ' hl' : ''}`;

  return (
    <div className={`diagram${hovered ? ' hovering' : ''}`} ref={container}>
      <svg className="links" aria-hidden>
        <defs>
          {(['shows', 'suggests', 'parcel'] as const).map((kind) => (
            <marker key={kind} id={`arrow-${kind}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className={`arrow ${kind}`} />
            </marker>
          ))}
        </defs>
        {paths.map(({ link, d, start }) => {
          const on = lit.has(link.from) || lit.has(link.to);
          return (
            <g key={`${link.from}-${link.field}-${link.to}`} className={`link ${link.kind}${on ? ' hl' : ''}`}>
              <circle cx={start[0]} cy={start[1]} r={3} />
              <path d={d} markerEnd={`url(#arrow-${link.kind})`} />
            </g>
          );
        })}
      </svg>

      <div className="column">
        <div className="column-head">On Airbnb</div>
        <ListingCard
          c={c}
          cardRef={ref(`card:${me}`)}
          fieldRef={(field) => ref(`field:${me}:${field}`)}
          className={cardClass(me, 'listing')}
          {...hover(me)}
        />
        {c.host_listings.length > 0 && <HostListingsCard c={c} />}
        {siblings.map((o) => {
          const key = listingKey(o.listing_id);
          return (
            <SiblingCard
              key={key}
              o={o}
              registrationId={c.registration_id!}
              cardRef={ref(`card:${key}`)}
              fieldRef={ref(`field:${key}:shows`)}
              className={cardClass(key, 'listing sibling')}
              {...hover(key)}
            />
          );
        })}
        {moreSiblings > 0 && (
          <p className="muted small">
            {moreSiblings} more {moreSiblings === 1 ? 'listing shows' : 'listings show'} {c.registration_id}; see the map.
          </p>
        )}
      </div>

      <div className="column">
        <div className="column-head">Muni records</div>
        {shown && (
          <RegistrationCard
            c={c}
            cardRef={ref(`card:${shown}`)}
            fieldRef={ref(`field:${shown}:address`)}
            className={cardClass(shown, c.license_url ? 'registered' : 'registered missing')}
            {...hover(shown)}
          />
        )}
        {parcel && (
          <Card cardRef={ref(`card:${parcel}`)} className={cardClass(parcel, 'parcel')} heading="Property record" {...hover(parcel)}>
            <dl>
              <dt>Parcel</dt>
              <dd>{parcelId(c.place_parcel_id)}</dd>
              <dt>Address</dt>
              <dd>{title(c.place_address) || <span className="muted">none</span>}</dd>
              {c.registered_lat != null && c.registered_lng != null && (
                <>
                  <dt>Center</dt>
                  <dd>
                    <a href={mapsLink(c.registered_lat, c.registered_lng)} target="_blank" rel="noreferrer">
                      {c.registered_lat.toFixed(5)}, {c.registered_lng.toFixed(5)}
                    </a>
                  </dd>
                </>
              )}
              {c.place_parcel_land_use && (
                <>
                  <dt>Land use</dt>
                  <dd>{c.place_parcel_land_use}</dd>
                </>
              )}
            </dl>
            <p className="note">The registration is mapped to this parcel's center.</p>
          </Card>
        )}
        {suggestions.map((s) => {
          const key = regKey(s.registration_id);
          return <SuggestionCard key={key} s={s} cardRef={ref(`card:${key}`)} className={cardClass(key, 'match')} {...hover(key)} />;
        })}
        {!shown && suggestions.length === 0 && (
          <p className="muted small">
            The listing names no registration, and no registration within {distance(NEAR_METERS)} matches it by name.
          </p>
        )}
      </div>
    </div>
  );
};

type CardProps = {
  cardRef: (el: HTMLElement | null) => void;
  className: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: () => void;
  onBlur: () => void;
};

const Card: FC<CardProps & { heading: ReactNode; children: ReactNode }> = ({ cardRef, className, heading, children, ...events }) => (
  <article ref={cardRef} className={className} tabIndex={0} {...events}>
    <h4>{heading}</h4>
    {children}
  </article>
);

/** A field that names another card; the line to that card starts at it. */
const LinkedField: FC<{ fieldRef: (el: HTMLElement | null) => void; label: string; children: ReactNode }> = ({
  fieldRef,
  label,
  children,
}) => (
  <>
    <dt>{label}</dt>
    <dd ref={fieldRef} className="linked">
      {children}
    </dd>
  </>
);

/** The host's name, linked to their Airbnb profile. Plain text when the listing page has never been read. */
export const HostLink: FC<{ id: string | null; name: string | null }> = ({ id, name }) =>
  id ? (
    <a href={`https://www.airbnb.com/users/show/${id}`} target="_blank" rel="noreferrer">
      {title(name) || id}
    </a>
  ) : (
    <span className="muted">{title(name) || 'unknown'}</span>
  );

const ListingCard: FC<CardProps & { c: Case; fieldRef: (field: string) => (el: HTMLElement | null) => void }> = ({
  c,
  fieldRef,
  ...card
}) => (
  <Card {...card} heading="This Airbnb listing">
    {c.photo_url && (
      <img
        key={c.photo_url}
        src={`${c.photo_url}?im_w=480`}
        alt="First photo on the Airbnb listing"
        loading="lazy"
        onError={(e) => e.currentTarget.remove()}
      />
    )}
    <dl>
      <dt>Title</dt>
      <dd>
        <a href={c.listing_url ?? undefined} target="_blank" rel="noreferrer">
          {title(c.listing_name)}
        </a>
      </dd>
      <dt>Host</dt>
      <dd>
        <HostLink id={c.host_id} name={c.host_name} />
      </dd>
      <dt>Type</dt>
      <dd>
        {rentedLabel(c)}
        {c.bedrooms ? `, ${c.bedrooms}` : ''}
        {c.guest_capacity ? `, ${c.guest_capacity} guests` : ''}
      </dd>
      <dt>Map pin</dt>
      <dd>
        {pinLabel(c.listing_pin_is_exact)},{' '}
        <a href={mapsLink(c.listing_lat, c.listing_lng)} target="_blank" rel="noreferrer">
          {c.listing_lat.toFixed(5)}, {c.listing_lng.toFixed(5)}
        </a>
      </dd>
      <dt>Last read</dt>
      <dd>{date(c.listing_seen_date)}</dd>
      {c.registration_id ? (
        <LinkedField fieldRef={fieldRef('shows')} label="Shows id">
          <b>{c.registration_id}</b>
        </LinkedField>
      ) : (
        <>
          <dt>Shows id</dt>
          <dd className="muted">{c.claims_exempt ? 'none, says “Exempt”' : 'none'}</dd>
        </>
      )}
      {c.suggested_registrations.slice(0, MAX_SUGGESTIONS).map((s, i) => (
        <LinkedField key={s.registration_id} fieldRef={fieldRef(`suggests:${s.registration_id}`)} label={i === 0 ? 'May match' : ''}>
          <b>{s.registration_id}</b>
        </LinkedField>
      ))}
    </dl>
  </Card>
);

/** Every active listing the host of a doubtful exemption claim has, and what each shows for an id. */
const HostListingsCard: FC<{ c: Case }> = ({ c }) => (
  <section className="ecard listing sibling">
    <h4>The host's Anchorage listings</h4>
    <p className="claims">{hostClaims(c)}</p>
    <ul className="host-listings">
      {c.host_listings.map((o) => (
        <li key={o.listing_id}>
          <a href={o.url ?? undefined} target="_blank" rel="noreferrer">
            {title(o.name) || o.listing_id}
          </a>{' '}
          {o.listing_id === c.listing_id && <span className="muted">(this listing) </span>}
          <span className={o.claims_exempt ? 'claims-exempt' : 'muted'}>
            {o.registration_id ?? (o.claims_exempt ? 'Says “Exempt”' : o.claims_exempt === false ? 'Shows no id' : 'Not read yet')}
            {o.building_type && `, ${buildingLabel(o.building_type)}`}
          </span>
        </li>
      ))}
    </ul>
  </section>
);

const SiblingCard: FC<CardProps & { o: ListingOnRegistration; registrationId: string; fieldRef: (el: HTMLElement | null) => void }> = ({
  o,
  registrationId,
  fieldRef,
  ...card
}) => (
  <Card {...card} heading="Another listing with this id">
    <dl>
      <dt>Title</dt>
      <dd>
        <a href={o.url ?? undefined} target="_blank" rel="noreferrer">
          {title(o.name)}
        </a>
      </dd>
      <dt>Host</dt>
      <dd>
        <HostLink id={o.host_id} name={o.host_name} />
      </dd>
      <dt>Map pin</dt>
      <dd>
        {pinLabel(o.pin_is_exact)}
        {o.distance_m != null && `, ${distance(o.distance_m)} from the registered address`}
      </dd>
      <LinkedField fieldRef={fieldRef} label="Shows id">
        <b>{registrationId}</b>
      </LinkedField>
    </dl>
  </Card>
);

const RegistrationCard: FC<CardProps & { c: Case; fieldRef: (el: HTMLElement | null) => void }> = ({ c, fieldRef, ...card }) => {
  if (!c.license_url) {
    return (
      <Card {...card} heading={`Registration ${c.registration_id}`}>
        <p className="note">
          {c.registration_id} is on no license page the Muni publishes. The newest id on file is{' '}
          {c.newest_registration_id}.
        </p>
      </Card>
    );
  }
  const placed = c.registered_lat != null && c.registered_lng != null;
  return (
    <Card {...card} heading={`Registration ${c.registration_id}`}>
      <dl>
        <dt>Registration</dt>
        <dd>
          <a href={c.license_url} target="_blank" rel="noreferrer">
            {c.registration_id}
          </a>
          , {c.registration_status}
          {c.issued_date != null && `, issued ${date(c.issued_date)}`}
        </dd>
        <dt>Business name</dt>
        <dd>{title(c.business_name) || <span className="muted">none given</span>}</dd>
        {c.place_source === 'parcel' ? (
          <LinkedField fieldRef={fieldRef} label="Address on license">
            {title(c.registered_address)} <span className="muted">(a parcel id)</span>
          </LinkedField>
        ) : (
          <>
            <dt>Address on license</dt>
            <dd>{title(c.registered_address) || <span className="muted">none given</span>}</dd>
          </>
        )}
        {c.place_source !== 'parcel' && (
          <>
            <dt>On the map at</dt>
            <dd>
              {placed ? (
                <a href={mapsLink(c.registered_lat!, c.registered_lng!)} target="_blank" rel="noreferrer">
                  {title(c.place_address) || 'map'}
                </a>
              ) : (
                <span className="muted">not mapped</span>
              )}
              <span className="place-note">{placeNote(c)}</span>
            </dd>
          </>
        )}
        {c.community_council && (
          <>
            <dt>Community council</dt>
            <dd>{c.community_council}</dd>
          </>
        )}
        {c.distance_m != null && (
          <>
            <dt>Distance</dt>
            <dd>{distance(c.distance_m)}</dd>
          </>
        )}
      </dl>
    </Card>
  );
};

const SuggestionCard: FC<CardProps & { s: Suggestion }> = ({ s, ...card }) => (
  <Card {...card} heading={`Registration ${s.registration_id}`}>
    <dl>
      <dt>Registration</dt>
      <dd>
        <a href={s.license_url ?? undefined} target="_blank" rel="noreferrer">
          {s.registration_id}
        </a>
      </dd>
      <dt>Business name</dt>
      <dd>{title(s.business_name)}</dd>
      <dt>Address</dt>
      <dd>{title(s.address)}</dd>
      <dt>Distance</dt>
      <dd>{distance(s.distance_m)}</dd>
      <dt>Shown by</dt>
      <dd>{s.listings_showing === 0 ? 'no active listing' : `${s.listings_showing} other active ${s.listings_showing === 1 ? 'listing' : 'listings'}`}</dd>
    </dl>
    <p className="note matches">May match the listing: {s.reasons.join('; ')}.</p>
  </Card>
);
