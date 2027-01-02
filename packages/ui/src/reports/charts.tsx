import { useContext, useState, type CSSProperties, type FC, type ReactNode } from 'react';

import { anchorAt, ChartTip, type TipAnchor } from '../components/ChartTip';
import { InfoTip } from '../components/InfoTip';
import { int } from '../format';
import type { Dwelling } from '../owners/figures';
import type { List } from '../owners/RecordList';
import { BLUE, SERIES_COLORS } from './colors';
import { OpenList, useDwellingList } from './lists';
import { scaleTo } from './scale';

/** What a row shows for one group. */
interface Mark {
  /** What the value says, at the end of its mark. */
  text: string;
  /** How many the value is worked out from, in parentheses after it. For a chart where that differs enough to change how far to trust a figure. */
  count?: number;
  /** What else there is to say, such as how many it counts. A phone has no room for it, so `tip` says it too. */
  note?: string;
  tip?: string;
  /** The records it counts, and what the button in the tip that opens them says. */
  records?: { label: string; list: List };
}

/** A name, and a mark for each of the chart's groups in their order. A click opens `dwellings`. */
interface Row<M extends Mark> {
  key: string;
  name: string;
  /** Null for a group with too little to show. */
  marks: readonly (M | null)[];
  /** What the name means, for a name that doesn't say it all. It opens from the name. */
  help?: string;
  /** A made-up case that is in the row, at the end of its tips. */
  example?: string;
  dwellings?: Dwelling[];
  /** A row the reader asked about, named in bold. */
  isPicked?: boolean;
  /** In a chart of one group, sets a row apart: `GREY` for a whole or an average among its parts. */
  color?: string;
}

export interface Bar extends Mark {
  value: number;
  /** Where the bar starts, if not at zero, such as a step that starts where the last one ended. */
  from?: number;
}
export type BarRow = Row<Bar>;

export interface Spread extends Mark {
  middle: number;
  /** The middle half of the values. A single value, such as a limit set by law, has none. */
  low?: number;
  high?: number;
}
export type SpreadRow = Row<Spread>;

/** Across a lane: `share` of the width of the scale. */
const across = (share: number) => `calc(var(--scale) * ${share})`;

/**
 * The widest the scale can be with every text inside the lane, where a text starts `share` of the way along it.
 * A `ch` is a digit, and a percent sign and the gap before the text take more.
 */
function widest(texts: { share: number; length: number }[]): string {
  const shares = new Map<number, number>();
  for (const { share, length } of texts) shares.set(length, Math.max(share, shares.get(length) ?? 0));
  return `min(100%, ${[...shares].flatMap(([length, share]) => (share > 0 ? [`(100% - ${length + 2}ch) / ${share}`] : [])).join(', ') || '100%'})`;
}

/** `(467)`, `(57k)`. The tip has the whole number. */
const inParentheses = (n: number | undefined) => (n === undefined ? '' : ` (${n < 10_000 ? int(n) : `${Math.round(n / 1000)}k`})`);

/** The size of the text in the lanes, and the width of the scale, which depends on it. */
const small = 'text-[11px] leading-none [--scale:var(--short)] sm:text-xs sm:leading-none sm:[--scale:var(--long)]';

const Example: FC<{ children: ReactNode }> = ({ children }) => (
  <p className="mt-1.5">
    <b className="font-medium">Example:</b> {children}
  </p>
);

/** What a row's figures mean, one line for each group. */
const Told: FC<{ row: Row<Mark>; series: readonly string[]; children: ReactNode }> = ({ row, series, children }) => {
  const listOf = useDwellingList();
  const open = useContext(OpenList);
  const tips = row.marks.map((m) => m?.tip);
  const many = series.length > 1;
  const only = many ? undefined : row.marks[0]?.records;
  const action = only ? { label: only.label, onClick: () => open(only.list) } : listOf(row.name, tips[0] ?? row.name, row.dwellings ?? []);
  if (!action && !tips.some(Boolean)) return children;
  return (
    <InfoTip label={row.name} text={many ? undefined : tips[0]} figure={children} action={action}>
      {(close) => (
        <>
          {many && (
            <ul className="mt-0.5 space-y-1">
              {series.map((name, i) => {
                const mark = row.marks[i];
                const records = mark?.records;
                return (
                  <li key={i} className="flex gap-1.5">
                    <span className="mt-1 size-2.5 shrink-0 rounded-sm" style={{ background: SERIES_COLORS[i] }} />
                    <span>
                      {tips[i] ?? (mark ? `${name}: ${mark.text}` : `${name}: none, or too few to show.`)}
                      {records && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            close();
                            open(records.list);
                          }}
                          className="text-primary block underline"
                        >
                          {records.label}
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {row.example && <Example>{row.example}</Example>}
        </>
      )}
    </InfoTip>
  );
};

interface LanesProps<M extends Mark> {
  rows: readonly Row<M>[];
  /** The groups' names. A chart whose title says what its only group is needs none. */
  series?: readonly string[];
  /** What the key says for each group, in place of its name. */
  keys?: readonly ReactNode[];
  scale: { low: number; high: number; ticks?: number[]; format?: (n: number) => string };
  /** Where the text after a mark starts. With a `line`, which would run through it, every text is at the end of the scale. */
  endOf: (mark: M) => number;
  draw: (mark: M, color: string, at: (n: number) => string) => ReactNode;
  legend?: ReactNode;
  /** What the marks' counts are of, such as `ads`. */
  counted?: string;
  line?: number;
}

/**
 * Rows of thin marks, a lane for each group, with the lanes of a row close together and
 * the rows apart. The names take the width they need, up to a share of the chart's, and wrap.
 */
function Lanes<M extends Mark>({ rows, series = [], keys = series, scale: { low, high, ticks = [], format }, endOf, draw, legend, counted, line }: LanesProps<M>) {
  const shareOf = (n: number) => (n - low) / (high - low || 1);
  const at = (n: number) => across(shareOf(n));
  const startOf = (mark: M) => (line === undefined ? endOf(mark) : high);
  const marks = rows.flatMap((r) => r.marks.filter((m) => m !== null));
  // The last number under the scale is centered on its end.
  const axis = format ? [{ share: 1, length: format(high).length / 2 - 2 }] : [];
  const textOf = (m: M) => m.text + inParentheses(m.count);
  const widths = {
    '--short': widest([...axis, ...marks.map((m) => ({ share: shareOf(startOf(m)), length: textOf(m).length }))]),
    '--long': widest([...axis, ...marks.map((m) => ({ share: shareOf(startOf(m)), length: textOf(m).length + (m.note ? m.note.length + 1 : 0) }))]),
  } as CSSProperties;
  const many = series.length > 1;
  const hasCounts = counted !== undefined && marks.some((m) => m.count !== undefined);
  return (
    <div>
      {(series.length > 0 || legend || hasCounts) && (
        <div className="text-muted-foreground mb-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {series.map((name, i) => (
            <Key key={i} mark={<span className="size-2.5 shrink-0 rounded-sm" style={{ background: SERIES_COLORS[i] }} />}>
              {keys[i] ?? name}
            </Key>
          ))}
          {legend}
          {hasCounts && <Key mark={<span>(n)</span>}>How many {counted} it is from</Key>}
        </div>
      )}
      <div className="grid grid-cols-[fit-content(38%)_minmax(0,1fr)] gap-x-2.5 text-xs sm:gap-x-4 sm:text-sm" style={widths}>
        {/* Behind the rows, so that no line breaks where a name wraps. */}
        <span className={`pointer-events-none relative col-start-2 ${small}`} style={{ gridRow: `1 / span ${rows.length}` }} aria-hidden>
          {(low < 0 ? [...ticks, 0] : ticks).map((t) => (
            <span key={t} className="bg-border absolute inset-y-0 w-px" style={{ left: at(t) }} />
          ))}
          {line !== undefined && <span className="bg-foreground absolute inset-y-0 w-0.5 -translate-x-1/2" style={{ left: at(line) }} />}
        </span>
        {rows.map((row, n) => (
          <div key={row.key} style={{ gridRow: n + 1 }} className={`col-span-full grid grid-cols-subgrid items-center ${many ? 'py-1' : 'py-0.5'}`}>
            <span className={`leading-tight ${row.isPicked ? 'font-semibold' : ''}`}>{row.help ? <InfoTip label={row.name} word={row.name} text={row.help}>{row.example && <Example>{row.example}</Example>}</InfoTip> : row.name}</span>
            <Told row={row} series={series}>
              <span className={`relative block ${small}`}>
                {row.marks.map((mark, i) => (
                  <span key={i} className="relative flex h-3 items-center sm:h-4">
                    {many && <span className="sr-only">{series[i]}: </span>}
                    {mark ? (
                      <>
                        {draw(mark, many ? SERIES_COLORS[i]! : (row.color ?? BLUE), at)}
                        <span className="absolute pl-1.5 whitespace-nowrap tabular-nums" style={{ left: at(startOf(mark)) }}>
                          <b className="font-semibold">{mark.text}</b>
                          <span className="text-muted-foreground">{inParentheses(mark.count)}</span>
                          {mark.note && <span className="text-muted-foreground hidden sm:inline"> {mark.note}</span>}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground absolute pl-1" style={{ left: at(Math.max(low, 0)) }}>
                        —
                      </span>
                    )}
                  </span>
                ))}
              </span>
            </Told>
          </div>
        ))}
        {format && (
          <span className={`text-muted-foreground relative col-start-2 block h-4 tabular-nums ${small}`} aria-hidden>
            {ticks.map((t, i) => (
              <span key={t} className={`absolute -translate-x-1/2 ${ticks.length > 4 && i % 2 === 1 ? 'hidden sm:inline' : ''}`} style={{ left: at(t) }}>
                {format(t)}
              </span>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

const moves = 'transition-all duration-200 motion-reduce:transition-none';

/** Amounts as bars from zero, side by side for each group. Amounts below zero run to the left. `max` fixes the end of the scale. */
export const Bars: FC<{ rows: readonly BarRow[]; series?: readonly string[]; keys?: readonly ReactNode[]; max?: number; counted?: string }> = ({ rows, series, keys, max, counted }) => {
  const ends = rows.flatMap((r) => r.marks.flatMap((m) => (m ? [m.value, m.from ?? 0] : [])));
  return (
    <Lanes
      rows={rows}
      series={series}
      keys={keys}
      counted={counted}
      scale={{ low: Math.min(0, ...ends), high: max ?? Math.max(0, ...ends) }}
      endOf={({ value, from = 0 }) => Math.max(value, from)}
      draw={({ value, from = 0 }, color, at) => (
        <span
          className={`absolute inset-y-px min-w-px ${from !== 0 ? 'rounded-xs' : value < 0 ? 'rounded-l-xs' : 'rounded-r-xs'} ${moves}`}
          style={{ left: at(Math.min(value, from)), right: `calc(100% - ${at(Math.max(value, from))})`, background: color }}
        />
      )}
    />
  );
};

/** The middle half of each group's values as a band, with the middle one as a dot. `line` draws one amount across every row, to see where in each band it falls. */
export const Spreads: FC<{ rows: readonly SpreadRow[]; series?: readonly string[]; format: (n: number) => string; line?: { value: number; name: string }; noun?: { one: string; many: string } }> = ({
  rows,
  series,
  format,
  line,
  noun = { one: 'dwelling', many: 'dwellings' },
}) => {
  const { top, ticks } = scaleTo(Math.max(line?.value ?? 0, 1, ...rows.flatMap((r) => r.marks.map((m) => m?.high ?? m?.middle ?? 0))));
  return (
    <Lanes
      rows={rows}
      series={series}
      counted={noun.many}
      scale={{ low: 0, high: top, ticks, format }}
      line={line?.value}
      endOf={({ middle, high = middle }) => high}
      legend={
        <>
          <Key
            mark={
              <span className="relative flex h-2 w-7 items-center justify-center rounded-full bg-current/25">
                <span className="size-2 rounded-full bg-current" />
              </span>
            }
          >
            The middle {noun.one}, and the middle half of {noun.many}
          </Key>
          {line && <Key mark={<span className="bg-foreground h-3 w-0.5" />}>{line.name}</Key>}
        </>
      }
      draw={({ low, middle, high }, color, at) => (
        <>
          {low !== undefined && high !== undefined && <span className={`absolute inset-y-[3px] rounded-full opacity-25 sm:inset-y-1 ${moves}`} style={{ left: at(low), right: `calc(100% - ${at(high)})`, background: color }} />}
          <span className={`absolute size-2 -translate-x-1/2 rounded-full sm:size-2.5 ${moves}`} style={{ left: at(middle), background: color }} />
        </>
      )}
    />
  );
};

export const Key: FC<{ mark: ReactNode; children: ReactNode }> = ({ mark, children }) => (
  <span className="inline-flex items-center gap-1.5">
    {mark}
    {children}
  </span>
);

export interface Column {
  key: string | number;
  value: number;
  /** The range the value could be in. */
  low?: number;
  high?: number;
  /** Under the column. Most have none when there are many. */
  label?: string;
  title: string;
  lines: ReactNode;
  color?: string;
  /** Not yet complete. */
  faint?: boolean;
  dwellings?: Dwelling[];
}

/** Amounts as columns side by side, such as months, nights or bins of dwellings. */
export const Columns: FC<{ columns: Column[]; format: (n: number) => string; max?: number; height?: number; name: string }> = ({ columns, format, max, height = 180, name }) => {
  const [tip, setTip] = useState<{ at: TipAnchor; column: Column } | null>(null);
  const listOf = useDwellingList();
  const { top, ticks } = scaleTo(max ?? Math.max(...columns.map((c) => c.high ?? c.value), 1e-9));
  const at = (n: number) => `${(100 * n) / top}%`;
  const thin = columns.length > 40;
  return (
    <div className="flex gap-2 overflow-x-clip pt-2 pr-1" role="group" aria-label={name}>
      <div className="text-muted-foreground relative w-10 shrink-0 text-right text-xs tabular-nums" style={{ height }} aria-hidden>
        {ticks.map((t) => (
          <span key={t} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: at(t) }}>
            {format(t)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative flex" style={{ height }} onMouseLeave={() => setTip(null)}>
          {ticks.map((t) => (
            <span key={t} className="bg-border absolute inset-x-0 h-px" style={{ bottom: at(t) }} />
          ))}
          {columns.map((c) => {
            const list = listOf(c.title, typeof c.lines === 'string' ? c.lines : name, c.dwellings ?? []);
            const show = (e: { currentTarget: HTMLElement }) => {
              const box = e.currentTarget.getBoundingClientRect();
              setTip({ at: anchorAt(e.currentTarget, box.left + box.width / 2), column: c });
            };
            return (
              <button
                key={c.key}
                type="button"
                aria-label={`${c.title}: ${format(c.value)}`}
                onMouseEnter={show}
                onFocus={show}
                onBlur={() => setTip(null)}
                onClick={list?.onClick}
                className={`hover:bg-foreground/5 relative h-full min-w-0 flex-1 ${thin ? '' : 'px-[1px]'} ${list ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <span
                  className={`absolute bottom-0 ${thin ? 'inset-x-0' : 'inset-x-[8%] mx-auto max-w-20 rounded-t'}`}
                  style={{ height: at(c.value), background: c.color ?? BLUE, opacity: c.faint ? 0.35 : 1 }}
                />
                {c.low !== undefined && c.high !== undefined && (
                  <span className="border-foreground/60 absolute left-1/2 w-2.5 -translate-x-1/2 border-y" style={{ bottom: at(c.low), height: at(c.high - c.low) }}>
                    <span className="bg-foreground/60 mx-auto block h-full w-px" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="text-muted-foreground flex border-t pt-1 text-xs" aria-hidden>
          {columns.map((c) => (
            <span key={c.key} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">
              <span className="w-0">
                <span className="inline-block -translate-x-1/2">{c.label}</span>
              </span>
            </span>
          ))}
        </div>
      </div>
      {tip && (
        <ChartTip at={tip.at} title={tip.column.title} hint={tip.column.dwellings?.length ? 'Click to see them' : undefined}>
          {tip.column.lines}
        </ChartTip>
      )}
    </div>
  );
};

/** Parts of a whole, in one bar with a legend that gives each part's share. */
export const Split: FC<{ parts: { name: string; share: number; color: string; note?: string }[] }> = ({ parts }) => (
  <div>
    <div className="flex h-9 gap-0.5" aria-hidden>
      {parts.map((p) => (
        <span key={p.name} className="rounded-sm" style={{ background: p.color, flexGrow: p.share, flexBasis: 0 }} />
      ))}
    </div>
    <ul className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
      {parts.map((p) => (
        <li key={p.name} className="flex gap-2">
          <span className="mt-1 h-3 w-3 shrink-0 rounded-sm" style={{ background: p.color }} />
          <span>
            <b className="font-semibold tabular-nums">{Math.round(100 * p.share)}%</b> {p.name}
            {p.note && <span className="text-muted-foreground block text-xs">{p.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  </div>
);
