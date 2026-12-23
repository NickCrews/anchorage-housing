/** Parcel outlines, decoded once and drawn by the map's outline layers. */
import { Field, FixedSizeList, Float64, Int32, List, makeData, RecordBatch, Schema, Struct, Table, Uint8 } from 'apache-arrow';
import { queryTable } from '../records/sql';

/** A polygon: its outer ring, then its holes, each as `x, y, x, y…`. */
export type Polygon = Float64Array[];

/** The polygons of a WKB POLYGON or MULTIPOLYGON. */
export function decodeWkb(bytes: Uint8Array): Polygon[] {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const shape = (): Polygon[] => {
    const little = data.getUint8(at) === 1;
    const type = data.getUint32(at + 1, little);
    const count = data.getUint32(at + 5, little);
    at += 9;
    if (type === 6) return Array.from({ length: count }, shape).flat();
    if (type !== 3) throw new Error(`A parcel's shape has WKB type ${type}, not a polygon.`);
    const rings = Array.from({ length: count }, () => {
      const ring = new Float64Array(data.getUint32(at, little) * 2);
      at += 4;
      for (let i = 0; i < ring.length; i++, at += 8) ring[i] = data.getFloat64(at, little);
      return ring;
    });
    return [rings];
  };
  return shape();
}

let lots: Promise<Map<string, Polygon[]>> | null = null;

/** Every lot's polygons, by the parcel that names it in `parcel_lots`; empty when the database has no outlines. */
export function lotShapes(): Promise<Map<string, Polygon[]>> {
  lots ??= queryTable('SELECT parcel_id, geom FROM parcel_shapes WHERE parcel_id IN (SELECT lot FROM parcel_lots)').then((t) => {
    const ids = t.getChild('parcel_id')!;
    const shapes = t.getChild('geom')!;
    const out = new Map<string, Polygon[]>();
    for (let i = 0; i < t.numRows; i++) out.set(String(ids.get(i)), decodeWkb(shapes.get(i) as Uint8Array));
    return out;
  });
  lots.catch(() => {
    lots = null;
  });
  return lots;
}

/** An Arrow table of polygons for a GeoArrow polygon layer, with each one's color and the row it stands for. */
export function polygonTable(polygons: Polygon[], rows: Int32Array, colors: Uint8Array): Table {
  const rings = polygons.flat();
  const polygonOffsets = new Int32Array(polygons.length + 1);
  polygons.forEach((p, i) => (polygonOffsets[i + 1] = polygonOffsets[i]! + p.length));
  const ringOffsets = new Int32Array(rings.length + 1);
  rings.forEach((r, i) => (ringOffsets[i + 1] = ringOffsets[i]! + r.length / 2));
  const vertices = ringOffsets[rings.length]!;
  const xy = new Float64Array(vertices * 2);
  rings.forEach((r, i) => xy.set(r, ringOffsets[i]! * 2));

  const point = new FixedSizeList(2, new Field('xy', new Float64(), false));
  const ring = new List(new Field('vertices', point, false));
  const polygon = new List(new Field('rings', ring, false));
  const rgba = new FixedSizeList(4, new Field('rgba', new Uint8(), false));
  const schema = new Schema([
    new Field('geom', polygon, false, new Map([['ARROW:extension:name', 'geoarrow.polygon']])),
    new Field('color', rgba, false),
    new Field('row', new Int32(), false),
  ]);
  const length = polygons.length;
  const points = makeData({ type: point, length: vertices, nullCount: 0, child: makeData({ type: new Float64(), length: vertices * 2, nullCount: 0, data: xy }) });
  const ringData = makeData({ type: ring, length: rings.length, nullCount: 0, valueOffsets: ringOffsets, child: points });
  const children = [
    makeData({ type: polygon, length, nullCount: 0, valueOffsets: polygonOffsets, child: ringData }),
    makeData({ type: rgba, length, nullCount: 0, child: makeData({ type: new Uint8(), length: length * 4, nullCount: 0, data: colors }) }),
    makeData({ type: new Int32(), length, nullCount: 0, data: rows }),
  ];
  return new Table(schema, new RecordBatch(schema, makeData({ type: new Struct(schema.fields), length, nullCount: 0, children })));
}
