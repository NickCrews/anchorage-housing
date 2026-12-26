import { boundsOf, pinRadius, placesOf, type PlaceRole } from '@anchorage-housing/registration-problems/places';
import type { Case } from '@anchorage-housing/registration-problems/problems';
import { useMemo, type FC } from 'react';
import { LayerMap } from '../../workspace/LayerMap';
import type { LayerStyle } from '../../workspace/layerStyle';
import { css, EMPTY, TYPE_COLOR, type Rgb } from '../../workspace/palette';
import type { LayerType } from '../../workspace/sources';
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

const LOOK: Record<PlaceRole, Look> = {
  line: { label: 'From the pin to the registered address', color: [71, 85, 105], size: 1.5 },
  other: { label: 'Other registrations nearby', color: EMPTY, size: 5, type: 'registration' },
  sibling: { label: 'Other listings with this id', color: TYPE_COLOR.listing, size: 6, fill: 'hollow', type: 'listing' },
  match: { label: 'Nearby registration that may match', color: TYPE_COLOR.registration, size: 7, fill: 'hollow', type: 'registration' },
  registered: { label: 'Registered address', color: TYPE_COLOR.registration, size: 9, fill: 'ringed', type: 'registration' },
  listing: { label: 'This listing', color: TYPE_COLOR.listing, size: 8, fill: 'ringed', type: 'listing' },
};
/** Bottom to top. */
const ORDER: PlaceRole[] = ['line', 'other', 'sibling', 'match', 'registered', 'listing'];
/** In the order of the key. */
const KEY: PlaceRole[] = ['listing', 'registered', 'sibling', 'match', 'other'];

/** One case on the map: the listing's pin, its registered address, the other listings on its id, and nearby registrations. */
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
  const fit = useMemo(() => {
    const { listing, sibling, registered, match, other } = places;
    return boundsOf([...listing, ...sibling, ...(registered.length > 0 ? registered : [...match, ...other])], pinRadius(c));
  }, [c, places]);
  return (
    <figure className="flex flex-col gap-2">
      <div className="bg-muted relative h-72 overflow-hidden rounded-md border">
        <LayerMap layers={layers} fit={fit} legend={false} />
      </div>
      <figcaption className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {KEY.filter((role) => places[role].length > 0).map((role) => {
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
        {places.line.length === 0 && <span>The rental is somewhere in the shaded circle.</span>}
      </figcaption>
    </figure>
  );
};
