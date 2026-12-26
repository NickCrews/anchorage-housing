import { boundsOf, pinRadius, placesOf, type PlaceRole } from '@anchorage-housing/registration-problems/places';
import { distance, type Case } from '@anchorage-housing/registration-problems/problems';
import { FAR_METERS, NEAR_METERS, PIN_OFFSET_METERS } from '@anchorage-housing/registration-problems/sql';
import { useMemo, type FC } from 'react';
import { LayerMap } from '../../workspace/LayerMap';
import type { LayerStyle, MapLayer } from '../../workspace/layerStyle';
import { css, EMPTY, TYPE_COLOR, type Rgb } from '../../workspace/palette';
import type { LayerType } from '../../workspace/sources';
import type { Bounds } from '../../workspace/filters';
import { layerOf } from './parts';

/** How each kind of mark is drawn. */
interface Look {
  label: string;
  color: Rgb;
  size: number;
  fill?: LayerStyle['fill'];
  /** The record a mark opens. */
  type?: LayerType;
}

const ELSEWHERE: Rgb = [194, 65, 12];
const LOOK: Record<PlaceRole, Look> = {
  line: { label: 'The distance between them', color: [71, 85, 105], size: 1.5 },
  other: { label: 'Other registration', color: EMPTY, size: 5, type: 'registration' },
  sibling: { label: 'Other listing showing that number', color: TYPE_COLOR.listing, size: 6, fill: 'hollow', type: 'listing' },
  match: { label: 'Possible registration', color: TYPE_COLOR.registration, size: 7, fill: 'hollow', type: 'registration' },
  best: { label: 'Most likely registration', color: TYPE_COLOR.registration, size: 11, fill: 'ringed', type: 'registration' },
  registered: { label: 'Address of the number shown', color: ELSEWHERE, size: 9, fill: 'ringed', type: 'registration' },
  listing: { label: 'Where Airbnb shows this listing', color: TYPE_COLOR.listing, size: 7, fill: 'ringed', type: 'listing' },
};
/** Bottom to top. */
const ORDER: PlaceRole[] = ['line', 'other', 'sibling', 'registered', 'match', 'best', 'listing'];

/** Where the case's records are: the listing against the address of the number it shows, and close up among the registrations near it. */
export const CaseMap: FC<{ c: Case }> = ({ c }) => {
  const places = useMemo(() => placesOf(c), [c]);
  const layers = useMemo(
    () => [
      layerOf('area', places.listing, { color: LOOK.listing.color, size: pinRadius(c), inMeters: true, opacity: 0.12 }),
      ...ORDER.filter((role) => places[role].length > 0).map((role) => {
        const { color, size, fill, type } = LOOK[role];
        return layerOf(role, places[role], { color, size, fill }, type);
      }),
    ],
    [c, places],
  );
  const wide = useMemo(() => boundsOf([...places.listing, ...places.registered], pinRadius(c)), [c, places]);
  const near = useMemo(() => {
    const fits = [...places.best, ...places.match];
    return fits.length > 0 ? boundsOf([...places.listing, ...fits], pinRadius(c)) : boundsOf(places.listing, NEAR_METERS);
  }, [c, places]);
  const has = (roles: PlaceRole[]) => roles.filter((role) => places[role].length > 0);
  const siblingElsewhere = c.listings_on_registration.some((o) => o.listing_id !== c.listing_id && (o.distance_m ?? 0) > FAR_METERS);
  const apart = places.line.length > 0;
  return (
    <div className="space-y-2">
      <div className={apart ? 'grid gap-4 sm:grid-cols-2' : ''}>
        {apart && <Figure title={`The two places, ${distance(c.distance_m)} apart`} layers={layers} fit={wide} roles={['listing', 'registered', ...(siblingElsewhere ? (['sibling'] as const) : [])]} />}
        <Figure
          title="Close up: registrations near the listing"
          layers={layers}
          fit={near}
          roles={has(['listing', 'best', 'match', 'other'])}
        />
      </div>
      {!c.listing_pin_is_exact && (
        <p className="text-muted-foreground text-xs">
          Airbnb hides this rental's exact location. It is somewhere in the shaded circle, up to {distance(PIN_OFFSET_METERS)} from the dot.
        </p>
      )}
    </div>
  );
};

const Figure: FC<{ title: string; layers: MapLayer[]; fit: Bounds; roles: PlaceRole[] }> = ({ title, layers, fit, roles }) => (
  <figure className="flex min-w-0 flex-col gap-1.5">
    <figcaption className="text-xs font-medium">{title}</figcaption>
    <div className="bg-muted relative h-64 overflow-hidden rounded-md border">
      <LayerMap layers={layers} fit={fit} legend={false} />
    </div>
    <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {roles.map((role) => {
        const { label, color, fill } = LOOK[role];
        return (
          <span key={role} className="flex items-center gap-1.5">
            <span
              className="size-3 rounded-full"
              style={{ background: fill === 'hollow' ? 'white' : css(color), border: `2px solid ${fill === 'ringed' ? 'rgb(15 23 42)' : css(color)}` }}
            />
            {label}
          </span>
        );
      })}
    </div>
  </figure>
);
