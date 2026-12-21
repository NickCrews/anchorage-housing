import { useCallback, useEffect, useMemo, useRef, useState, type FC } from 'react';

import { int } from '../format';
import { renderValue } from './Badge';
import { openRecord } from './route';
import { queryRows, sqlString, useQuery, type Row } from './sql';
import type { Column, RecordTypeInfo } from './types';

const ROW_HEIGHT = 34;
const PAGE = 100;
const NUMBER_WIDTH = 56;

const FILTERABLE = new Set(['tag', 'tags', 'bool']);

export interface GridFilter {
  key: string;
  value: string;
}

/** The WHERE clause for a search over the text-like columns and an optional filter. */
function whereSql(info: RecordTypeInfo, search: string, filter: GridFilter | null): string {
  const clauses: string[] = [];
  const q = search.trim();
  if (q) {
    const like = sqlString(`%${q}%`);
    const searched = info.columns
      .filter((c) => !['int', 'money', 'date', 'bool', 'url'].includes(c.kind))
      .map((c) => (c.kind === 'links' || c.kind === 'tags' ? `array_to_string(${c.key}, ' ')` : `${c.key}::VARCHAR`));
    clauses.push(`(${[...new Set(['id', 'label', ...searched])].map((e) => `${e} ILIKE ${like}`).join(' OR ')})`);
  }
  if (filter) {
    const column = info.columns.find((c) => c.key === filter.key);
    if (column?.kind === 'tags') clauses.push(`list_contains(${filter.key}, ${sqlString(filter.value)})`);
    else if (column?.kind === 'bool') clauses.push(`${filter.key} IS ${filter.value === 'true' ? 'TRUE' : 'NOT TRUE'}`);
    else if (filter.value === '(empty)') clauses.push(`${filter.key} IS NULL`);
    else clauses.push(`${filter.key}::VARCHAR = ${sqlString(filter.value)}`);
  }
  return clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
}

/** An Airtable-style grid over `records_<plural>`: search, a filter, sort by any column, rows that open their dialog. */
export const Grid: FC<{ info: RecordTypeInfo }> = ({ info }) => {
  const table = `records_${info.plural}`;
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState(info.defaultSort);
  const [filter, setFilter] = useState<GridFilter | null>(info.defaultFilter ?? null);

  useEffect(() => {
    setSort(info.defaultSort);
    setFilter(info.defaultFilter ?? null);
    setSearch('');
    setSearchInput('');
  }, [info]);
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const where = whereSql(info, search, filter);
  const order = `ORDER BY ${sort.key} ${sort.desc ? 'DESC' : 'ASC'} NULLS LAST, id`;
  const { rows: countRows } = useQuery(`SELECT count(*)::INTEGER AS n FROM ${table} ${where}`);
  const total = countRows[0] ? Number(countRows[0].n) : null;

  const [pages, setPages] = useState<Map<number, Row[]>>(new Map());
  const requested = useRef(new Set<number>());
  const queryKey = `${table} ${where} ${order}`;
  const currentKey = useRef(queryKey);
  currentKey.current = queryKey;
  useEffect(() => {
    setPages(new Map());
    requested.current = new Set();
  }, [queryKey]);

  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800 });
  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (el) setView({ top: el.scrollTop, height: el.clientHeight });
  }, []);
  useEffect(() => {
    onScroll();
    window.addEventListener('resize', onScroll);
    return () => window.removeEventListener('resize', onScroll);
  }, [onScroll]);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [queryKey]);

  const first = Math.max(0, Math.floor(view.top / ROW_HEIGHT) - 10);
  const last = Math.min(total ?? 0, Math.ceil((view.top + view.height) / ROW_HEIGHT) + 10);
  useEffect(() => {
    if (total === null) return;
    for (let page = Math.floor(first / PAGE); page * PAGE < last; page++) {
      if (requested.current.has(page)) continue;
      requested.current.add(page);
      const key = queryKey;
      queryRows(`SELECT * FROM ${table} ${where} ${order} LIMIT ${PAGE} OFFSET ${page * PAGE}`).then((rows) =>
        setPages((prev) => (key === currentKey.current ? new Map(prev).set(page, rows) : prev)),
      );
    }
  }, [first, last, total, queryKey, table, where, order]);

  const columns = info.columns;
  const width = NUMBER_WIDTH + columns.reduce((sum, c) => sum + (c.width ?? 140), 0);
  const visible: { index: number; row: Row | undefined }[] = [];
  for (let i = first; i < last; i++) visible.push({ index: i, row: pages.get(Math.floor(i / PAGE))?.[i % PAGE] });

  const sortBy = (column: Column) =>
    setSort((s) => (s.key === column.key ? { key: column.key, desc: !s.desc } : { key: column.key, desc: ['int', 'money', 'date', 'bool'].includes(column.kind) }));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
        <input
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder={`Search ${info.plural}`}
          className="border-input bg-background h-8 w-64 rounded border px-2"
        />
        <FilterControl info={info} filter={filter} setFilter={setFilter} />
        <span className="text-muted-foreground ml-auto tabular-nums">{total === null ? '…' : `${int(total)} ${info.plural}`}</span>
      </div>
      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto text-sm">
        <div style={{ width, height: ROW_HEIGHT * ((total ?? 0) + 1) }} className="relative">
          <div className="bg-muted sticky top-0 z-20 flex border-b font-medium" style={{ height: ROW_HEIGHT, width }}>
            <div className="bg-muted sticky left-0 z-30 shrink-0 border-r" style={{ width: NUMBER_WIDTH }} />
            {columns.map((c, i) => (
              <button
                key={c.key}
                type="button"
                title={c.help ?? `Sort by ${c.label}`}
                onClick={() => sortBy(c)}
                className={`flex shrink-0 items-center gap-1 truncate border-r px-2 text-left hover:bg-slate-200 ${i === 0 ? 'bg-muted sticky z-30' : ''}`}
                style={{ width: c.width ?? 140, left: i === 0 ? NUMBER_WIDTH : undefined }}
              >
                <span className="truncate">{c.label}</span>
                {sort.key === c.key && <span>{sort.desc ? '↓' : '↑'}</span>}
              </button>
            ))}
          </div>
          {visible.map(({ index, row }) => (
            <div
              key={index}
              onClick={() => row && openRecord(info.type, String(row.id))}
              className="group absolute left-0 flex cursor-pointer border-b hover:bg-blue-50"
              style={{ top: ROW_HEIGHT * (index + 1), height: ROW_HEIGHT, width }}
            >
              <div
                className="text-muted-foreground bg-background sticky left-0 z-10 flex shrink-0 items-center justify-end border-r pr-2 text-xs tabular-nums group-hover:bg-blue-50"
                style={{ width: NUMBER_WIDTH }}
              >
                {index + 1}
              </div>
              {columns.map((c, i) => (
                <div
                  key={c.key}
                  className={`flex shrink-0 items-center gap-1 overflow-hidden border-r px-2 whitespace-nowrap ${i === 0 ? 'bg-background sticky z-10 font-medium group-hover:bg-blue-50' : ''}`}
                  style={{ width: c.width ?? 140, left: i === 0 ? NUMBER_WIDTH : undefined }}
                >
                  {row ? renderValue(c, row[c.key]) : <span className="bg-muted h-3 w-2/3 rounded" />}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const FilterControl: FC<{ info: RecordTypeInfo; filter: GridFilter | null; setFilter: (f: GridFilter | null) => void }> = ({
  info,
  filter,
  setFilter,
}) => {
  const filterable = info.columns.filter((c) => FILTERABLE.has(c.kind));
  const initialKey = info.defaultFilter?.key ?? filterable[0]?.key ?? '';
  const [key, setKey] = useState<string>(initialKey);
  useEffect(() => setKey(initialKey), [info]); // eslint-disable-line react-hooks/exhaustive-deps
  const column = filterable.find((c) => c.key === key);
  const valuesSql = useMemo(() => {
    if (!column) return null;
    const table = `records_${info.plural}`;
    if (column.kind === 'bool') return null;
    if (column.kind === 'tags') return `SELECT v AS value, count(*)::INTEGER AS n FROM ${table}, unnest(${key}) AS t(v) GROUP BY 1 ORDER BY 2 DESC LIMIT 60`;
    return `SELECT coalesce(${key}::VARCHAR, '(empty)') AS value, count(*)::INTEGER AS n FROM ${table} GROUP BY 1 ORDER BY 2 DESC LIMIT 60`;
  }, [column, key, info]);
  const { rows } = useQuery(valuesSql);
  const options = column?.kind === 'bool' ? [{ value: 'true', n: null }, { value: 'false', n: null }] : rows;
  if (filterable.length === 0) return null;
  return (
    <div className="flex items-center gap-1">
      <span className="text-muted-foreground">Where</span>
      <select value={key} onChange={(e) => (setKey(e.target.value), setFilter(null))} className="border-input bg-background h-8 rounded border px-1">
        {filterable.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </select>
      <span className="text-muted-foreground">is</span>
      <select
        value={filter?.key === key ? filter.value : ''}
        onChange={(e) => setFilter(e.target.value ? { key, value: e.target.value } : null)}
        className="border-input bg-background h-8 max-w-56 rounded border px-1"
      >
        <option value="">anything</option>
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {column?.kind === 'bool' ? (o.value === 'true' ? 'yes' : 'no') : `${o.value} (${int(Number(o.n))})`}
          </option>
        ))}
      </select>
    </div>
  );
};
