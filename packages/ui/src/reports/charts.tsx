import { useState, type FC, type ReactNode } from 'react';

import { anchorAt, ChartTip, type TipAnchor } from '../components/ChartTip';
import { InfoTip } from '../components/InfoTip';
import { int } from '../format';
import type { Dwelling } from '../owners/figures';
import { useDwellingList } from './lists';
import { scaleTo } from './scale';

/** The colors of the reports' charts, told apart by readers with color blindness. */
export const BLUE = '#1c62b3';
export const ORANGE = '#d9591c';
export const GREY = '#8b95a3';

/** A row of a chart: its name, and what its tip says. A click opens `dwellings`. */
interface RowBase {
  key: string;
  name: string;
  tip: string;
  /** What the name means, for a name that doesn't say it all. It opens from the name. */
  help?: string;
  dwellings?: Dwelling[];
  /** The row the reader asked about. It is named in bold, and shown however far down it is. */
  isPicked?: boolean;
}

/** The most rows a chart shows before the reader asks for the rest. */
const ROWS = 12;

/** The first rows of a long chart, and a button that shows the others. */
function useFirst<R extends RowBase>(rows: R[]): { shown: R[]; more: ReactNode } {
  const [all, setAll] = useState(false);
  const long = rows.length > ROWS + 3;
  return {
    shown: long && !all ? rows.filter((r, i) => i < ROWS || r.isPicked) : rows,
    more: long && (
      <button type="button" onClick={() => setAll(!all)} className="mt-2 text-sm underline underline-offset-2">
        {all ? `Show only the first ${ROWS}` : `Show all ${rows.length}`}
      </button>
    ),
  };
}

/** The name of a row, which explains itself if it has to. */
const Name: FC<{ row: RowBase; children?: ReactNode }> = ({ row, children }) => (
  <span className={`text-sm ${row.isPicked ? 'font-semibold' : ''}`}>
    {row.help ? <InfoTip label={row.name} word={row.name} text={row.help} /> : row.name}
    {children}
  </span>
);
const rowClass = 'grid grid-cols-1 items-center gap-x-4 border-b py-1.5 sm:grid-cols-[11rem_minmax(0,1fr)]';

/** A figure that explains itself when pointed at, and opens the dwellings it counts. */
const Told: FC<{ row: RowBase; children: ReactNode }> = ({ row, children }) => {
  const listOf = useDwellingList();
  return <InfoTip label={row.name} text={row.tip} figure={children} action={listOf(row.name, row.tip, row.dwellings ?? [])} />;
};

export interface BarRow extends RowBase {
  value: number;
  /** What the value says, at the end of its bar. */
  text: string;
  note?: string;
  /** Another amount to compare it with, such as the same share somewhere else. */
  other?: number;
}

/** Amounts as bars from zero, one row for each. `mark` draws a line across them all, such as the share of the whole Muni. `other` names what each row's own `other` is. */
export const Bars: FC<{ rows: BarRow[]; max?: number; mark?: { value: number; name: string }; other?: string; color?: string }> = ({ rows, max, mark, other, color = BLUE }) => {
  const top = max ?? Math.max(...rows.map((r) => Math.max(r.value, r.other ?? 0)), mark?.value ?? 0, 1e-9);
  const { shown, more } = useFirst(rows);
  return (
    <div>
      {other && <OtherKey>{other}</OtherKey>}
      {shown.map((row) => (
        <div key={row.key} className={rowClass}>
          <Name row={row} />
          <Told row={row}>
            <span className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-3">
              <span className="relative block h-3.5">
                <span className="block h-full min-w-px rounded-r" style={{ width: `${(100 * row.value) / top}%`, background: color }} />
                {mark && <span className="bg-foreground absolute -inset-y-1 w-0.5" style={{ left: `${(100 * mark.value) / top}%` }} />}
                {row.other !== undefined && <OtherMark left={`${(100 * row.other) / top}%`} />}
              </span>
              <span className="text-sm leading-tight tabular-nums">
                <b className="font-semibold">{row.text}</b>
                {row.note && <span className="text-muted-foreground block text-xs">{row.note}</span>}
              </span>
            </span>
          </Told>
        </div>
      ))}
      {more}
      {mark && (
        <p className="text-muted-foreground mt-2 flex items-center gap-2 text-xs">
          <span className="bg-foreground h-3.5 w-0.5" /> {mark.name}
        </p>
      )}
    </div>
  );
};

/** Where an amount to compare with falls on a row. */
const OtherMark: FC<{ left: string }> = ({ left }) => <span className="ring-background absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full ring-1" style={{ left, background: ORANGE }} />;
const OtherKey: FC<{ children: ReactNode }> = ({ children }) => (
  <p className="text-muted-foreground mb-2 text-xs">
    <Key mark={<span className="h-4 w-1 rounded-full" style={{ background: ORANGE }} />}>{children}</Key>
  </p>
);

export interface SpanRow extends RowBase {
  /** Where the bar starts and ends. A change starts at 0, and a step where the last one ended. */
  from: number;
  to: number;
  text: string;
  note?: string;
  other?: number;
  color?: string;
}

/** Amounts that can go up or down, as bars to the right or left of where they start. */
export const Spans: FC<{ rows: SpanRow[]; other?: string }> = ({ rows, other }) => {
  const ends = rows.flatMap((r) => [r.from, r.to, r.other ?? 0]);
  const [low, high] = [Math.min(0, ...ends), Math.max(0, ...ends)];
  const at = (n: number) => `${(100 * (n - low)) / (high - low || 1)}%`;
  const { shown, more } = useFirst(rows);
  return (
    <div>
      {other && <OtherKey>{other}</OtherKey>}
      {shown.map((row) => (
        <div key={row.key} className={rowClass}>
          <Name row={row} />
          <Told row={row}>
            <span className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-3">
              <span className="relative block h-3.5">
                <span className="bg-foreground/40 absolute -inset-y-2 w-px" style={{ left: at(0) }} />
                <span className="absolute inset-y-0 min-w-px rounded-sm" style={{ left: at(Math.min(row.from, row.to)), right: `calc(100% - ${at(Math.max(row.from, row.to))})`, background: row.color ?? BLUE }} />
                {row.other !== undefined && <OtherMark left={at(row.other)} />}
              </span>
              <span className="text-sm leading-tight tabular-nums">
                <b className="font-semibold">{row.text}</b>
                {row.note && <span className="text-muted-foreground block text-xs">{row.note}</span>}
              </span>
            </span>
          </Told>
        </div>
      ))}
      {more}
    </div>
  );
};

export interface SpreadRow extends RowBase {
  low: number;
  middle: number;
  high: number;
  text: string;
  /** How many values it is over, when it has no `dwellings`. */
  count?: number;
  /** Another amount to compare the middle with. */
  other?: number;
}

/** The middle half of each row's values as a band, with the middle one as a dot. */
export const Spreads: FC<{ rows: SpreadRow[]; format: (n: number) => string; other?: string; noun?: { one: string; many: string } }> = ({
  rows,
  format,
  other,
  noun = { one: 'dwelling', many: 'dwellings' },
}) => {
  const { top, ticks } = scaleTo(Math.max(...rows.map((r) => Math.max(r.high, r.other ?? 0)), 1));
  const at = (n: number) => `${(100 * n) / top}%`;
  const { shown, more } = useFirst(rows);
  return (
    <div>
      {shown.map((row) => (
        <div key={row.key} className={rowClass}>
          <Name row={row}>{(row.dwellings || row.count !== undefined) && <span className="text-muted-foreground ml-1.5 text-xs tabular-nums">{int(row.dwellings?.length ?? row.count)}</span>}</Name>
          <Told row={row}>
            <span className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-3">
              <span className="relative mx-1.5 block h-5">
                {ticks.map((t) => (
                  <span key={t} className="bg-border absolute -inset-y-2 w-px" style={{ left: at(t) }} />
                ))}
                <span className="absolute top-1.5 h-2 rounded-full" style={{ left: at(row.low), width: at(row.high - row.low), background: BLUE, opacity: 0.25 }} />
                <span className="ring-background absolute top-1 h-3 w-3 -translate-x-1/2 rounded-full ring-2" style={{ left: at(row.middle), background: BLUE }} />
                {row.other !== undefined && <span className="ring-background absolute inset-y-0 w-1 -translate-x-1/2 rounded-full ring-1" style={{ left: at(row.other), background: ORANGE }} />}
              </span>
              <b className="text-sm font-semibold tabular-nums">{row.text}</b>
            </span>
          </Told>
        </div>
      ))}
      <div className="text-muted-foreground grid grid-cols-1 gap-x-4 pt-1 text-xs tabular-nums sm:grid-cols-[11rem_minmax(0,1fr)]" aria-hidden>
        <span />
        <span className="grid grid-cols-[minmax(0,1fr)_5rem] gap-3">
          <span className="relative mx-1.5 block h-4">
            {ticks.map((t) => (
              <span key={t} className="absolute -translate-x-1/2" style={{ left: at(t) }}>
                {format(t)}
              </span>
            ))}
          </span>
        </span>
      </div>
      <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
        <Key mark={<span className="h-3 w-3 rounded-full" style={{ background: BLUE }} />}>The middle {noun.one}</Key>
        <Key mark={<span className="h-2 w-7 rounded-full" style={{ background: BLUE, opacity: 0.25 }} />}>The middle half of {noun.many}</Key>
        {other && <Key mark={<span className="h-4 w-1 rounded-full" style={{ background: ORANGE }} />}>{other}</Key>}
      </div>
      {more}
    </div>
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
