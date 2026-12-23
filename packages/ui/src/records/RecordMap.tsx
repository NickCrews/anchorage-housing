import { useEffect, useMemo, useState, type FC } from 'react';
import type { Bounds } from '../workspace/filters';
import { LayerMap } from '../workspace/LayerMap';
import type { MapLayer } from '../workspace/layerStyle';
import { TYPE_COLOR } from '../workspace/palette';
import { RECORD_SOURCES, type LayerType } from '../workspace/sources';
import { fixedView } from '../workspace/view';
import { queryRows, sqlString, type Row } from './sql';
import { isEntity, RECORDS, type RecordType } from './types';

const OWNED_AND_HOSTED: { type: LayerType; keys: string[] }[] = [{ type: 'parcel', keys: ['parcel_ids'] }, { type: 'dwelling', keys: ['owned_dwelling_ids', 'hosted_dwelling_ids'] }];
/** The fields whose records give a type its place on the map, bottom to top, each under the record itself if it has a place too. */
const SHOWN: Record<RecordType, { type: LayerType; keys: string[] }[]> = {
  parcel: [{ type: 'parcel', keys: ['id'] }],
  dwelling: [{ type: 'parcel', keys: ['parcel_id'] }, { type: 'dwelling', keys: ['id'] }],
  registration: [{ type: 'parcel', keys: ['parcel_id'] }, { type: 'registration', keys: ['id'] }],
  listing: [{ type: 'listing', keys: ['id'] }],
  host: [{ type: 'listing', keys: ['listing_ids'] }],
  person: OWNED_AND_HOSTED,
  company: OWNED_AND_HOSTED,
  voter: [],
  filing: [{ type: 'parcel', keys: ['parcel_ids'] }],
};

/** About how far Airbnb moves the pin of a listing whose spot it hides, at most. */
const HIDDEN_WITHIN_METERS = 135;
const METERS_PER_DEGREE = 111_320;

/** What part of the map holds every one of `layers`' records, and all of an area drawn around one; null when none has a place. */
async function boundsOfAll(layers: MapLayer[]): Promise<Bounds | null> {
  const places = layers
    .map(({ view, style }) => `SELECT lng, lat, ${style.inMeters ? style.size / METERS_PER_DEGREE : 0} AS around FROM ${view.source.table} WHERE ${view.predicate}`)
    .join(' UNION ALL ');
  // A degree of longitude is shorter than one of latitude.
  const across = 'around / cos(radians(lat))';
  const [row] = await queryRows(`SELECT min(lng - ${across})::DOUBLE AS west, min(lat - around)::DOUBLE AS south, max(lng + ${across})::DOUBLE AS east, max(lat + around)::DOUBLE AS north FROM (${places})`);
  return row?.west == null ? null : (row as unknown as Bounds);
}

/** Where a record is: its own place, or for a host, person or company, the places of what they have. A listing whose exact spot is unknown is a circle it is somewhere inside. */
export const RecordMap: FC<{ type: RecordType; row: Row }> = ({ type, row }) => {
  const layers = useMemo<MapLayer[]>(
    () =>
      SHOWN[type].flatMap(({ type: shown, keys }) => {
        const ids = [...new Set(keys.flatMap((key) => (row[key] ?? []) as string | string[]).map(String))];
        if (ids.length === 0) return [];
        const outline = shown === 'parcel';
        const chosen = `id IN (${ids.map(sqlString).join(', ')})`;
        const source = RECORD_SOURCES[shown];
        const color = TYPE_COLOR[shown];
        const marks: MapLayer = {
          view: fixedView(source, shown === 'listing' ? `${chosen} AND NOT location_is_approximate` : chosen),
          style: { shape: outline ? 'outlines' : 'points', colorBy: null, color, size: outline ? 4 : 7, opacity: outline ? 0.4 : 0.9 },
        };
        if (shown !== 'listing') return [marks];
        // A map tells its layers apart by their nouns.
        const areas: MapLayer = {
          view: fixedView({ ...source, noun: 'approximate listings' }, `${chosen} AND location_is_approximate`),
          style: { shape: 'points', colorBy: null, color, size: HIDDEN_WITHIN_METERS, inMeters: true, opacity: 0.25 },
        };
        return [areas, marks];
      }),
    [type, row],
  );
  const [fit, setFit] = useState<Bounds | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    (layers.length ? boundsOfAll(layers) : Promise.resolve(null)).then(
      (bounds) => live && setFit(bounds),
      () => live && setFit(null),
    );
    return () => {
      live = false;
    };
  }, [layers]);

  if (SHOWN[type].length === 0) return null;
  if (fit === null) return <p className="text-muted-foreground mb-4 text-xs">This {RECORDS[type].singular.toLowerCase()} has no known location.</p>;
  return (
    <div className="mb-5">
      <div className="bg-muted relative h-64 overflow-hidden rounded-md border">{fit && <LayerMap layers={layers} fit={fit} legend={isEntity(type)} />}</div>
      {type === 'listing' && row.location_is_approximate === true && (
        <p className="text-muted-foreground mt-1 text-xs">Somewhere in this circle. Airbnb hides the exact spot, and the listing leads to no registered address.</p>
      )}
    </div>
  );
};
