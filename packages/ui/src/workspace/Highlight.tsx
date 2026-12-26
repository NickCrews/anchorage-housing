import { sqlLiteral } from '@anchorage-housing/utils/sql';
import { useEffect, useReducer, useState, type FC } from 'react';
import { queryRows } from '../records/sql';
import type { RecordType } from '../records/types';
import { linkedIds, useHovered, type Hovered } from './hover';
import { TYPE_COLOR } from './palette';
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
  points: { type: RecordType; lng: number; lat: number }[];
  outlines: Polygon[];
}

/** Records with no place of their own are shown by the places of these records linked to them. */
const SHOWN_BY: Partial<Record<RecordType, RecordType[]>> = {
  host: ['dwelling', 'listing'],
  person: ['parcel', 'dwelling', 'registration', 'listing'],
  company: ['parcel', 'dwelling', 'registration', 'listing'],
  filing: ['parcel'],
};
/** A size of ring for each type, so those at one spot show inside each other. */
const RADIUS: Partial<Record<RecordType, number>> = { parcel: 18, dwelling: 14, registration: 10, listing: 6 };
const colorOf = (type: RecordType) => `rgb(${TYPE_COLOR[type].join(' ')})`;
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

async function placesOf({ type, id, row, source, place }: Hovered): Promise<Places> {
  if (type === 'parcel') {
    const [shape] = await queryRows(`SELECT geom FROM parcel_shapes WHERE parcel_id = ${sqlLiteral(id)}`);
    if (shape?.geom) return { points: [], outlines: decodeWkb(shape.geom as Uint8Array) };
  }
  if (place) return { points: [{ type, ...place }], outlines: [] };
  const by = SHOWN_BY[type];
  if (!by && row?.lng != null && row.lat != null) return { points: [{ type, lng: Number(row.lng), lat: Number(row.lat) }], outlines: [] };
  const shown = by ? by.map((t) => ({ type: t, ids: row && source ? linkedIds(source, row, t) : [] })) : [{ type, ids: [id] }];
  const queries = shown
    .filter((s) => s.ids.length > 0)
    .map((s) => `SELECT '${s.type}' AS type, lng, lat FROM ${TABLE[s.type]} WHERE id IN (${s.ids.map(sqlLiteral).join(', ')}) AND lng IS NOT NULL AND lat IS NOT NULL`);
  if (queries.length === 0) return { points: [], outlines: [] };
  const rows = await queryRows(queries.join(' UNION '));
  return { points: rows.map((r) => ({ type: r.type as RecordType, lng: Number(r.lng), lat: Number(r.lat) })), outlines: [] };
}

/**
 * Marks the record under the reader's pointer over the map: a parcel by its
 * outline, a host, person or company by the places of all its records, anything
 * else by a ring. Each has the color of its type.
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
  // Records of one type too close to tell apart at this zoom share a ring.
  const rings = new Map<string, { type: RecordType; x: number; y: number }>();
  const ring = (type: RecordType, lng: number, lat: number) => {
    const { x, y } = at(lng, lat);
    rings.set(`${type} ${Math.round(x / 3)} ${Math.round(y / 3)}`, { type, x, y });
  };
  for (const { type, lng, lat } of places.points) ring(type, lng, lat);
  for (const p of places.outlines.filter(small)) ring('parcel', p[0]![0]!, p[0]![1]!);
  return (
    <svg className="pointer-events-none absolute inset-0 z-[5] h-full w-full" aria-hidden>
      {places.outlines.map((polygon, i) => (
        <path key={i} d={polygon.map(path).join('')} fillRule="evenodd" fill={colorOf('parcel')} fillOpacity={0.15} stroke={colorOf('parcel')} strokeWidth={2.5} strokeLinejoin="round" />
      ))}
      {[...rings].map(([key, { type, x, y }]) => (
        <g key={key} fill="none">
          <circle cx={x} cy={y} r={RADIUS[type]} stroke="white" strokeWidth={4.5} />
          <circle cx={x} cy={y} r={RADIUS[type]} stroke={colorOf(type)} strokeWidth={2.5} />
        </g>
      ))}
    </svg>
  );
};
