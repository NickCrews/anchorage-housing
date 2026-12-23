import type { FC } from 'react';
import { InfoTip } from '../components/InfoTip';
import { int } from '../format';
import { isCategory, valueCountsSql, valueName } from '../workspace/filters';
import { Tag } from './Badge';
import { useRoomStore } from '../store';
import { useQuery, type Needs } from './sql';
import type { Column } from './types';

/** Rows whose values a tooltip lists. */
interface From {
  table: string;
  needs?: Needs;
  /** What the rows are, plural: 'listings'. */
  noun: string;
}

/** More values than this are laid out in several columns. */
const ONE_COLUMN = 10;

/** An "i" that explains a field. For a category it also lists every value, as the tag the table shows, with how many records have it. */
export const ColumnTip: FC<{ column: Column; from: From; /** The listing a field's estimate is of, on a profile. */ listing?: string | null }> = ({ column, from, listing = null }) => {
  const explain = useRoomStore((s) => s.estimates.explain);
  if (!isCategory(column)) {
    return <InfoTip label={column.label} text={column.help} action={column.estimated && { label: 'How this is estimated, and what to assume', onClick: () => explain(listing) }} />;
  }
  return (
    <InfoTip label={column.label} text={column.help} wide={column.values === undefined ? column.kind !== 'bool' : column.values.length > ONE_COLUMN}>
      <Values column={column} from={from} />
    </InfoTip>
  );
};

const Values: FC<{ column: Column; from: From }> = ({ column, from }) => {
  const { rows, loading, error } = useQuery(valueCountsSql(column, from.table), from.needs);
  const counts = new Map(rows.map((r) => [r.value as string | null, Number(r.n)]));
  const known = column.kind === 'bool' ? ['true', 'false'] : [...(column.values ?? []), ...(column.neutral ?? [])];
  // Values outside the column's list follow it, most common first.
  const found = [...counts.keys()].filter((v): v is string => v !== null && !known.includes(v));
  const values = [...known, ...found];
  const empty = counts.get(null);
  const longest = Math.max(...values.map((v) => valueName(column, v).length), 0);
  const count = (n: number | undefined) => <span className="text-muted-foreground shrink-0 tabular-nums">{loading || error ? '' : int(n ?? 0)}</span>;
  return (
    <section className="mt-2.5 border-t pt-2">
      <h4 className="flex justify-between gap-3 font-semibold">
        <span>Possible values</span>
        <span className="text-muted-foreground font-normal">All {from.noun}</span>
      </h4>
      {values.length === 0 && loading && <p className="text-muted-foreground">Loading…</p>}
      <ul className="mt-1 gap-x-5" style={values.length > ONE_COLUMN ? { columnWidth: `${longest + 9}ch` } : undefined}>
        {values.map((v) => (
          <li key={v} className="flex break-inside-avoid items-center justify-between gap-3 py-0.5">
            <span className="flex min-w-0">
              <Tag column={column} value={v} />
            </span>
            {count(counts.get(v))}
          </li>
        ))}
        {empty !== undefined && (
          <li className="flex break-inside-avoid items-center justify-between gap-3 py-0.5">
            <span className="text-muted-foreground px-2 leading-5">Empty</span>
            {count(empty)}
          </li>
        )}
      </ul>
    </section>
  );
};
