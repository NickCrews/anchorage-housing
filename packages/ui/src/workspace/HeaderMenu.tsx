import { Popover, PopoverContent, PopoverTrigger } from '@sqlrooms/ui';
import { useEffect, useState, type FC, type ReactNode } from 'react';
import { int } from '../format';
import { Tag } from '../records/Badge';
import { ColumnTip } from '../records/ColumnTip';
import { useQuery } from '../records/sql';
import type { Column } from '../records/types';
import { isCategory, isLinked, isNumeric, valueCountsSql, valueName, type Filter } from '../queries/filters';
import type { ColumnLayout } from './columnLayout';
import { ResizeHandle } from './ResizeHandle';
import type { useColumnDrag } from './useColumnDrag';
import type { View } from './view';

/** A column header of the grid: its name, what it means, whether it is sorted or filtered, and a menu to do both. */
export const HeaderMenu: FC<{
  view: View;
  column: Column & { width: number };
  layout: ColumnLayout;
  /** Makes the name a handle that moves the column. */
  drag: ReturnType<ReturnType<typeof useColumnDrag>['handlers']>;
  className: string;
  style: React.CSSProperties;
}> = ({ view, column, layout, drag, className, style }) => {
  const [open, setOpen] = useState(false);
  const sorted = view.sort.key === column.key;
  const filtered = column.key in view.filters;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className={`group/head ${className}`} style={style}>
      <PopoverTrigger {...drag} className={`flex h-full min-w-0 flex-1 items-center gap-1 text-left ${filtered ? 'text-primary' : ''}`}>
        <span className="truncate">{column.label}</span>
        {sorted && <span aria-label={view.sort.desc ? 'sorted, highest first' : 'sorted, lowest first'}>{view.sort.desc ? '↓' : '↑'}</span>}
        {filtered && (
          <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0" aria-label="filtered">
            <path d="M1 2h14L10 8.5V14l-4-2V8.5z" fill="currentColor" />
          </svg>
        )}
        <svg viewBox="0 0 16 16" className="hidden h-3 w-3 shrink-0 opacity-50 group-hover/head:block" aria-hidden>
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </PopoverTrigger>
      <ColumnTip column={column} from={view.source} />
      <ResizeHandle column={column} layout={layout} />
      </div>
      <PopoverContent align="start" className="w-72 space-y-3 p-3 text-sm">
        <SortButtons view={view} column={column} onDone={() => setOpen(false)} />
        <ColumnFilter view={view} column={column} />
        {filtered && (
          <button type="button" onClick={() => view.setFilter(column.key, null)} className="text-primary text-xs underline">
            Clear this filter
          </button>
        )}
        <PlaceButtons column={column} layout={layout} />
      </PopoverContent>
    </Popover>
  );
};

/** Moves the column one place, for a keyboard or touch screen, and undoes every change to the table's columns. */
const PlaceButtons: FC<{ column: Column; layout: ColumnLayout }> = ({ column, layout }) => {
  const at = layout.columns.findIndex((c) => c.key === column.key);
  const button = (label: string, gap: number, disabled: boolean) => (
    <button type="button" disabled={disabled} onClick={() => layout.move(column.key, gap)} className="hover:bg-muted flex-1 rounded border px-2 py-1 text-xs disabled:pointer-events-none disabled:opacity-40">
      {label}
    </button>
  );
  return (
    <div>
      <Label>Column</Label>
      <div className="flex gap-1">
        {button('← Move left', at - 1, at === 0)}
        {button('Move right →', at + 2, at === layout.columns.length - 1)}
      </div>
      {layout.changed && (
        <button type="button" onClick={layout.reset} className="text-primary mt-2 text-xs underline">
          Reset all column widths and order
        </button>
      )}
    </div>
  );
};

const SortButtons: FC<{ view: View; column: Column; onDone: () => void }> = ({ view, column, onDone }) => {
  const [low, high] =
    column.kind === 'date'
      ? ['Oldest first', 'Newest first']
      : isNumeric(column)
        ? ['Lowest first', 'Highest first']
        : column.kind === 'bool'
          ? ['No first', 'Yes first']
          : column.kind === 'links' || column.kind === 'tags'
            ? ['Fewest first', 'Most first']
            : ['A to Z', 'Z to A'];
  const button = (desc: boolean, label: string) => {
    const on = view.sort.key === column.key && view.sort.desc === desc;
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => {
          view.setSort({ key: column.key, desc });
          onDone();
        }}
        className={`flex-1 rounded border px-2 py-1 text-xs ${on ? 'border-primary text-primary font-medium' : 'hover:bg-muted'}`}
      >
        {desc ? '↓' : '↑'} {label}
      </button>
    );
  };
  return (
    <div className="flex gap-2">
      {button(false, low)}
      {button(true, high)}
    </div>
  );
};

const ColumnFilter: FC<{ view: View; column: Column }> = ({ view, column }) => {
  if (isCategory(column)) return <ValuesFilter view={view} column={column} />;
  if (isNumeric(column) || column.kind === 'date') return <RangeFilter view={view} column={column} />;
  return (
    <>
      <ContainsFilter view={view} column={column} />
      {column.kind === 'links' && <RangeFilter view={view} column={column} />}
      <FilledFilter view={view} column={column} />
    </>
  );
};

const Label: FC<{ children: ReactNode }> = ({ children }) => <p className="text-muted-foreground mb-1 text-xs font-medium">{children}</p>;

/** Every value with its count under the other filters, to tick. */
const ValuesFilter: FC<{ view: View; column: Column }> = ({ view, column }) => {
  const [find, setFind] = useState('');
  const from = `${view.source.table} WHERE ${view.predicateWithout({ column: column.key })}`;
  const { previous: rows, error } = useQuery(
    valueCountsSql(column, from),
    view.source.needs,
  );
  const picked = view.picked(column.key);
  const name = (v: unknown) => valueName(column, v as string | null);
  // A picked value stays listed when the other filters leave it no rows, so it can be unticked.
  const all = [...rows, ...picked.filter((p) => !rows.some((r) => r.value === p)).map((value) => ({ value, n: 0 }))];
  const shown = all.filter((r) => name(r.value).toLowerCase().includes(find.toLowerCase()));
  if (error) return <p className="text-destructive text-xs">{error}</p>;
  return (
    <div>
      <Label>Show only</Label>
      {rows.length > 8 && (
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a value" className="border-input bg-background mb-1 h-7 w-full rounded border px-2 text-xs" />
      )}
      <div className="max-h-56 overflow-y-auto">
        {shown.map((r) => (
          <label key={String(r.value)} className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded px-1 py-0.5">
            <input type="checkbox" checked={picked.includes(r.value as string | null)} onChange={() => view.toggle(column.key, r.value as string | null)} />
            <span className="flex min-w-0 flex-1">
              {r.value === null ? <span className="text-muted-foreground">{name(null)}</span> : <Tag column={column} value={String(r.value)} />}
            </span>
            <span className="text-muted-foreground text-xs tabular-nums">{int(Number(r.n))}</span>
          </label>
        ))}
      </div>
    </div>
  );
};

/** An input that applies its text shortly after typing stops. */
const Typed: FC<{ value: string; onChange: (text: string) => void; type?: string; label: string }> = ({ value, onChange, type = 'text', label }) => {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text), 300);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return (
    <input type={type} value={text} aria-label={label} placeholder={label} onChange={(e) => setText(e.target.value)} className="border-input bg-background h-8 w-full min-w-0 rounded border px-2 text-xs" />
  );
};

const RangeFilter: FC<{ view: View; column: Column }> = ({ view, column }) => {
  const filter = view.filters[column.key];
  const { min, max } = filter?.op === 'range' ? filter : { min: null, max: null };
  const set = (end: 'min' | 'max', text: string) => {
    const value = text === '' ? null : column.kind === 'date' ? text : Number(text);
    const next: Filter = { op: 'range', min, max, [end]: value };
    view.setFilter(column.key, next.min === null && next.max === null ? null : next);
  };
  const type = column.kind === 'date' ? 'date' : 'number';
  return (
    <div>
      <Label>{isLinked(column) ? 'How many, between' : 'Between'}</Label>
      <div className="flex items-center gap-2">
        <Typed type={type} label="From" value={min === null ? '' : String(min)} onChange={(t) => set('min', t)} />
        <span className="text-muted-foreground text-xs">and</span>
        <Typed type={type} label="To" value={max === null ? '' : String(max)} onChange={(t) => set('max', t)} />
      </div>
    </div>
  );
};

const ContainsFilter: FC<{ view: View; column: Column }> = ({ view, column }) => {
  const filter = view.filters[column.key];
  return (
    <div>
      <Label>Contains</Label>
      <Typed
        label={isLinked(column) ? 'Name of a linked record' : 'Text'}
        value={filter?.op === 'contains' ? filter.text : ''}
        onChange={(text) => view.setFilter(column.key, text ? { op: 'contains', text } : null)}
      />
    </div>
  );
};

const FilledFilter: FC<{ view: View; column: Column }> = ({ view, column }) => {
  const filter = view.filters[column.key];
  const value = filter?.op === 'filled' ? filter.filled : null;
  return (
    <div className="flex gap-3 text-xs">
      {([true, false] as const).map((filled) => (
        <label key={String(filled)} className="flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" checked={value === filled} onChange={() => view.setFilter(column.key, value === filled ? null : { op: 'filled', filled })} />
          {filled ? 'Filled in' : 'Empty'}
        </label>
      ))}
    </div>
  );
};
