import { DeckJsonMap, type DeckDatasetInput, type DeckJsonMapProps } from '@sqlrooms/deck';
import { Field, FixedSizeList, Float64, Int32, makeData, RecordBatch, Schema, Struct, Table, Uint8 } from 'apache-arrow';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FC, type PointerEvent } from 'react';
import { Loading } from '../components/Loading';
import { openRecord } from '../records/route';
import { stamped } from '../lib/stamp';
import { queryRows, queryTable } from '../records/sql';
import { useRoomStore } from '../store';
import { ident, isCategory, numberLabel, valueName, valueSql, type Bounds } from '../queries/filters';
import { clearHovered, setHovered } from './hover';
import { Highlight, type MapInstance } from './Highlight';
import { isMarked, type MapLayer } from './layerStyle';
import { MapCard, type Mark } from './MapCard';
import { Legend, type OnLayer } from './Legend';
import { categoryScale, stepScale, type LegendItem, type Rgb, type Scale } from './palette';
import { lotShapes, polygonTable, type Polygon } from './parcelShapes';
import { columnOf, type View } from './view';

const VIEW_STATE = { latitude: 61.14, longitude: -149.72, zoom: 9, bearing: 0, pitch: 0 };
type ViewState = typeof VIEW_STATE;
/** The closest a map moves in on its own, so one dwelling is seen among its streets. */
const MAX_ZOOM = 16;
const PADDING = 40;
/** How far a tap may land from a mark, px. A mouse must be on it. */
const TOUCH_RADIUS = window.matchMedia('(pointer: coarse)').matches ? 20 : 0;

/** The view that shows all of `bounds` in a map of this size. */
function viewOf(bounds: Bounds, width: number, height: number): ViewState {
  const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const [south, north] = [mercator(bounds.south), mercator(bounds.north)];
  // At zoom 0 the world is 512 px across.
  const zoomTo = (px: number, share: number) => Math.log2(Math.max(1, px - 2 * PADDING) / (512 * Math.max(share, 1e-9)));
  const zoom = Math.min(MAX_ZOOM, zoomTo(width, (bounds.east - bounds.west) / 360), zoomTo(height, (north - south) / (2 * Math.PI)));
  const middle = (2 * Math.atan(Math.exp((south + north) / 2)) - Math.PI / 2) * (180 / Math.PI);
  return { ...VIEW_STATE, latitude: middle, longitude: (bounds.west + bounds.east) / 2, zoom };
}

const MAP_STYLE = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
const BACKDROP: Rgb = [150, 155, 165];
const DARK_RING: Rgb = [15, 23, 42];

interface LayerMapProps {
  /** Bottom to top. */
  layers: MapLayer[];
  /** What the map shows, and moves to whenever it changes. */
  fit?: Bounds | null;
  legend?: boolean;
  /** Makes the legend the map's controls: it can hide, show and restyle each layer. */
  onLayer?: OnLayer;
  /** Called with a clicked mark's id, in place of opening its record. */
  onPick?: (id: string) => void;
}

/** A layer's rows as arrays, in the order they are drawn. */
interface LayerData {
  count: number;
  positions: Float64Array;
  colors: Uint8Array;
  radii: Float64Array;
  ids: ArrayLike<string | null>;
  /** What each mark is called, for its card. */
  names: ArrayLike<string | null>;
  /** How many records each mark stands for; none when it is one each. */
  counts?: ArrayLike<number>;
  legend: LegendItem[] | null;
  /** For outlines, drawn in place of the points: the polygons and the row each belongs to. */
  outlines?: { polygons: Polygon[]; rows: Int32Array; colors: Uint8Array };
}

/** An Arrow table the GeoArrow layers draw: polygons, or points, their colors, their radii and which row each is. One batch, so one draw call. */
function drawable({ count, positions, colors, radii, outlines }: LayerData): Table {
  if (outlines) return polygonTable(outlines.polygons, outlines.rows, outlines.colors);
  const point = new FixedSizeList(2, new Field('xy', new Float64(), false));
  const rgba = new FixedSizeList(4, new Field('rgba', new Uint8(), false));
  const schema = new Schema([
    new Field('geom', point, false, new Map([['ARROW:extension:name', 'geoarrow.point']])),
    new Field('color', rgba, false),
    new Field('radius', new Float64(), false),
    new Field('row', new Int32(), false),
  ]);
  const children = [
    makeData({ type: point, length: count, nullCount: 0, child: makeData({ type: new Float64(), length: count * 2, nullCount: 0, data: positions }) }),
    makeData({ type: rgba, length: count, nullCount: 0, child: makeData({ type: new Uint8(), length: count * 4, nullCount: 0, data: colors }) }),
    makeData({ type: new Float64(), length: count, nullCount: 0, data: radii }),
    makeData({ type: new Int32(), length: count, nullCount: 0, data: Int32Array.from({ length: count }, (_, i) => i) }),
  ];
  return new Table(schema, new RecordBatch(schema, makeData({ type: new Struct(schema.fields), length: count, nullCount: 0, children })));
}

/** `DeckJsonMap` throws when it has no dataset; this one is in every map and drawn by no layer. */
const UNDRAWN = 'undrawn';
const UNDRAWN_DATASET: DeckDatasetInput = {
  arrowTable: drawable({ count: 1, positions: new Float64Array(2), colors: new Uint8Array(4), radii: new Float64Array(1), ids: [], names: [], legend: null }),
  geometryColumn: 'geom',
  geometryEncodingHint: 'geoarrow',
};

const constantScale = (color: Rgb): Scale => ({ colorOf: () => color, legend: [] });

/** The scale for a layer's color column, from the unfiltered table so filtering never recolors a mark. */
async function scaleFor({ view, style }: MapLayer): Promise<Scale | null> {
  const column = style.colorBy === null ? undefined : columnOf(view.source, style.colorBy);
  if (!column || !isMarked(style.shape)) return null;
  const { table, needs } = view.source;
  if (isCategory(column)) {
    const rows = await queryRows(`SELECT ${valueSql(column)} AS v FROM ${table} WHERE lng IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC, 1`, needs);
    return categoryScale(column, rows.map((r) => r.v as string | null), (v) => valueName(column, v));
  }
  const [row] = await queryRows(
    `SELECT quantile_cont(${ident(column.key)}::DOUBLE, [0.2, 0.4, 0.6, 0.8]) AS breaks, min(${ident(column.key)})::DOUBLE AS least FROM ${table} WHERE lng IS NOT NULL`,
    needs,
  );
  const round = (n: number) => (Math.abs(n) >= 1000 ? Math.round(n / 100) * 100 : Math.round(n));
  return stepScale(((row?.breaks as number[] | null) ?? []).map(round).filter((b) => b > Number(row?.least)), (n) => numberLabel(column, n));
}

// A result with no rows can come back without its columns.
const numbers = (table: Table, name: string) => Float64Array.from((table.getChild(name)?.toArray() ?? []) as ArrayLike<number>);
const texts = (table: Table, name: string) => [...(table.getChild(name) ?? [])] as (string | null)[];

function colorsOf(count: number, colorAt: (i: number) => Rgb, opacity: number | ((i: number) => number)): Uint8Array {
  const out = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) out.set([...colorAt(i), Math.round((typeof opacity === 'number' ? opacity : opacity(i)) * 255)], i * 4);
  return out;
}

function interleave(lng: Float64Array, lat: Float64Array): Float64Array {
  const out = new Float64Array(lng.length * 2);
  for (let i = 0; i < lng.length; i++) out.set([lng[i]!, lat[i]!], i * 2);
  return out;
}

/** One outline per lot, standing for the first of its parcels that the filters keep. Null when the database has no outlines. */
async function loadOutlines(layer: MapLayer, where: string): Promise<LayerData | null> {
  const lots = await lotShapes();
  if (lots.size === 0) return null;
  const { view, style } = layer;
  const { table, needs, idKey, labelKey } = view.source;
  const scale = await scaleFor(layer);
  const column = scale && style.colorBy ? columnOf(view.source, style.colorBy) : undefined;
  const value = !column ? 'NULL' : isCategory(column) ? valueSql(column) : `${ident(column.key)}::DOUBLE`;
  const t = await queryTable(
    `SELECT lot, first.id AS id, first.lng AS lng, first.lat AS lat, first.v AS v, first.name AS name, n::DOUBLE AS n
     FROM (
       SELECT lot, count(*) AS n, min_by({'id': r.id, 'lng': r.lng, 'lat': r.lat, 'v': r.v, 'name': r.name}, r.name) AS first
       FROM (SELECT ${ident(idKey)} AS id, ${ident(labelKey)} AS name, lng, lat, ${value} AS v FROM ${table} WHERE ${where}) r
       JOIN parcel_lots l ON l.parcel_id = r.id
       GROUP BY lot
     )`,
    needs,
  );
  const { colorOf } = scale ?? constantScale(style.color);
  const values = [...(t.getChild('v') ?? [])];
  const polygons: Polygon[] = [];
  const rows: number[] = [];
  texts(t, 'lot').forEach((lot, row) => {
    for (const polygon of lots.get(lot!) ?? []) {
      polygons.push(polygon);
      rows.push(row);
    }
  });
  return {
    count: t.numRows,
    positions: new Float64Array(),
    colors: new Uint8Array(),
    radii: new Float64Array(),
    ids: texts(t, 'id'),
    names: texts(t, 'name'),
    counts: numbers(t, 'n'),
    legend: scale?.legend ?? null,
    outlines: { polygons, rows: Int32Array.from(rows), colors: colorsOf(polygons.length, (i) => colorOf(values[rows[i]!]), style.opacity) },
  };
}

async function loadLayer(layer: MapLayer, where: string): Promise<LayerData> {
  const { view, style } = layer;
  const { table, needs, idKey, labelKey } = view.source;
  const located = `${where} AND lng IS NOT NULL AND lat IS NOT NULL`;
  if (style.shape === 'councils') {
    const t = await queryTable(
      `SELECT community_council AS id, avg(lng) AS lng, avg(lat) AS lat, count(*)::DOUBLE AS n
       FROM ${table} WHERE ${located} AND community_council IS NOT NULL GROUP BY 1 ORDER BY n DESC`,
      needs,
    );
    const n = numbers(t, 'n');
    const most = Math.max(1, ...n);
    const ids = texts(t, 'id');
    const picked = view.picked('community_council');
    const opacity = Math.min(style.opacity, 0.65);
    return {
      count: t.numRows,
      positions: interleave(numbers(t, 'lng'), numbers(t, 'lat')),
      colors: colorsOf(t.numRows, () => style.color, (i) => (picked.length && !picked.includes(ids[i] ?? null) ? opacity / 4 : opacity)),
      // Area, not radius, follows the count.
      radii: n.map((x) => 3 + 32 * Math.sqrt(x / most)),
      ids,
      names: ids,
      counts: n,
      legend: null,
    };
  }
  if (style.shape === 'outlines') {
    const outlined = await loadOutlines(layer, where);
    if (outlined) return outlined;
  }
  const scale = await scaleFor(layer);
  const column = scale && style.colorBy ? columnOf(view.source, style.colorBy) : undefined;
  const value = !column ? 'NULL' : isCategory(column) ? valueSql(column) : `${ident(column.key)}::DOUBLE`;
  const t = await queryTable(`SELECT ${ident(idKey)}::VARCHAR AS id, lng, lat, ${value} AS v, ${ident(labelKey)}::VARCHAR AS name FROM ${table} WHERE ${located}`, needs);
  const values = column ? [...(t.getChild('v') ?? [])] : [];
  const { colorOf } = scale ?? constantScale(style.color);
  return {
    count: t.numRows,
    positions: interleave(numbers(t, 'lng'), numbers(t, 'lat')),
    colors: colorsOf(t.numRows, (i) => colorOf(values[i]), style.opacity),
    radii: new Float64Array(t.numRows).fill(style.size),
    ids: texts(t, 'id'),
    names: texts(t, 'name'),
    legend: scale?.legend ?? null,
  };
}

async function loadBackdrop(view: View): Promise<LayerData> {
  const t = await queryTable(`SELECT lng, lat FROM ${view.source.table} WHERE lng IS NOT NULL AND lat IS NOT NULL`, view.source.needs);
  return {
    count: t.numRows,
    positions: interleave(numbers(t, 'lng'), numbers(t, 'lat')),
    colors: colorsOf(t.numRows, () => BACKDROP, 0.35),
    radii: new Float64Array(t.numRows).fill(2),
    ids: [],
    names: [],
    legend: null,
  };
}

/** Each layer's data, keyed by its noun; a layer keeps its last data while new data loads. */
function useLayers(layers: MapLayer[]) {
  const [data, setData] = useState<Record<string, LayerData>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const loaded = useRef<Record<string, string>>({});
  const version = useRoomStore((s) => s.estimates.version);
  const jobs = layers.flatMap((layer) => {
    const { view, style } = layer;
    const name = view.source.noun;
    // Every council's total stays, so a reader can pick another.
    const councils = style.shape === 'councils';
    const where = view.predicateWithout({ bounds: true, column: councils ? 'community_council' : undefined });
    const main = { key: name, signature: JSON.stringify([stamped(view.source.table, version), where, style, councils && view.picked('community_council')]), load: () => loadLayer(layer, where) };
    return layer.backdrop && where !== 'true'
      ? [{ key: `${name} backdrop`, signature: view.source.table, load: () => loadBackdrop(view) }, main]
      : [main];
  });
  const signature = JSON.stringify(jobs.map((j) => [j.key, j.signature]));
  useEffect(() => {
    for (const job of jobs) {
      if (loaded.current[job.key] === job.signature) continue;
      loaded.current[job.key] = job.signature;
      // A later change to the same layer makes this result stale.
      const current = () => loaded.current[job.key] === job.signature;
      job.load().then(
        (d) => {
          if (!current()) return;
          setData((all) => ({ ...all, [job.key]: d }));
          setErrors((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== job.key)));
        },
        (err: unknown) => current() && setErrors((all) => ({ ...all, [job.key]: err instanceof Error ? err.message : String(err) })),
      );
    }
    // `signature` covers everything the jobs read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  return { data, errors, keys: jobs.map((j) => j.key) };
}

/**
 * Gives back the WebGL contexts of a closed map's canvases. A browser keeps
 * about 16 and then drops the oldest, which is the map still behind the
 * dialogs. deck.gl leaves its own to the garbage collector, which comes too late.
 */
function releaseGraphics(canvases: HTMLCanvasElement[]): void {
  // After deck.gl and MapLibre have shut down.
  setTimeout(() => {
    for (const canvas of canvases) {
      if (!canvas.isConnected) canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }, 100);
}

/**
 * Tables as map layers, drawn in the order given. Clicking a mark opens its
 * record, and pointing at one shows its card. A tap takes the closest mark.
 * Clicking a council's total filters the table to that council, and clicking a
 * legend category filters to it. The record under the pointer, here or in a
 * table, is ringed.
 */
export const LayerMap: FC<LayerMapProps> = (props) => {
  const box = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<ViewState | null>(null);
  useLayoutEffect(() => {
    const { clientWidth, clientHeight } = box.current!;
    setStart(props.fit ? viewOf(props.fit, clientWidth, clientHeight) : VIEW_STATE);
    // Later changes to `fit` move the map that is already there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    const element = box.current!;
    return () => releaseGraphics([...element.querySelectorAll('canvas')]);
  }, []);
  return (
    <div ref={box} className="absolute inset-0 overflow-hidden">
      {start && <DrawnMap {...props} start={start} />}
    </div>
  );
};

const DrawnMap: FC<LayerMapProps & { start: ViewState }> = ({ layers: all, fit, legend = true, onLayer, onPick, start }) => {
  const layers = all.filter((l) => l.visible !== false);
  const [map, setMap] = useState<MapInstance | null>(null);
  const fitKey = JSON.stringify(fit ?? null);
  // The map starts where the first `fit` is.
  const fitted = useRef(fitKey);
  useEffect(() => {
    const bounds = JSON.parse(fitKey) as Bounds | null;
    if (!map || !bounds || fitted.current === fitKey) return;
    fitted.current = fitKey;
    map.fitBounds(
      [
        [bounds.west, bounds.south],
        [bounds.east, bounds.north],
      ],
      { padding: PADDING, maxZoom: MAX_ZOOM, duration: 600 },
    );
  }, [map, fitKey]);
  useEffect(() => () => clearHovered('map'), []);
  const { data, errors, keys } = useLayers(layers);
  const drawn = keys.filter((k) => data[k]);
  const live = useRef({ data, drawn, layers, onPick });
  live.current = { data, drawn, layers, onPick };

  // An empty table must not reach deck: GeoArrow fails on it and keeps the old points.
  const cache = useRef(new WeakMap<LayerData, Table>());
  const drawnKey = drawn.join('|');
  const datasets = useMemo<Record<string, DeckDatasetInput>>(
    () =>
      Object.fromEntries([
        [UNDRAWN, UNDRAWN_DATASET],
        ...drawnKey
          .split('|')
          .filter((k) => k && data[k]!.count > 0)
          .map((k) => {
            const d = data[k]!;
            if (!cache.current.has(d)) cache.current.set(d, drawable(d));
            return [k, { arrowTable: cache.current.get(d), geometryColumn: 'geom', geometryEncodingHint: 'geoarrow' as const }] as [string, DeckDatasetInput];
          }),
      ]),
    [data, drawnKey],
  );
  const heat = JSON.stringify(Object.fromEntries(layers.filter((l) => l.style.shape === 'heat').map((l) => [l.view.source.noun, [l.style.size, l.style.opacity]])));

  const areas = JSON.stringify(layers.filter((l) => l.style.inMeters).map((l) => l.view.source.noun));

  const fills = JSON.stringify(Object.fromEntries(layers.map((l) => [l.view.source.noun, l.style.fill ?? 'solid'])));

  const spec = useMemo(() => {
    const fillOf = JSON.parse(fills) as Record<string, 'solid' | 'hollow' | 'ringed'>;
    const inMeters = new Set(JSON.parse(areas) as string[]);
    const heats = JSON.parse(heat) as Record<string, [number, number]>;
    return {
      initialViewState: start,
      controller: true,
      layers: Object.keys(datasets).filter((k) => k !== UNDRAWN).map((k) =>
        data[k]?.outlines
          ? {
              '@@type': 'GeoArrowPolygonLayer',
              // Its own id: deck hands a layer's state to the next layer of the same id.
              id: `${k} outlines`,
              _sqlroomsBinding: { dataset: k },
              pickable: true,
              filled: true,
              stroked: true,
              getFillColor: '@@=color',
              getLineColor: [255, 255, 255, 220],
              lineWidthUnits: 'meters',
              getLineWidth: 0.8,
              // Triangulates here rather than in a worker loaded from another site.
              earcutWorkerUrl: null,
            }
          : heats[k]
          ? {
              '@@type': 'GeoArrowHeatmapLayer',
              id: `${k} heat`,
              _sqlroomsBinding: { dataset: k },
              radiusPixels: 8 + heats[k][0] * 6,
              opacity: heats[k][1],
              pickable: false,
            }
          : {
              '@@type': 'GeoArrowScatterplotLayer',
              id: k,
              _sqlroomsBinding: { dataset: k },
              pickable: !k.endsWith(' backdrop'),
              stroked: !k.endsWith(' backdrop'),
              // An area's edge is its own color, darker for lying over the fill.
              getLineColor: inMeters.has(k) || fillOf[k] === 'hollow' ? '@@=color' : fillOf[k] === 'ringed' ? DARK_RING : [255, 255, 255, 160],
              lineWidthUnits: 'pixels',
              getLineWidth: inMeters.has(k) ? 2 : fillOf[k] === 'hollow' ? 3 : fillOf[k] === 'ringed' ? 1.75 : 0.5,
              radiusUnits: inMeters.has(k) ? 'meters' : 'pixels',
              getRadius: '@@=radius',
              getFillColor: fillOf[k] === 'hollow' && !inMeters.has(k) ? [255, 255, 255, 230] : '@@=color',
            },
      ),
    };
  }, [datasets, data, heat, areas, fills, start]);

  /** The layer and row a picked point stands for. */
  const lookup = useCallback((object: Record<string, unknown> | null | undefined, layerId: string | undefined) => {
    const { data: all, layers: current } = live.current;
    const key = layerId && Object.keys(all).find((k) => layerId === k || layerId.startsWith(`${k}-`) || layerId.startsWith(`${k} outlines`));
    const layer = current.find((l) => l.view.source.noun === key);
    if (!object || !key || !layer) return null;
    const row = Number(object.row);
    const { ids, names, counts, positions, outlines } = all[key]!;
    const place = outlines ? undefined : { lng: positions[row * 2]!, lat: positions[row * 2 + 1]! };
    return { layer, id: ids[row], name: names[row] ?? '', count: counts?.[row] ?? 1, place };
  }, []);

  const [mark, setMark] = useState<Mark | null>(null);
  /** Where on the screen the pointer is, which deck.gl does not say. */
  const pointer = useRef({ x: 0, y: 0 });
  /** Whether the pointer is a finger, which cannot hover. A browser still sends a mouse move after a tap. */
  const touching = useRef(false);
  const track = (e: PointerEvent) => {
    pointer.current = { x: e.clientX, y: e.clientY };
    touching.current = e.pointerType === 'touch';
  };
  // Moving the map takes the mark out from under the pointer.
  useEffect(() => {
    if (!map) return;
    const hide = () => setMark(null);
    map.on('move', hide);
    return () => map.off('move', hide);
  }, [map]);
  // A finger never leaves a mark, so its next touch anywhere, such as to scroll the page, puts the card away.
  useEffect(() => {
    const hide = (e: globalThis.PointerEvent) => e.pointerType === 'touch' && setMark(null);
    window.addEventListener('pointerdown', hide);
    return () => window.removeEventListener('pointerdown', hide);
  }, []);

  const deckProps = useMemo<DeckJsonMapProps['deckProps']>(() => {
    type Hit = NonNullable<ReturnType<typeof lookup>>;
    type Picked = { object?: Record<string, unknown>; layer?: PickedLayer | null };
    type PickedLayer = { id: string; context: { deck?: { pickObject(options: { x: number; y: number; radius: number; layerIds: string[] }): Picked | null } } };
    const markOf = ({ layer, id, name, count }: Hit): Mark | null =>
      id ? { source: layer.view.source, council: layer.style.shape === 'councils', id, name, count, at: pointer.current } : null;
    /** The point near a tap that landed on an area: the area is under the finger, so it always is the closer of the two. */
    const pointNear = ({ layer, x, y }: Picked & { x: number; y: number }): Hit | null => {
      const { data: all, layers: current } = live.current;
      const layerIds = current.filter((l) => !l.style.inMeters && !all[l.view.source.noun]?.outlines).map((l) => l.view.source.noun);
      const near = layerIds.length ? layer?.context.deck?.pickObject({ x, y, radius: TOUCH_RADIUS, layerIds }) : null;
      return near ? lookup(near.object, near.layer?.id) : null;
    };
    return {
      pickingRadius: TOUCH_RADIUS,
      onClick: (picked: Picked & { x: number; y: number }) => {
        const under = lookup(picked.object, picked.layer?.id);
        const hit = (touching.current && under && pointNear(picked)) || under;
        // The record's dialog opens under the pointer, which then never leaves the mark.
        setMark(null);
        if (!hit?.id) return;
        if (hit.layer.style.shape === 'councils') hit.layer.view.toggle('community_council', hit.id);
        else if (live.current.onPick) live.current.onPick(hit.id);
        else if (hit.layer.view.source.type) openRecord(hit.layer.view.source.type, hit.id);
        // A mark with no record to open has only its card to show.
        else if (touching.current) setMark(markOf(hit));
      },
      onHover: ({ object, layer }: Picked) => {
        if (touching.current) return;
        const hit = lookup(object, layer?.id);
        const type = hit?.layer.view.source.type;
        const councils = hit?.layer.style.shape === 'councils';
        // deck's own canvas lets the pointer through to the map's, which sets the cursor.
        if (map) map.getCanvas().style.cursor = hit?.id && (type || councils) ? 'pointer' : '';
        if (hit?.id && type && !councils) setHovered({ on: 'map', type, id: hit.id, place: hit.place });
        else clearHovered('map');
        const next = hit && markOf(hit);
        // The card follows the pointer itself, so the map is drawn again only for another mark.
        setMark((now) => (now && next && now.source.noun === next.source.noun && now.id === next.id ? now : next));
      },
    } as DeckJsonMapProps['deckProps'];
  }, [lookup, map]);

  const mapProps = useMemo<DeckJsonMapProps['mapProps']>(() => {
    const report = (e: { target: MapInstance }) => {
      const b = e.target.getBounds();
      const bounds = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
      for (const l of live.current.layers) l.view.setMapBounds(bounds);
    };
    const onLoad = (e: { target: MapInstance }) => {
      setMap(e.target);
      report(e);
    };
    return { onMoveEnd: report, onLoad } as DeckJsonMapProps['mapProps'];
  }, []);

  const waiting = layers.length > 0 && drawn.length === 0;
  const failed = Object.entries(errors).filter(([key]) => keys.includes(key));
  return (
    <div
      className="absolute inset-0 overflow-hidden"
      onPointerDownCapture={track}
      onPointerMoveCapture={track}
      onPointerLeave={() => {
        clearHovered('map');
        setMark(null);
      }}
    >
      <DeckJsonMap
        className="absolute inset-0"
        spec={spec}
        datasets={datasets}
        mapStyle={MAP_STYLE}
        deckProps={deckProps}
        mapProps={mapProps}
        showLegends={false}
        // A separate WebGL context: sharing MapLibre's breaks layer drawing
        // after StrictMode's dev remount.
        interleaved={false}
      />
      {(waiting || failed.length > 0) && (
        <div className="bg-background/90 absolute top-1/2 left-1/2 z-10 min-w-56 -translate-x-1/2 -translate-y-1/2 rounded-lg border shadow">
          {failed.length > 0 ? (
            <div className="text-destructive max-w-md p-3 text-xs">
              {failed.map(([key, message]) => (
                <p key={key}>
                  Could not draw {key}: {message}
                </p>
              ))}
            </div>
          ) : (
            <Loading message="Placing them on the map" />
          )}
        </div>
      )}
      {map && <Highlight map={map} />}
      {mark && <MapCard mark={mark} />}
      {legend && <Legend layers={onLayer ? all : layers.filter((l) => data[l.view.source.noun])} itemsOf={(noun) => data[noun]?.legend ?? null} onLayer={onLayer} />}
    </div>
  );
};
