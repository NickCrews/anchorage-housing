import { pinLabel } from '@anchorage-housing/registration-problems/export';
import {
  buildingLabel,
  distance,
  hostClaims,
  parcelId,
  placeNote,
  rentedLabel,
  title,
  type Case,
  type Suggestion,
} from '@anchorage-housing/registration-problems/problems';
import { NEAR_METERS, type ListingOnRegistration } from '@anchorage-housing/registration-problems/sql';
import { useCallback, useLayoutEffect, useRef, useState, type FC, type ReactNode } from 'react';
import { longDate } from '../../format';
import { RecordBadge } from '../../records/Badge';
import { clearHovered, setHovered, useHovered } from '../../workspace/hover';
import { css, TYPE_COLOR } from '../../workspace/palette';
import type { LayerType } from '../../workspace/sources';
import { HostLink, ListingLink, Out, RegistrationLink } from './parts';

/** The records of a case by type and id, as the pointer's record is known. */
const keyOf = (type: LayerType, id: string) => `${type}:${id}`;

const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/**
 * A line from a field on one card to the card it names. `shows`: a listing
 * shows that registration's id. `suggests`: a registration near the listing
 * that matches it by name. `parcel`: the license's address is that parcel's id.
 */
type LinkKind = 'shows' | 'suggests' | 'parcel';
type Link = { from: string; field: string; to: string; kind: LinkKind };

const LINK_COLOR: Record<LinkKind, string> = { shows: 'rgb(71 85 105)', suggests: css(TYPE_COLOR.registration), parcel: css(TYPE_COLOR.parcel) };

/** How many other listings on the id and matching registrations get a card; the map shows them all. */
const MAX_SIBLINGS = 4;
const MAX_SUGGESTIONS = 3;

/**
 * The case as cards: the Airbnb listings on the left, the Muni records on the
 * right, and a dotted line from each field that names another record to that
 * record's card. Hovering a card highlights it, its lines and its pin.
 */
export const CaseDiagram: FC<{ c: Case }> = ({ c }) => {
  const pointed = useHovered();
  const container = useRef<HTMLDivElement | null>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const [paths, setPaths] = useState<{ link: Link; d: string; start: [number, number] }[]>([]);

  const siblings = c.registration_id
    ? c.listings_on_registration.filter((o) => o.listing_id !== c.listing_id).slice(0, MAX_SIBLINGS)
    : [];
  const moreSiblings = c.registration_id ? c.listings_on_registration.length - 1 - siblings.length : 0;
  const suggestions = c.suggested_registrations.slice(0, MAX_SUGGESTIONS);
  const me = keyOf('listing', c.listing_id);
  const shown = c.registration_id ? keyOf('registration', c.registration_id) : null;
  const parcel = c.place_source === 'parcel' && c.place_parcel_id ? keyOf('parcel', c.place_parcel_id) : null;

  const links: Link[] = [];
  if (shown) links.push({ from: me, field: 'shows', to: shown, kind: 'shows' });
  for (const s of suggestions) links.push({ from: me, field: `suggests:${s.registration_id}`, to: keyOf('registration', s.registration_id), kind: 'suggests' });
  if (shown && parcel) links.push({ from: shown, field: 'address', to: parcel, kind: 'parcel' });
  if (shown) for (const o of siblings) links.push({ from: keyOf('listing', o.listing_id), field: 'shows', to: shown, kind: 'shows' });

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
    for (const el of root.querySelectorAll('article')) observer.observe(el);
    window.addEventListener('resize', draw);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', draw);
    };
  }, [linksKey]);

  const lit = new Set(pointed ? [`${pointed.type}:${pointed.id}`] : []);
  // The registration's mark is at its parcel, so the two light up together.
  if (shown && parcel && (lit.has(shown) || lit.has(parcel))) lit.add(shown).add(parcel);
  const cards = [me, shown, parcel, ...suggestions.map((s) => keyOf('registration', s.registration_id)), ...siblings.map((o) => keyOf('listing', o.listing_id))];
  const hovering = cards.some((key) => key !== null && lit.has(key));

  /** What a card needs to be found by its lines, and to point its record out on the map. */
  const card = (type: LayerType, id: string, place?: { lng: number; lat: number }): CardProps => {
    const key = keyOf(type, id);
    const point = () => setHovered({ on: 'table', type, id, place });
    const leave = () => clearHovered('table');
    return {
      type,
      cardRef: ref(`card:${key}`),
      state: lit.has(key) ? 'lit' : hovering ? 'dim' : null,
      onMouseEnter: point,
      onMouseLeave: leave,
      onFocus: point,
      onBlur: leave,
    };
  };
  const registeredPlace = c.registered_lat !== null && c.registered_lng !== null ? { lng: c.registered_lng, lat: c.registered_lat } : undefined;

  return (
    <div className="relative grid items-start gap-y-3.5 text-xs sm:grid-cols-2 sm:gap-x-12 sm:pr-8" ref={container}>
      <svg className="pointer-events-none absolute inset-0 z-[2] hidden h-full w-full overflow-visible sm:block" aria-hidden>
        <defs>
          {(['shows', 'suggests', 'parcel'] as const).map((kind) => (
            <marker key={kind} id={`arrow-${kind}`} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={LINK_COLOR[kind]} />
            </marker>
          ))}
        </defs>
        {paths.map(({ link, d, start }) => {
          const on = lit.has(link.from) || lit.has(link.to);
          return (
            <g key={`${link.from}-${link.field}-${link.to}`} opacity={hovering && !on ? 0.25 : 1}>
              <circle cx={start[0]} cy={start[1]} r={3} fill={LINK_COLOR[link.kind]} />
              <path d={d} fill="none" stroke={LINK_COLOR[link.kind]} strokeWidth={on ? 3 : 1.75} strokeDasharray="2 4" strokeLinecap="round" markerEnd={`url(#arrow-${link.kind})`} />
            </g>
          );
        })}
      </svg>

      <Column heading="On Airbnb">
        <ListingCard c={c} fieldRef={(field) => ref(`field:${me}:${field}`)} {...card('listing', c.listing_id, { lng: c.listing_lng, lat: c.listing_lat })} />
        {c.host_listings.length > 0 && <HostListingsCard c={c} />}
        {siblings.map((o) => (
          <SiblingCard
            key={o.listing_id}
            o={o}
            registrationId={c.registration_id!}
            fieldRef={ref(`field:${keyOf('listing', o.listing_id)}:shows`)}
            {...card('listing', o.listing_id, { lng: o.lng, lat: o.lat })}
          />
        ))}
        {moreSiblings > 0 && (
          <p className="text-muted-foreground">
            {moreSiblings} more {moreSiblings === 1 ? 'listing shows' : 'listings show'} {c.registration_id}; see the map.
          </p>
        )}
      </Column>

      <Column heading="Muni records">
        {c.registration_id && <RegistrationCard c={c} fieldRef={ref(`field:${shown}:address`)} {...card('registration', c.registration_id, registeredPlace)} />}
        {parcel && (
          <Card heading="Parcel record" {...card('parcel', c.place_parcel_id!)}>
            <Fields>
              <Field label="Parcel">
                <RecordBadge type="parcel" id={c.place_parcel_id!} label={parcelId(c.place_parcel_id)} />
              </Field>
              <Field label="Address">{title(c.place_address) || <Faint>none</Faint>}</Field>
              {registeredPlace && (
                <Field label="Center">
                  <Coordinates {...registeredPlace} />
                </Field>
              )}
              {c.place_parcel_land_use && <Field label="Land use">{c.place_parcel_land_use}</Field>}
            </Fields>
            <p className="text-muted-foreground mt-1.5">The registration is mapped to this parcel's center.</p>
          </Card>
        )}
        {suggestions.map((s) => (
          <SuggestionCard key={s.registration_id} s={s} {...card('registration', s.registration_id, { lng: s.lng, lat: s.lat })} />
        ))}
        {!shown && suggestions.length === 0 && (
          <p className="text-muted-foreground">
            The listing names no registration, and no registration within {distance(NEAR_METERS)} matches it by name.
          </p>
        )}
      </Column>
    </div>
  );
};

const Column: FC<{ heading: string; children: ReactNode }> = ({ heading, children }) => (
  <div className="flex min-w-0 flex-col gap-3.5">
    <h4 className="text-muted-foreground font-semibold">{heading}</h4>
    {children}
  </div>
);

interface CardProps {
  type: LayerType;
  cardRef: (el: HTMLElement | null) => void;
  /** Whether the pointer is on its record, or on another one of the case. */
  state: 'lit' | 'dim' | null;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: () => void;
  onBlur: () => void;
}

const CARD = 'bg-card min-w-0 rounded-lg border border-l-4 px-3 py-2.5';

const Card: FC<CardProps & { heading: ReactNode; children: ReactNode }> = ({ type, cardRef, state, heading, children, ...events }) => (
  <article
    ref={cardRef}
    tabIndex={0}
    className={`${CARD} relative z-[1] outline-none transition ${state === 'lit' ? 'ring-3 ring-amber-300' : state === 'dim' ? 'opacity-55' : ''}`}
    style={{ borderLeftColor: css(TYPE_COLOR[type]) }}
    {...events}
  >
    <h5 className="mb-1.5 font-semibold">{heading}</h5>
    {children}
  </article>
);

const Fields: FC<{ children: ReactNode }> = ({ children }) => <dl className="grid grid-cols-[minmax(5.5em,max-content)_minmax(0,1fr)] gap-x-2.5 gap-y-1">{children}</dl>;

/** A field. One that names another card has `fieldRef`, and the line to that card starts at it. */
const Field: FC<{ label: string; fieldRef?: (el: HTMLElement | null) => void; children: ReactNode }> = ({ label, fieldRef, children }) => (
  <>
    <dt className="text-muted-foreground">{label}</dt>
    <dd ref={fieldRef} className="min-w-0 break-words">
      {children}
    </dd>
  </>
);

const Faint: FC<{ children: ReactNode }> = ({ children }) => <span className="text-muted-foreground">{children}</span>;

/** An id that names another card. */
const Named: FC<{ children: ReactNode }> = ({ children }) => <b className="bg-muted border-muted-foreground rounded border border-dotted px-1 font-semibold">{children}</b>;

const Coordinates: FC<{ lat: number; lng: number }> = ({ lat, lng }) => (
  <Out href={mapsLink(lat, lng)}>
    {lat.toFixed(5)}, {lng.toFixed(5)}
  </Out>
);

const ListingCard: FC<CardProps & { c: Case; fieldRef: (field: string) => (el: HTMLElement | null) => void }> = ({ c, fieldRef, ...card }) => (
  <Card {...card} heading="This Airbnb listing">
    {c.photo_url && (
      <img
        key={c.photo_url}
        src={`${c.photo_url}?im_w=480`}
        alt="First photo on the Airbnb listing"
        loading="lazy"
        onError={(e) => (e.currentTarget.hidden = true)}
        className="bg-muted mb-2 aspect-[3/2] max-h-40 w-full rounded object-cover"
      />
    )}
    <Fields>
      <Field label="Listing">
        <ListingLink id={c.listing_id} name={c.listing_name} url={c.listing_url} />
      </Field>
      <Field label="Host">
        <HostLink id={c.host_id} name={c.host_name} />
      </Field>
      <Field label="Type">
        {rentedLabel(c)}
        {c.bedrooms ? `, ${c.bedrooms}` : ''}
        {c.guest_capacity ? `, ${c.guest_capacity} guests` : ''}
      </Field>
      <Field label="Map pin">
        {pinLabel(c.listing_pin_is_exact)}, <Coordinates lat={c.listing_lat} lng={c.listing_lng} />
      </Field>
      {c.listing_seen_date !== null && <Field label="Last read">{longDate(c.listing_seen_date)}</Field>}
      {c.registration_id ? (
        <Field label="Shows id" fieldRef={fieldRef('shows')}>
          <Named>{c.registration_id}</Named>
        </Field>
      ) : (
        <Field label="Shows id">
          <Faint>{c.claims_exempt ? 'none, says “Exempt”' : 'none'}</Faint>
        </Field>
      )}
      {c.suggested_registrations.slice(0, MAX_SUGGESTIONS).map((s, i) => (
        <Field key={s.registration_id} label={i === 0 ? 'May match' : ''} fieldRef={fieldRef(`suggests:${s.registration_id}`)}>
          <Named>{s.registration_id}</Named>
        </Field>
      ))}
    </Fields>
  </Card>
);

/** Every active listing the host of a doubtful exemption claim has, and what each shows for an id. */
const HostListingsCard: FC<{ c: Case }> = ({ c }) => (
  <section className={CARD} style={{ borderLeftColor: css(TYPE_COLOR.host) }}>
    <h5 className="mb-1.5 font-semibold">The host's Anchorage listings</h5>
    <p className="mb-1.5">{hostClaims(c)}</p>
    <ul className="max-h-64 space-y-1.5 overflow-y-auto">
      {c.host_listings.map((o) => (
        <li key={o.listing_id}>
          <ListingLink id={o.listing_id} name={o.name} url={o.url} /> {o.listing_id === c.listing_id && <Faint>(this listing) </Faint>}
          <span className={o.claims_exempt ? 'font-medium' : 'text-muted-foreground'}>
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
    <Fields>
      <Field label="Listing">
        <ListingLink id={o.listing_id} name={o.name} url={o.url} />
      </Field>
      <Field label="Host">
        <HostLink id={o.host_id} name={o.host_name} />
      </Field>
      <Field label="Map pin">
        {pinLabel(o.pin_is_exact)}
        {o.distance_m !== null && `, ${distance(o.distance_m)} from the registered address`}
      </Field>
      <Field label="Shows id" fieldRef={fieldRef}>
        <Named>{registrationId}</Named>
      </Field>
    </Fields>
  </Card>
);

const RegistrationCard: FC<CardProps & { c: Case; fieldRef: (el: HTMLElement | null) => void }> = ({ c, fieldRef, ...card }) => {
  if (!c.license_url) {
    return (
      <Card {...card} heading={`Registration ${c.registration_id}`}>
        <p className="text-muted-foreground">
          {c.registration_id} is on no license page the Muni publishes. The newest id on file is {c.newest_registration_id}.
        </p>
      </Card>
    );
  }
  const byParcel = c.place_source === 'parcel';
  return (
    <Card {...card} heading={`Registration ${c.registration_id}`}>
      <Fields>
        <Field label="Registration">
          <RegistrationLink id={c.registration_id!} url={c.license_url} />
        </Field>
        <Field label="Status">
          {c.registration_status}
          {c.issued_date !== null && `, issued ${longDate(c.issued_date)}`}
        </Field>
        <Field label="Business name">{title(c.business_name) || <Faint>none given</Faint>}</Field>
        <Field label="Address on license" fieldRef={byParcel ? fieldRef : undefined}>
          {title(c.registered_address) || <Faint>none given</Faint>} {byParcel && <Faint>(a parcel id)</Faint>}
        </Field>
        {!byParcel && (
          <Field label="On the map at">
            {c.registered_lat !== null && c.registered_lng !== null ? (
              <Out href={mapsLink(c.registered_lat, c.registered_lng)}>{title(c.place_address) || 'map'}</Out>
            ) : (
              <Faint>not mapped</Faint>
            )}
            <span className="text-muted-foreground mt-0.5 block">{placeNote(c)}</span>
          </Field>
        )}
        {c.community_council && <Field label="Community council">{c.community_council}</Field>}
        {c.distance_m !== null && <Field label="Distance">{distance(c.distance_m)}</Field>}
      </Fields>
    </Card>
  );
};

const SuggestionCard: FC<CardProps & { s: Suggestion }> = ({ s, ...card }) => (
  <Card {...card} heading={`Registration ${s.registration_id}`}>
    <Fields>
      <Field label="Registration">
        <RegistrationLink id={s.registration_id} url={s.license_url} />
      </Field>
      <Field label="Business name">{title(s.business_name)}</Field>
      <Field label="Address">{title(s.address)}</Field>
      <Field label="Distance">{distance(s.distance_m)}</Field>
      <Field label="Shown by">{s.listings_showing === 0 ? 'no active listing' : `${s.listings_showing} other active ${s.listings_showing === 1 ? 'listing' : 'listings'}`}</Field>
    </Fields>
    <p className="mt-1.5 font-medium">May match the listing: {s.reasons.join('; ')}.</p>
  </Card>
);
