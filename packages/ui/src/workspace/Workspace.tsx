import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@sqlrooms/ui';
import { ChartColumn } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type FC } from 'react';
import { tabClass } from '../components/tabs';
import type { LinkedFrom } from '../records/route';
import { queryRows } from '../records/sql';
import { ColumnTip } from '../records/ColumnTip';
import { TypeTip } from '../records/TypeTip';
import { RECORD_TYPES, RECORDS, type RecordType } from '../records/types';
import { ColumnChart, isCharted } from './charts';
import { extentOnMapSql } from '../queries/charts';
import type { Bounds } from '../queries/filters';
import { Grid } from './Grid';
import { LayerMap } from './LayerMap';
import type { LayerState } from './layerStyle';
import { DEFAULT_CHARTS, DEFAULT_FILTERS, defaultStyle, LAYER_ORDER, RECORD_SOURCES, type LayerType } from './sources';
import { columnOf, useView, type View } from './view';

/** Whether the page is wide enough for panels side by side. */
const wide = window.matchMedia('(min-width: 1024px)');
const useWide = () =>
  useSyncExternalStore(
    (onChange) => {
      wide.addEventListener('change', onChange);
      return () => wide.removeEventListener('change', onChange);
    },
    () => wide.matches,
  );

/** The part of the map a view's rows cover, null when none has a place. */
export async function boundsOf(view: View): Promise<Bounds | null> {
  const [row] = await queryRows(
    extentOnMapSql({ table: view.source.table, predicate: view.predicate }),
    view.source.needs,
  );
  return row?.west == null ? null : (row as unknown as Bounds);
}

/** The view's bounds whenever the record it is narrowed to changes, null otherwise. */
function useLinkedBounds(view: View): Bounds | null {
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const key = view.linked && JSON.stringify(view.linked);
  useEffect(() => {
    if (!key || !view.source.mapped) return setBounds(null);
    let live = true;
    boundsOf(view).then((found) => live && setBounds(found), () => {});
    return () => {
      live = false;
    };
    // Later filters on the same records leave the map where the reader put it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, view.source]);
  return bounds;
}

const isLayer = (type: RecordType): type is LayerType => (LAYER_ORDER as readonly RecordType[]).includes(type);

/**
 * A map over a table with charts. One row of tabs picks the record type: it
 * opens that type's table and charts. The map's legend shows, hides and styles
 * each type's layer. All of them read one view per type, so a filter set in a
 * column header, a chart, a legend or on the map applies everywhere.
 */
export const Workspace: FC<{
  /** The layer the map starts with. The reader can show, hide and style every other. */
  firstLayer: LayerType;
  /** The open table. */
  active: RecordType;
  onActivate: (type: RecordType) => void;
  /** Narrows the open table to the records this one links to. */
  linked?: LinkedFrom | null;
}> = ({ firstLayer, active, onActivate, linked = null }) => {
  const start = (type: RecordType) => ({ filters: DEFAULT_FILTERS[type] });
  const views: Record<RecordType, View> = {
    dwelling: useView(RECORD_SOURCES.dwelling, start('dwelling')),
    listing: useView(RECORD_SOURCES.listing, start('listing')),
    registration: useView(RECORD_SOURCES.registration, start('registration')),
    parcel: useView(RECORD_SOURCES.parcel, start('parcel')),
    host: useView(RECORD_SOURCES.host, start('host')),
    person: useView(RECORD_SOURCES.person, start('person')),
    company: useView(RECORD_SOURCES.company, start('company')),
    voter: useView(RECORD_SOURCES.voter, start('voter')),
    filing: useView(RECORD_SOURCES.filing, start('filing')),
  };
  const [layers, setLayers] = useState(
    () =>
      Object.fromEntries(
        LAYER_ORDER.map((type): [LayerType, LayerState] => [
          type,
          { visible: type === firstLayer, style: defaultStyle(type), backdrop: false },
        ]),
      ) as Record<LayerType, LayerState>,
  );
  const [charts, setCharts] = useState(DEFAULT_CHARTS);
  const view = views[active];

  const patchLayer = (type: LayerType, patch: Partial<LayerState>) => setLayers((all) => ({ ...all, [type]: { ...all[type], ...patch } }));
  const [chartsOpen, setChartsOpen] = useState(false);

  const linkedKey = linked && JSON.stringify(linked);
  const { setLinked } = view;
  useEffect(() => {
    if (!linkedKey) return;
    setLinked(JSON.parse(linkedKey) as LinkedFrom);
    if (isLayer(active)) setLayers((all) => ({ ...all, [active]: { ...all[active], visible: true } }));
  }, [linkedKey, active, setLinked]);
  const fit = useLinkedBounds(view);

  const map = (
    <LayerMap
      fit={fit}
      layers={LAYER_ORDER.map((type) => ({ view: views[type], ...layers[type] }))}
      onLayer={({ view: { source } }, patch) => patchLayer(source.type as LayerType, patch)}
    />
  );
  const bar = (
    <div className="flex shrink-0 items-center gap-6 border-b px-4 text-sm">
      <div role="tablist" className="flex min-w-0 flex-1 gap-5 overflow-x-auto">
        {RECORD_TYPES.map((type) => (
          <TypeTab key={type} type={type} current={type === active} onOpen={() => onActivate(type)} />
        ))}
      </div>
      <div className="flex shrink-0 gap-4 text-xs">
        <button
          type="button"
          aria-pressed={chartsOpen}
          onClick={() => setChartsOpen(!chartsOpen)}
          className={`flex items-center gap-1.5 whitespace-nowrap ${chartsOpen ? 'text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'}`}
        >
          <ChartColumn className="h-3.5 w-3.5" aria-hidden />
          Charts
        </button>
      </div>
    </div>
  );
  const grid = <Grid key={active} view={view} />;
  const chartsPanel = <ChartsPanel view={view} charts={charts[active]} onChange={(next) => setCharts((all) => ({ ...all, [active]: next }))} />;

  if (!useWide()) {
    return (
      <div className="flex-1 overflow-y-auto">
        <div className="relative h-[55vh] border-b">{map}</div>
        {bar}
        {chartsOpen && <div className="border-b">{chartsPanel}</div>}
        <div className="h-[75vh]">{grid}</div>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
        <ResizablePanel defaultSize="56%" minSize="20%">
          <div className="relative h-full">{map}</div>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="44%" minSize="15%">
          <div className="flex h-full min-h-0 flex-col">
            {bar}
            <div className="flex min-h-0 flex-1">
              <div className="min-w-0 flex-1">{grid}</div>
              {chartsOpen && <aside className="w-[clamp(18rem,36%,44rem)] shrink-0 overflow-y-auto border-l">{chartsPanel}</aside>}
            </div>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
};

/** A record type's tab. */
const TypeTab: FC<{ type: RecordType; current: boolean; onOpen: () => void }> = ({ type, current, onOpen }) => {
  const { title } = RECORDS[type];
  const tab = useRef<HTMLDivElement>(null);
  // On a narrow screen the row of tabs scrolls.
  useEffect(() => {
    if (current) tab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);
  return (
    <div ref={tab} className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 py-2 ${current ? 'border-foreground' : 'border-transparent'}`}>
      <button type="button" role="tab" aria-selected={current} onClick={onOpen} className={tabClass(current)}>
        {title}
      </button>
      <TypeTip type={type} />
    </div>
  );
};

/** The open table's charts. Each also filters; more columns can be charted from the menu below them. */
const ChartsPanel: FC<{ view: View; charts: string[]; onChange: (charts: string[]) => void }> = ({ view, charts, onChange }) => {
  const rest = view.source.columns.filter((c) => isCharted(c) && !charts.includes(c.key));
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] items-start gap-x-6 gap-y-4 p-3">
      {charts.map((key) => {
        const column = columnOf(view.source, key);
        return (
          <section key={`${view.source.noun} ${key}`}>
            <div className="mb-1 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold">
                {column?.label}
                {column && <ColumnTip column={column} from={view.source} />}
              </h3>
              <button type="button" onClick={() => onChange(charts.filter((k) => k !== key))} aria-label={`Remove the ${column?.label} chart`} className="text-muted-foreground hover:text-foreground px-1 leading-none">
                ×
              </button>
            </div>
            <ColumnChart view={view} column={key} />
          </section>
        );
      })}
      {rest.length > 0 && (
        <select value="" onChange={(e) => onChange([...charts, e.target.value])} className="border-input bg-background text-muted-foreground h-8 w-full rounded border px-2 text-xs">
          <option value="">Add a chart…</option>
          {rest.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
};
