/** Where a case's records are, for its map. */
import { distance, title, type Case } from './problems.ts';
import { NEAR_METERS, PIN_OFFSET_METERS } from './sql.ts';

/** One mark: a record, and where this case puts it. */
export interface Place {
  id: string;
  label: string;
  lng: number;
  lat: number;
}

/** What a mark is to the case. */
export type PlaceRole =
  /** The listing's own pin. */
  | 'listing'
  /** Another listing that shows the same id. */
  | 'sibling'
  /** The address of the registration the listing shows. */
  | 'registered'
  /** The registration near the pin that is most likely the listing's. */
  | 'best'
  /** Another that may be. */
  | 'match'
  /** Any other registration near the pin. */
  | 'other'
  /** The dots of a line from the pin to the registered address. */
  | 'line';

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** How far from its pin a listing with an exact one may be. */
export const EXACT_METERS = 50;

/** How far from its pin the rental may be. */
export const pinRadius = (c: Case) => (c.listing_pin_is_exact ? EXACT_METERS : PIN_OFFSET_METERS);

const LINE_DOTS = 40;

/** Every mark on the case's map. The line is drawn only when the two ends are too far apart to see as one place. */
export function placesOf(c: Case): Record<PlaceRole, Place[]> {
  const listing: Place = { id: c.listing_id, label: title(c.listing_name), lng: c.listing_lng, lat: c.listing_lat };
  const registered: Place | null =
    c.registration_id !== null && c.registered_lat !== null && c.registered_lng !== null
      ? { id: c.registration_id, label: title(c.registered_address), lng: c.registered_lng, lat: c.registered_lat }
      : null;
  const fits = new Set(c.suggested_registrations.map((r) => r.registration_id));
  const near = (role: 'best' | 'match' | 'other') =>
    c.registrations_near_listing
      .filter((r) => role === (r.registration_id === c.best?.registration_id ? 'best' : fits.has(r.registration_id) ? 'match' : 'other'))
      .map((r) => ({ id: r.registration_id, label: title(r.address), lng: r.lng, lat: r.lat }));
  const line =
    registered && c.distance_m !== null && c.distance_m > NEAR_METERS
      ? Array.from({ length: LINE_DOTS }, (_, i) => {
          const share = (i + 1) / (LINE_DOTS + 1);
          return {
            id: String(i),
            label: `${distance(c.distance_m)} from where Airbnb shows it to the registered address`,
            lng: listing.lng + share * (registered.lng - listing.lng),
            lat: listing.lat + share * (registered.lat - listing.lat),
          };
        })
      : [];
  return {
    listing: [listing],
    sibling: c.listings_on_registration
      .filter((o) => o.listing_id !== c.listing_id)
      .map((o) => ({ id: o.listing_id, label: title(o.name), lng: o.lng, lat: o.lat })),
    registered: registered ? [registered] : [],
    best: near('best'),
    match: near('match'),
    other: near('other'),
    line,
  };
}

const METERS_PER_DEGREE = 111_320;

/** The part of the map that holds every place and everything within `around` meters of one. */
export function boundsOf(places: readonly (Pick<Place, 'lng' | 'lat'> & Partial<Place>)[], around: number): Bounds {
  const lat = around / METERS_PER_DEGREE;
  const lng = lat / Math.cos(((places[0]?.lat ?? 0) * Math.PI) / 180);
  return {
    west: Math.min(...places.map((p) => p.lng)) - lng,
    south: Math.min(...places.map((p) => p.lat)) - lat,
    east: Math.max(...places.map((p) => p.lng)) + lng,
    north: Math.max(...places.map((p) => p.lat)) + lat,
  };
}

const text = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** Places as a table to select from, with `id`, `label`, `lng` and `lat`. */
export const placesSql = (places: readonly Place[]) =>
  `(SELECT * FROM (VALUES ${places.map((p) => `(${text(p.id)}, ${text(p.label)}, ${p.lng}::DOUBLE, ${p.lat}::DOUBLE)`).join(', ')}) v(id, label, lng, lat)) places`;
