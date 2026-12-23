import { useEffect, useRef, useState, type FC, type PointerEvent } from 'react';
import { anchorAt, ChartTip, TipRow, type TipAnchor } from '../components/ChartTip';
import { Loading } from '../components/Loading';
import { int, isoDate, money, monthLabel, longDate } from '../format';
import { useQuery } from '../records/sql';
import type { Column } from '../records/types';
import { filterSql, ident, isCategory, isLinked, isNumeric, measureSql, numberLabel, valueName, valueSql } from './filters';
import { css, softColor, valueColor } from './palette';
import { columnOf, type View } from './view';

const DAY = 86_400_000;
const COMPACT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });

/** Whether a column has a chart: categories as bars, numbers and dates as a histogram. */
export const isCharted = (c: Column) => isCategory(c) || isNumeric(c) || c.kind === 'date';

/** A chart of one column that also filters it: click a bar, or drag across a histogram. */
export const ColumnChart: FC<{ view: View; column: string }> = ({ view, column }) => {
  const c = columnOf(view.source, column);
  if (!c) return null;
  return isCategory(c) ? <CategoryBars view={view} column={c} /> : <Histogram view={view} column={c} className="h-32" />;
};

const BARS = 12;

/** Rows per value of a category, the most common first, under every filter but the column's own, so each value stays clickable. */
function useValueCounts(view: View, column: Column) {
  const from = `${view.source.table} WHERE ${view.predicateWithout({ column: column.key })}`;
  const values = column.kind === 'tags' ? `SELECT unnest(${ident(column.key)}) AS v FROM ${from}` : `SELECT ${valueSql(column)} AS v FROM ${from}`;
  const { previous, loading, error } = useQuery(
    `SELECT v, count(*)::INTEGER AS n, (count(*) OVER ())::INTEGER AS kinds, (sum(count(*)) OVER ())::INTEGER AS total
     FROM (${values}) GROUP BY v ORDER BY n DESC, v LIMIT ${BARS}`,
    view.source.needs,
  );
  return { rows: previous.map((r) => ({ value: r.v as string | null, n: Number(r.n), kinds: Number(r.kinds), total: Number(r.total) })), loading, error };
}

/** A bar per value, in the value's color. */
export const CategoryBars: FC<{ view: View; column: Column }> = ({ view, column }) => {
  const { rows, loading, error } = useValueCounts(view, column);
  if (error) return <p className="text-destructive text-xs">{error}</p>;
  if (rows.length === 0) return loading ? <Loading compact /> : <p className="text-muted-foreground text-xs">No values.</p>;
  const picked = view.picked(column.key);
  const most = Math.max(...rows.map((r) => r.n));
  const more = rows[0]!.kinds - rows.length;
  return (
    <div className="space-y-0.5 text-xs">
      {rows.map(({ value, n }) => {
        const on = picked.length === 0 || picked.includes(value);
        return (
          <button
            key={String(value)}
            type="button"
            aria-pressed={picked.includes(value)}
            onClick={() => view.toggle(column.key, value)}
            className="hover:bg-muted relative flex h-5 w-full items-center justify-between gap-2 overflow-hidden rounded-sm px-1.5 text-left"
          >
            <span
              className={`absolute inset-y-0 left-0 rounded-sm ${on ? '' : 'opacity-25'}`}
              style={{ width: `${(100 * n) / most}%`, background: css(softColor(valueColor(column, value))) }}
            />
            <span className={`relative truncate ${on ? '' : 'text-muted-foreground'}`}>{valueName(column, value)}</span>
            <span className="text-muted-foreground relative tabular-nums">{int(n)}</span>
          </button>
        );
      })}
      {more > 0 && <p className="text-muted-foreground px-1.5">and {more} more, in the column's filter</p>}
    </div>
  );
};

/**
 * A column's distribution in the height of a table header, which also
 * filters: a histogram to drag across for numbers, dates and how many records
 * a link column links to, a ribbon of values to click for categories, and for
 * text the share filled in.
 */
export const HeaderChart: FC<{ view: View; column: Column }> = ({ view, column }) => {
  if (isCategory(column)) return <ValueRibbon view={view} column={column} />;
  if (isCharted(column) || isLinked(column)) return <Histogram view={view} column={column} bins={24} mini className="h-full w-full" />;
  return <FilledRibbon view={view} column={column} />;
};

const shareOf = (n: number, total: number) => {
  const percent = total === 0 ? 0 : (100 * n) / total;
  return percent > 0 && percent < 0.1 ? '<0.1%' : `${percent.toFixed(percent > 0 && percent < 1 ? 1 : 0)}%`;
};

interface Segment {
  key: string;
  name: string;
  n: number;
  color: string;
  /** Whether the column's filter picks it. */
  picked: boolean;
  /** Filters to it, or stops; absent for a segment that lumps values together. */
  toggle?: () => void;
}

/**
 * Segments as wide as their share of the rows, each a button that filters.
 * The tooltip lists them all, as some are too thin to find by pointing.
 */
const Ribbon: FC<{ title: string; segments: Segment[]; total: number }> = ({ title, segments, total }) => {
  const [tip, setTip] = useState<{ key: string; at: TipAnchor } | null>(null);
  const filtered = segments.some((s) => s.picked);
  const current = tip && segments.find((s) => s.key === tip.key);
  return (
    <div className="flex h-3 w-full overflow-hidden rounded-sm" onPointerLeave={() => setTip(null)} onBlur={() => setTip(null)}>
      {segments.map((s) => {
        const props = {
          onPointerMove: (ev: PointerEvent) => setTip({ key: s.key, at: anchorAt(ev.currentTarget, ev.clientX) }),
          className: `h-full min-w-[2px] border-r border-white/80 last:border-0 ${s.toggle ? 'cursor-pointer hover:brightness-90' : ''} ${filtered && !s.picked ? 'opacity-25' : ''}`,
          style: { flexGrow: s.n, flexBasis: 0, background: s.color },
        };
        return s.toggle ? (
          <button
            key={s.key}
            type="button"
            aria-pressed={s.picked}
            aria-label={`${s.name}, ${int(s.n)}`}
            onClick={s.toggle}
            onFocus={(ev) => {
              const { left, width } = ev.currentTarget.getBoundingClientRect();
              if (ev.currentTarget.matches(':focus-visible')) setTip({ key: s.key, at: anchorAt(ev.currentTarget, left + width / 2) });
            }}
            {...props}
          />
        ) : (
          <span key={s.key} {...props} />
        );
      })}
      {tip && current && (
        <ChartTip at={tip.at} title={title} hint={current.toggle && (current.picked ? `Click to stop filtering to ${current.name}` : `Click to filter to ${current.name}`)}>
          {segments.map((s) => (
            <TipRow key={s.key} color={s.color} name={s.name} count={int(s.n)} share={shareOf(s.n, total)} current={s === current} />
          ))}
        </ChartTip>
      )}
    </div>
  );
};

const ValueRibbon: FC<{ view: View; column: Column }> = ({ view, column }) => {
  const { rows } = useValueCounts(view, column);
  const total = rows[0]?.total ?? 0;
  const rest = total - rows.reduce((sum, r) => sum + r.n, 0);
  const picked = view.picked(column.key);
  const segments: Segment[] = rows.map(({ value, n }) => ({
    key: `value ${value}`,
    name: valueName(column, value),
    n,
    color: css(valueColor(column, value)),
    picked: picked.includes(value),
    toggle: () => view.toggle(column.key, value),
  }));
  if (rest > 0) segments.push({ key: 'rest', name: `${rows[0]!.kinds - rows.length} other values`, n: rest, color: '#e2e8f0', picked: false });
  return <Ribbon title={column.label} segments={segments} total={total} />;
};

const FilledRibbon: FC<{ view: View; column: Column }> = ({ view, column }) => {
  const filled = filterSql(column, { op: 'filled', filled: true });
  const { previous } = useQuery(
    `SELECT count(*) FILTER (WHERE ${filled})::INTEGER AS n, count(*)::INTEGER AS total FROM ${view.source.table} WHERE ${view.predicateWithout({ column: column.key })}`,
    view.source.needs,
  );
  const total = Number(previous[0]?.total ?? 0);
  const n = Number(previous[0]?.n ?? 0);
  // A column with a value in every row has nothing to filter by.
  if (total === 0 || n === total) return null;
  const filter = view.filters[column.key];
  const on = filter?.op === 'filled' ? filter.filled : null;
  const part = (isFilled: boolean, name: string, count: number, color: string): Segment => ({
    key: name,
    name,
    n: count,
    color,
    picked: on === isFilled,
    toggle: () => view.setFilter(column.key, on === isFilled ? null : { op: 'filled', filled: isFilled }),
  });
  const segments = [part(true, 'Filled in', n, '#94a3b8'), part(false, 'Empty', total - n, '#e2e8f0')];
  return <Ribbon title={column.label} segments={segments.filter((s) => s.n > 0)} total={total} />;
};

/** The smallest of 1, 2, 5, 10, 20, 50… that is at least `x`. */
function niceStep(x: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(x, 1)));
  return power * ([1, 2, 5, 10].find((m) => m * power >= x) ?? 10);
}

interface HistogramProps {
  view: View;
  column: Column;
  /** Larger values are counted in the last bar; by default, one that keeps a long tail from flattening the rest. */
  cap?: number;
  bins?: number;
  label?: string;
  /** Only the kept rows' bars, with no axes, for a table header. */
  mini?: boolean;
  className?: string;
}

/**
 * How many rows fall in each range: every row in a pale bar, the ones the
 * filters keep over it, and a dashed line at the kept rows' median. Dragging
 * across it filters the column to a range; a click clears that. A link
 * column's bars are how many records each row links to, one bar per count.
 */
export const Histogram: FC<HistogramProps> = ({ view, column, cap, bins = 30, label, mini = false, className = 'h-full' }) => {
  const { table, needs } = view.source;
  const isDate = column.kind === 'date';
  const counts = isLinked(column);
  // Days since 1970 for a date, so both kinds bin alike.
  const x = isDate ? `(${ident(column.key)} - DATE '1970-01-01')` : `${measureSql(column)}::DOUBLE`;
  const { rows: extent, error: extentError } = useQuery(
    `SELECT min(${x})::DOUBLE AS lo, max(${x})::DOUBLE AS hi, quantile_cont(${x}, 0.98)::DOUBLE AS most FROM ${table}`,
    needs,
  );
  const e = extent[0];
  const hiAll = Number(e?.hi ?? 0);
  // Most rows link to no more than a few records, so counts are never merged but in the last bar.
  const hi = counts ? Math.min(hiAll, bins - 1) : cap !== undefined ? Math.min(cap, hiAll) : !isDate && hiAll > 1.5 * Number(e?.most) ? Number(e?.most) : hiAll;
  const step = counts ? 1 : niceStep((hi - Number(e?.lo ?? 0)) / bins);
  const lo = counts ? 0 : Math.floor(Number(e?.lo ?? 0) / step) * step;
  const count = Math.max(1, Math.floor((hi - lo) / step) + 1);
  const kept = view.predicateWithout({ column: column.key });
  const own = view.predicate;
  const { previous: rows, error } = useQuery(
    e && e.lo !== null
      ? `SELECT least(greatest(floor((${x} - ${lo}) / ${step}), 0), ${count - 1})::INTEGER AS bin, count(*)::INTEGER AS every,
           count(*) FILTER (WHERE ${kept})::INTEGER AS kept,
           (SELECT median(${x})::DOUBLE FROM ${table} WHERE ${own}) AS middle
         FROM ${table} WHERE ${x} IS NOT NULL GROUP BY 1`
      : null,
    needs,
  );

  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => entry && setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [tip, setTip] = useState<{ bin: number; at: TipAnchor } | null>(null);

  const left = mini ? 0 : 34;
  const right = mini ? 0 : 8;
  const top = mini ? 1 : 6;
  const bottom = mini ? 0 : label ? 30 : 16;
  const plotWidth = Math.max(0, size.width - left - right);
  const plotHeight = Math.max(0, size.height - bottom - top);
  const most = Math.max(1, ...rows.map((r) => Number(mini ? r.kept : r.every)));
  const barWidth = plotWidth / count;
  const y = (n: number) => top + plotHeight * (1 - n / most);
  const binAt = (ev: PointerEvent) => {
    const rect = box.current!.getBoundingClientRect();
    return Math.min(count - 1, Math.max(0, Math.floor((ev.clientX - rect.left - left) / barWidth)));
  };

  const filter = view.filters[column.key];
  const range =
    filter?.op === 'range' ? filter : counts && filter?.op === 'filled' ? (filter.filled ? { min: 1, max: null } : { min: null, max: 0 }) : null;
  const position = (v: number | string) => (typeof v === 'string' ? Date.parse(v) / DAY : v);
  const inRange = (bin: number) => {
    if (drag) return bin >= Math.min(drag.from, drag.to) && bin <= Math.max(drag.from, drag.to);
    if (!range) return true;
    const start = lo + bin * step;
    return (range.min === null || start + step > position(range.min)) && (range.max === null || start <= position(range.max));
  };

  const finish = () => {
    if (!drag) return;
    const [a, b] = [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)];
    setDrag(null);
    if (a === b && range) return view.setFilter(column.key, null);
    const value = (n: number) => (isDate ? isoDate(n * DAY) : n);
    view.setFilter(column.key, {
      op: 'range',
      min: a === 0 ? null : value(lo + a * step),
      // The last bar holds everything above it.
      max: b === count - 1 ? null : value(lo + (b + 1) * step - 1),
    });
  };

  const tick = (n: number) => (isDate ? monthLabel(n * DAY) : numberLabel(column, n));
  const ticks = (size.width > 420 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1]).map((f) => Math.round(f * (count - 1)));
  const middle = rows[0]?.middle == null ? null : Math.min(Number(rows[0].middle), lo + count * step);

  /** The bars the tooltip describes: the one under the pointer, or those dragged across. */
  const [first, last] = drag ? [Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)] : [tip?.bin ?? 0, tip?.bin ?? 0];
  const described = rows.filter((r) => Number(r.bin) >= first && Number(r.bin) <= last);
  const sum = (key: 'kept' | 'every', of: typeof rows) => of.reduce((n, r) => n + Number(r[key]), 0);
  const [keptHere, everyHere] = [sum('kept', described), sum('every', described)];
  const exact = (n: number) => (isDate ? longDate(n * DAY) : column.kind === 'money' ? money(n) : numberLabel(column, n));
  const from = exact(lo + first * step);
  // A whole-number or date bar one unit wide holds a single value.
  const to = exact(lo + (last + 1) * step - (isDate || column.kind === 'int' || column.kind === 'year' || counts ? 1 : 0));
  const values = last === count - 1 && hi < hiAll ? `${from} or more` : from === to ? from : `${from} to ${to}`;
  const span = counts ? `${values} linked` : values;

  return (
    <div ref={box} className={`relative ${className}`}>
      {error || extentError ? (
        <p className="text-destructive text-xs">{error ?? extentError}</p>
      ) : e && e.lo === null ? (
        mini ? null : <p className="text-muted-foreground text-xs">No values.</p>
      ) : rows.length === 0 ? (
        mini ? null : <Loading compact />
      ) : (
        <svg
          width={size.width}
          height={size.height}
          className="absolute inset-0 cursor-crosshair touch-pan-y select-none"
          role="img"
          aria-label={`Histogram of ${column.label}`}
          onPointerDown={(ev) => {
            ev.currentTarget.setPointerCapture(ev.pointerId);
            setDrag({ from: binAt(ev), to: binAt(ev) });
          }}
          onPointerMove={(ev) => {
            setTip({ bin: binAt(ev), at: anchorAt(ev.currentTarget, ev.clientX) });
            if (drag) setDrag({ ...drag, to: binAt(ev) });
          }}
          onPointerLeave={() => setTip(null)}
          onPointerUp={finish}
          onPointerCancel={() => {
            setDrag(null);
            setTip(null);
          }}
        >
          {!mini && [0, most].map((n) => (
            <text key={n} x={left - 4} y={y(n) + 4} textAnchor="end" fontSize={10} className="fill-muted-foreground">
              {COMPACT.format(n)}
            </text>
          ))}
          {rows.map((r) => {
            const bin = Number(r.bin);
            const bar = (n: number, className: string) => {
              // A count few rows have stays visible beside one that nearly all have.
              const height = Math.max(counts && n > 0 ? 2 : 0, top + plotHeight - y(n));
              return <rect x={left + bin * barWidth + 0.5} y={top + plotHeight - height} width={Math.max(1, barWidth - 1)} height={height} className={className} />;
            };
            return (
              <g key={bin}>
                {!mini && bar(Number(r.every), 'fill-slate-200')}
                {bar(Number(r.kept), inRange(bin) ? 'fill-[#257de0]' : 'fill-slate-300')}
              </g>
            );
          })}
          {!mini && middle !== null && (
            <line x1={left + ((middle - lo) / step) * barWidth} x2={left + ((middle - lo) / step) * barWidth} y1={top} y2={top + plotHeight} stroke="#333" strokeDasharray="3 3" />
          )}
          {!mini && [...new Set(ticks)].map((bin) => (
            <text key={bin} x={left + bin * barWidth} y={top + plotHeight + 12} textAnchor={bin === count - 1 ? 'end' : 'middle'} fontSize={10} className="fill-muted-foreground">
              {tick(lo + bin * step)}
              {bin === count - 1 && hi < hiAll ? '+' : ''}
            </text>
          ))}
          {label && (
            <text x={left + plotWidth / 2} y={size.height - 3} textAnchor="middle" fontSize={11} className="fill-muted-foreground">
              {label}
            </text>
          )}
        </svg>
      )}
      {tip && rows.length > 0 && (
        <ChartTip at={tip.at} title={column.label} hint={drag ? 'Release to filter to this range' : range ? 'Drag to change the range, click to clear it' : 'Drag across to filter to a range'}>
          <TipRow color="#257de0" name={span} count={int(keptHere)} share={shareOf(keptHere, sum('kept', rows))} current />
          {keptHere < everyHere && <p className="text-muted-foreground leading-5">{int(everyHere)} without the other filters</p>}
          {middle !== null && (
            <p className="text-muted-foreground flex justify-between leading-5">
              Median <span className="tabular-nums">{exact(Number(rows[0]!.middle))}</span>
            </p>
          )}
        </ChartTip>
      )}
    </div>
  );
};
