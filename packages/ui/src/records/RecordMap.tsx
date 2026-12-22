import { useEffect, useMemo, useState, type FC } from 'react';
import type { Bounds } from '../workspace/filters';
import { LayerMap } from '../workspace/LayerMap';
import type { MapLayer } from '../workspace/layerStyle';
import { TYPE_COLOR } from '../workspace/palette';
import { RECORD_SOURCES, type LayerType } from '../workspace/sources';
import { fixedView } from '../workspace/view';
import { queryRows, sqlString, type Row } from './sql';
import { RECORDS, type RecordType } from './types';

/** The fields whose records give a type its place on the map, bottom to top, each under the record itself if it has a place too. */
const SHOWN: Record<RecordType, { type: LayerType; keys: string[] }[]> = {
  parcel: [{ type: 'parcel', keys: ['id'] }],
  dwelling: [{ type: 'parcel', keys: ['parcel_id'] }, { type: 'dwelling', keys: ['id'] }],
  registration: [{ type: 'parcel', keys: ['parcel_id'] }, { type: 'registration', keys: ['id'] }],
  listing: [{ type: 'listing', keys: ['id'] }],
  host: [{ type: 'listing', keys: ['listing_ids'] }],
  entity: [{ type: 'parcel', keys: ['parcel_ids'] }, { type: 'dwelling', keys: ['owned_dwelling_ids', 'hosted_dwelling_ids'] }],
};

/** What part of the map holds every one of `layers`' records; null when none has a place. */
async function boundsOfAll(layers: MapLayer[]): Promise<Bounds | null> {
  const places = layers.map(({ view }) => `SELECT lng, lat FROM ${view.source.table} WHERE ${view.predicate}`).join(' UNION ALL ');
  const [row] = await queryRows(`SELECT min(lng)::DOUBLE AS west, min(lat)::DOUBLE AS south, max(lng)::DOUBLE AS east, max(lat)::DOUBLE AS north FROM (${places})`);
  return row?.west == null ? null : (row as unknown as Bounds);
}

/** Where a record is: its own place, or for a host, person or company, the places of what they have. */
export const RecordMap: FC<{ type: RecordType; row: Row }> = ({ type, row }) => {
  const layers = useMemo<MapLayer[]>(
    () =>
      SHOWN[type].flatMap(({ type: shown, keys }) => {
        const ids = [...new Set(keys.flatMap((key) => (row[key] ?? []) as string | string[]).map(String))];
        if (ids.length === 0) return [];
        const outline = shown === 'parcel';
        return {
          view: fixedView(RECORD_SOURCES[shown], `id IN (${ids.map(sqlString).join(', ')})`),
          style: { shape: outline ? 'outlines' : 'points', colorBy: null, color: TYPE_COLOR[shown], size: outline ? 4 : 7, opacity: outline ? 0.4 : 0.9 },
        };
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

  if (fit === null) return <p className="text-muted-foreground mb-4 text-xs">This {RECORDS[type].singular.toLowerCase()} has no known location.</p>;
  return (
    <div className="bg-muted relative mb-5 h-64 overflow-hidden rounded-md border">{fit && <LayerMap layers={layers} fit={fit} legend={type === 'entity'} />}</div>
  );
};
