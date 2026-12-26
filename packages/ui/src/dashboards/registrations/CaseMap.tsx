import { boundsOf, EXACT_METERS, pinRadius, placesOf, placesSql, type Bounds, type Place, type PlaceRole } from '@anchorage-housing/registration-problems/places';
import { distance, type Case } from '@anchorage-housing/registration-problems/problems';
import { PIN_OFFSET_METERS } from '@anchorage-housing/registration-problems/sql';
import { useMemo, useState, type FC } from 'react';
import { Segmented } from '../../story/ui';
import { LayerMap } from '../../workspace/LayerMap';
import type { LayerStyle, MapLayer } from '../../workspace/layerStyle';
import { css, EMPTY, TYPE_COLOR, type Rgb } from '../../workspace/palette';
import type { LayerType } from '../../workspace/sources';
import { fixedView } from '../../workspace/view';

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

/** A layer over `places` themselves: a case puts a listing at its Airbnb pin, and the records table may have it at its registered address. */
const layerOf = (noun: string, places: Place[], { type, color, size, fill }: Look, more: Partial<LayerStyle> = {}): MapLayer => ({
  view: fixedView(
    { table: placesSql(places), needs: 'database', noun, type, idKey: 'id', labelKey: 'label', columns: [], mapped: true, defaultSort: { key: 'id', desc: false } },
    'true',
  ),
  style: { shape: 'points', colorBy: null, color, size, fill, opacity: 0.9, ...more },
});

type Shown = 'all' | 'listing' | 'registered';

/** One case on the map: the listing's pin, its registered address, the other listings on its id, and nearby registrations. */
export const CaseMap: FC<{ c: Case }> = ({ c }) => {
  const [shown, setShown] = useState<Shown>('all');
  const places = useMemo(() => placesOf(c), [c]);
  const layers = useMemo(
    () => [
      layerOf('area', places.listing, LOOK.listing, { size: pinRadius(c), inMeters: true, opacity: 0.12, fill: undefined }),
      ...ORDER.filter((role) => places[role].length > 0).map((role) => layerOf(role, places[role], LOOK[role])),
    ],
    [c, places],
  );
  const placed = places.registered.length > 0;
  const fit = useMemo<Bounds>(() => {
    if (shown === 'registered' && placed) return boundsOf(places.registered, PIN_OFFSET_METERS);
    if (shown === 'listing') return boundsOf(places.listing, PIN_OFFSET_METERS);
    return boundsOf([...places.listing, ...places.sibling, ...(placed ? places.registered : [...places.match, ...places.other])], pinRadius(c));
  }, [c, places, placed, shown]);
  return (
    <div className="flex flex-col gap-2 lg:sticky lg:top-4">
      <div className="text-xs">
        <Segmented<Shown>
          label="Show"
          value={shown === 'registered' && !placed ? 'all' : shown}
          options={[
            { value: 'all', label: 'Everything' },
            { value: 'listing', label: 'Airbnb pin' },
            ...(placed ? [{ value: 'registered' as const, label: 'Registered address' }] : []),
          ]}
          onChange={setShown}
        />
      </div>
      <div className="bg-muted relative h-[26rem] overflow-hidden rounded-lg border">
        <LayerMap layers={layers} fit={fit} legend={false} />
      </div>
      <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {KEY.filter((role) => places[role].length > 0).map((role) => {
          const { label, color, fill } = LOOK[role];
          return (
            <li key={role} className="flex items-center gap-1.5">
              <span
                className="size-3 rounded-full"
                style={{ background: fill === 'hollow' ? 'white' : css(color), border: `2px solid ${fill === 'ringed' ? 'rgb(15 23 42)' : css(color)}` }}
              />
              {label}
            </li>
          );
        })}
      </ul>
      <p className="text-muted-foreground text-xs">
        The rental is somewhere in the shaded circle: within about {distance(PIN_OFFSET_METERS)} of an approximate pin, or {distance(EXACT_METERS)} of an exact one.
      </p>
    </div>
  );
};
