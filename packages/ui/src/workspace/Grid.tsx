import { sqlLiteral } from '@anchorage-housing/utils/sql';
import { useCallback, useEffect, useMemo, useRef, useState, type FC } from 'react';

import { Loading } from '../components/Loading';
import { renderValue } from '../records/Badge';
import { openRecord } from '../records/route';
import { stamped } from '../lib/stamp';
import { queryRows, useQuery, type Row } from '../records/sql';
import { useRoomStore } from '../store';
import type { Column } from '../records/types';
import { CellMenu } from './CellMenu';
import { HeaderChart } from './charts';
import { useColumnLayout } from './columnLayout';
import { ident } from '../queries/filters';
import { clearHovered, linkedIds, setHovered, useHovered } from './hover';
import { HeaderMenu } from './HeaderMenu';
import { useColumnDrag } from './useColumnDrag';
import { columnOf, type View } from './view';
import { useCount, ViewBar } from './ViewBar';

const ROW_HEIGHT = 32;
const CHART_HEIGHT = 30;
const HEADER_HEIGHT = ROW_HEIGHT + CHART_HEIGHT;
const PAGE = 100;
const NUMBER_WIDTH = 48;

/** A list column sorts by how many values it holds, any other by its value, a linked one by its label when the row has it. */
function orderSql(view: View): string {
  const { key, desc } = view.sort;
  const column = columnOf(view.source, key);
  const by =
    column?.kind === 'links' || column?.kind === 'tags' ? `coalesce(len(${ident(key)}), 0)` : ident(column?.labelKey ?? key);
  return `ORDER BY ${by} ${desc ? 'DESC' : 'ASC'} NULLS LAST, ${ident(view.source.idKey)}`;
}

/**
 * An Airtable-style grid of a view: linked records as badges, a sort and
 * filter menu and the values' distribution in every column header, columns to
 * resize and reorder, a menu on each cell that filters to its value, and rows that open their record's dialog. The record under the pointer on a map is
 * marked, or shown above the rows when it isn't among those in sight. Only
 * what is in sight is drawn, and rows are fetched a page at a time.
 */
export const Grid: FC<{ view: View; /** The columns to show, by key, in order; every column by default. */ columns?: readonly string[] }> = ({ view, columns: shown }) => {
  const { source, predicate } = view;
  const defaults = useMemo<Column[]>(
    () => (shown ? shown.flatMap((key) => columnOf(source, key) ?? []) : source.columns),
    [source, shown],
  );
  const layout = useColumnLayout(shown ? `${source.noun}:${shown.join()}` : source.noun, defaults);
  const { columns } = layout;
  const total = useCount(view);
  const version = useRoomStore((s) => s.estimates.version);
  const query = stamped(`SELECT * FROM ${source.table} WHERE ${predicate} ${orderSql(view)}`, version);

  const [pages, setPages] = useState<{ query: string; rows: Map<number, Row[]> }>({ query: '', rows: new Map() });
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [port, setPort] = useState({ top: 0, height: 600, left: 0, width: 1200 });
  const measure = useCallback(() => {
    const el = scroller.current;
    if (el) setPort({ top: el.scrollTop, height: el.clientHeight, left: el.scrollLeft, width: el.clientWidth });
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [query]);

  const first = Math.max(0, Math.floor(port.top / ROW_HEIGHT) - 10);
  const last = Math.min(total ?? PAGE, Math.ceil((port.top + port.height) / ROW_HEIGHT) + 10);
  const firstPage = Math.floor(first / PAGE);
  const lastPage = Math.max(firstPage, Math.floor((last - 1) / PAGE));
  const requested = useRef({ query: '', pages: new Set<number>() });
  useEffect(() => {
    if (requested.current.query !== query) requested.current = { query, pages: new Set() };
    for (let page = firstPage; page <= lastPage; page++) {
      if (requested.current.pages.has(page)) continue;
      requested.current.pages.add(page);
      queryRows(`${query} LIMIT ${PAGE} OFFSET ${page * PAGE}`, source.needs).then(
        (rows) => {
          if (requested.current.query !== query) return;
          setError(null);
          setPages((prev) => ({ query, rows: new Map(prev.query === query ? prev.rows : []).set(page, rows) }));
        },
        (err: unknown) => requested.current.query === query && setError(err instanceof Error ? err.message : String(err)),
      );
    }
  }, [query, firstPage, lastPage, source.needs]);

  const { drag, handlers } = useColumnDrag(scroller, layout, NUMBER_WIDTH);

  const width = NUMBER_WIDTH + columns.reduce((sum, c) => sum + c.width, 0);
  const visible: { index: number; row: Row | undefined }[] = [];
  if (total !== null) for (let i = first; i < last; i++) visible.push({ index: i, row: pages.rows.get(Math.floor(i / PAGE))?.[i % PAGE] });
  const type = source.type;
  const openRow = (row: Row) => {
    const record = source.opens?.(row) ?? (type && { type, id: String(row[source.idKey]) });
    if (record) openRecord(record.type, record.id);
  };

  let edge = NUMBER_WIDTH;
  const inSight = columns.map((c, i) => {
    const start = edge;
    edge += c.width;
    return i === 0 || (edge > port.left && start < port.left + port.width);
  });

  const hovered = useHovered();
  const onMap = hovered?.on === 'map' ? hovered : null;
  const isHovered = (row: Row | undefined) =>
    row !== undefined && onMap !== null && (onMap.type === type ? String(row[source.idKey]) === onMap.id : linkedIds(source, row, onMap.type).includes(onMap.id));
  // Rows under the header or past the bottom are drawn but out of sight.
  const marked = visible.some(({ index, row }) => isHovered(row) && index * ROW_HEIGHT >= port.top && (index + 1) * ROW_HEIGHT + HEADER_HEIGHT <= port.top + port.height);
  const { rows: found } = useQuery(
    onMap && onMap.type === type && !marked ? `SELECT * FROM ${source.table} WHERE ${ident(source.idKey)} = ${sqlLiteral(onMap.id)}` : null,
    source.needs,
  );
  useEffect(() => () => clearHovered('table'), []);

  const cells = (row: Row | undefined, tint: string, index?: number) =>
    columns.map((c, i) => (
      <div
        key={c.key}
        data-column={c.key}
        data-row={index}
        // Tabbing to a badge past the cell's edge scrolls the cell.
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.scrollLeft = 0;
        }}
        className={`flex shrink-0 items-center gap-1 overflow-hidden border-r px-2 whitespace-nowrap ${i === 0 ? `sticky z-10 font-medium ${tint}` : ''}`}
        style={{ width: c.width, left: i === 0 ? NUMBER_WIDTH : undefined }}
      >
        {!inSight[i] ? null : row ? renderValue(c, row[c.key], row) : <span className="bg-muted h-3 w-2/3 rounded" />}
      </div>
    ));

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <ViewBar view={view} />
      <CellMenu view={view} rowOf={(index) => pages.rows.get(Math.floor(index / PAGE))?.[index % PAGE]}>
      <div ref={scroller} onScroll={measure} className="relative min-h-0 flex-1 overflow-auto text-[13px]">
        <div style={{ width, height: HEADER_HEIGHT + ROW_HEIGHT * (total ?? 0) }} className="relative" onPointerLeave={() => clearHovered('table')}>
          <div className="bg-muted sticky top-0 z-20 border-b" style={{ width }}>
            <div className="flex font-medium" style={{ height: ROW_HEIGHT }}>
              <div className="bg-muted sticky left-0 z-30 shrink-0 border-r" style={{ width: NUMBER_WIDTH }} />
              {columns.map((c, i) => (
                <HeaderMenu
                  key={c.key}
                  view={view}
                  column={c}
                  layout={layout}
                  drag={handlers(c.key, c.label)}
                  className={`flex shrink-0 items-center gap-1.5 border-r px-2 hover:bg-slate-200 ${i === 0 ? 'bg-muted sticky z-30' : 'relative'} ${drag?.key === c.key ? 'opacity-40' : ''}`}
                  style={{ width: c.width, left: i === 0 ? NUMBER_WIDTH : undefined }}
                />
              ))}
            </div>
            <div className="flex" style={{ height: CHART_HEIGHT }}>
              <div className="bg-muted sticky left-0 z-30 shrink-0 border-r" style={{ width: NUMBER_WIDTH }} />
              {columns.map((c, i) => (
                <div
                  key={c.key}
                  className={`flex shrink-0 items-end border-r px-2 pb-1.5 ${i === 0 ? 'bg-muted sticky z-30' : ''}`}
                  style={{ width: c.width, left: i === 0 ? NUMBER_WIDTH : undefined }}
                >
                  {inSight[i] && total !== null && <HeaderChart view={view} column={c} />}
                </div>
              ))}
            </div>
            {found[0] && (
              <div className="absolute flex border-y border-amber-300 bg-amber-50 shadow-sm" style={{ top: HEADER_HEIGHT, height: ROW_HEIGHT, width }}>
                <div className="sticky left-0 z-10 shrink-0 border-r bg-amber-50" style={{ width: NUMBER_WIDTH }} />
                {cells(found[0], 'bg-amber-50')}
              </div>
            )}
          </div>
          {drag && <div className="pointer-events-none absolute inset-y-0 z-40 w-0.5 -translate-x-1/2 bg-blue-500" style={{ left: drag.line }} />}
          {visible.map(({ index, row }) => {
            const tint = isHovered(row) ? 'bg-amber-50' : 'bg-background group-hover:bg-blue-50';
            return (
              <div
                key={index}
                onClick={() => row && openRow(row)}
                onPointerEnter={() => row && type && setHovered({ on: 'table', type, id: String(row[source.idKey]), row, source })}
                className={`group absolute left-0 flex border-b hover:bg-blue-50 ${tint} ${type || source.opens ? 'cursor-pointer' : ''}`}
                style={{ top: HEADER_HEIGHT + ROW_HEIGHT * index, height: ROW_HEIGHT, width }}
              >
                <div
                  className={`text-muted-foreground sticky left-0 z-10 flex shrink-0 items-center justify-end border-r pr-2 text-xs tabular-nums ${tint}`}
                  style={{ width: NUMBER_WIDTH }}
                >
                  {index + 1}
                </div>
                {cells(row, tint, index)}
              </div>
            );
          })}
        </div>
        {error ? (
          <pre className="text-destructive p-3 text-xs whitespace-pre-wrap">{error}</pre>
        ) : total === null ? (
          <div className="absolute inset-x-0 top-16 bottom-0">
            <Loading message="Linking the records" />
          </div>
        ) : total === 0 ? (
          <p className="text-muted-foreground p-4 text-xs">No {source.noun} match these filters.</p>
        ) : null}
      </div>
      </CellMenu>
      {drag && (
        <div className="bg-background pointer-events-none fixed z-50 rounded border px-2 py-1 text-[13px] font-medium shadow-md" style={{ left: drag.x + 10, top: drag.y + 10 }}>
          {drag.label}
        </div>
      )}
    </div>
  );
};
