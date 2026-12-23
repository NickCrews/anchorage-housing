import { useEffect, useReducer, useState, type FC } from 'react';
import { queryRows, sqlString } from '../records/sql';
import type { RecordType } from '../records/types';
import { linkedIds, useHovered, type Hovered } from './hover';
import { decodeWkb, type Polygon } from './parcelShapes';

/** What the workspace uses of the MapLibre map under `DeckJsonMap`. */
export interface MapInstance {
  getBounds(): { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number };
  getCanvas(): HTMLCanvasElement;
  fitBounds(bounds: [[number, number], [number, number]], options: { padding: number; maxZoom: number; duration: number }): void;
  project(at: [number, number]): { x: number; y: number };
  on(event: 'move', listener: () => void): void;
  off(event: 'move', listener: () => void): void;
}

interface Places {
  points: [lng: number, lat: number][];
  outlines: Polygon[];
}

/** Records with no place of their own are shown by these linked records' places. */
const SHOWN_BY: Partial<Record<RecordType, RecordType>> = { host: 'listing', person: 'dwelling', company: 'dwelling', filing: 'parcel' };
const TABLE: Record<RecordType, string> = {
  dwelling: 'records_dwellings',
  listing: 'records_listings',
  registration: 'records_registrations',
  parcel: 'records_parcels',
  host: 'records_hosts',
  person: 'records_people',
  company: 'records_companies',
  voter: 'records_voters',
  filing: 'records_filings',
};

async function placesOf({ type, id, row, source }: Hovered): Promise<Places> {
  if (type === 'parcel') {
    const [shape] = await queryRows(`SELECT geom FROM parcel_shapes WHERE parcel_id = ${sqlString(id)}`);
    if (shape?.geom) return { points: [], outlines: decodeWkb(shape.geom as Uint8Array) };
  }
  const by = SHOWN_BY[type];
  const ids = by ? (row && source ? linkedIds(source, row, by) : []) : [id];
  if (ids.length === 0) return { points: [], outlines: [] };
  const located = !by && row?.lng != null && row.lat != null;
  const rows = located
    ? [row]
    : await queryRows(`SELECT DISTINCT lng, lat FROM ${TABLE[by ?? type]} WHERE id IN (${ids.map(sqlString).join(', ')}) AND lng IS NOT NULL AND lat IS NOT NULL`);
  return { points: rows.map((r) => [Number(r.lng), Number(r.lat)]), outlines: [] };
}

/**
 * Marks the record under the reader's pointer over the map: a parcel by its
 * outline, a host, person or company by all of its places, anything else by a ring.
 * It is an SVG over the map because adding a deck layer blinks the others.
 */
export const Highlight: FC<{ map: MapInstance }> = ({ map }) => {
  const hovered = useHovered();
  const [places, setPlaces] = useState<Places | null>(null);
  useEffect(() => {
    if (!hovered) return setPlaces(null);
    let live = true;
    placesOf(hovered).then(
      (found) => live && setPlaces(found),
      () => live && setPlaces(null),
    );
    return () => {
      live = false;
    };
  }, [hovered]);

  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!places) return;
    map.on('move', redraw);
    return () => map.off('move', redraw);
  }, [map, places]);
  if (!places) return null;

  const at = (lng: number, lat: number) => map.project([lng, lat]);
  const path = (ring: Float64Array) => {
    const steps: string[] = [];
    for (let i = 0; i < ring.length; i += 2) {
      const { x, y } = at(ring[i]!, ring[i + 1]!);
      steps.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return `M${steps.join('L')}Z`;
  };
  // A lot too small to see at this zoom gets a ring instead.
  const small = (polygon: Polygon) => {
    const ring = polygon[0]!;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < ring.length; i += 2) {
      const { x, y } = at(ring[i]!, ring[i + 1]!);
      xs.push(x);
      ys.push(y);
    }
    return Math.max(...xs) - Math.min(...xs) < 12 && Math.max(...ys) - Math.min(...ys) < 12;
  };
  const rings = [...places.points, ...places.outlines.filter(small).map((p): [number, number] => [p[0]![0]!, p[0]![1]!])];
  return (
    <svg className="pointer-events-none absolute inset-0 z-[5] h-full w-full" aria-hidden>
      {places.outlines.map((polygon, i) => (
        <path key={i} d={polygon.map(path).join('')} fillRule="evenodd" fill="rgb(15 23 42 / 0.12)" stroke="#0f172a" strokeWidth={2.5} strokeLinejoin="round" />
      ))}
      {rings.map(([lng, lat], i) => {
        const { x, y } = at(lng, lat);
        return (
          <g key={i} fill="none">
            <circle cx={x} cy={y} r={9} stroke="white" strokeWidth={5} />
            <circle cx={x} cy={y} r={9} stroke="#0f172a" strokeWidth={2.5} />
          </g>
        );
      })}
    </svg>
  );
};
