import type { FC, ReactNode } from 'react';

import { int, pct1 } from '../format';
import type { Dwelling } from '../owners/figures';
import type { Area } from './areas';
import { Columns } from './charts';
import { SERIES_COLORS } from './colors';
import type { Group } from './compare';
import { binned } from './dwellings';
import { dwellingCount } from './lists';
import { scaleTo } from './scale';

/** A chart for each area, for what can't be drawn side by side in one. With a single area, only its chart. */
export const EachArea: FC<{ areas: Area[]; isWide?: boolean; children: (area: Area, index: number) => ReactNode }> = ({ areas, isWide = false, children }) =>
  areas.length === 1 ? (
    children(areas[0]!, 0)
  ) : (
    <div className={`grid gap-x-8 gap-y-5 ${isWide ? '' : 'md:grid-cols-2'}`}>
      {areas.map((area, i) => (
        <div key={area.id} className="min-w-0">
          <h4 className="mb-1 flex items-center gap-1.5 text-xs font-medium">
            <span className="size-2.5 rounded-sm" style={{ background: SERIES_COLORS[i] }} aria-hidden />
            {area.label}
          </h4>
          {children(area, i) || <p className="text-muted-foreground text-sm">Too few to show.</p>}
        </div>
      ))}
    </div>
  );

/** Dwellings in bins. One area shows how many are in each, and several the share of each area's, on one scale. */
export function Bins<D extends Dwelling>({
  name,
  groups,
  value,
  bins,
  label,
  title,
  says,
}: {
  name: string;
  groups: Group<D>[];
  value: (d: D) => number;
  bins: { from: number; step: number; bins: number };
  label: (at: number, index: number) => string | undefined;
  title: (at: number, index: number) => string;
  /** Ends a sentence that starts with a number of dwellings, such as `had guests that often`. */
  says: string;
}) {
  const isOne = groups.length === 1;
  const sorted = groups.map(({ items }) => binned(items, value, bins));
  const most = scaleTo(Math.max(1e-9, ...groups.flatMap(({ items }, g) => (items.length ? sorted[g]!.map((b) => b.items.length / items.length) : [])))).top;
  return (
    <EachArea areas={groups.map((g) => g.area)}>
      {(area, g) => {
        const all = groups[g]!.items.length;
        return all === 0 ? null : (
          <Columns
            name={isOne ? name : `${name}, ${area.label}`}
            format={isOne ? int : pct1}
            max={isOne ? undefined : most}
            height={isOne ? undefined : 120}
            columns={sorted[g]!.map(({ at, items }, i) => ({
              key: at,
              value: isOne ? items.length : items.length / all,
              label: label(at, i),
              title: title(at, i),
              lines: `${dwellingCount(items.length)} ${says}, ${pct1(items.length / all)} of ${int(all)}.`,
              dwellings: items,
              color: isOne ? undefined : SERIES_COLORS[g],
            }))}
          />
        );
      }}
    </EachArea>
  );
}
