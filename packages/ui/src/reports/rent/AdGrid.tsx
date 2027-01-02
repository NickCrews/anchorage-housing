import { useContext, useMemo, type FC } from 'react';

import { money } from '../../format';
import { BLUE } from '../colors';
import { quantile } from '../dwellings';
import { OpenList } from '../lists';
import { scaleTo } from '../scale';
import { gridOf, ROOM, type Ad } from './figures';
import { adCount } from './words';

/** A size under the heading “Bedrooms”. */
const shortSize = (size: string) => (size === ROOM ? 'Room only' : size.replace(/ bedrooms?$/, ''));

/** Every ad as a dot, by bedrooms and kind of building, on one scale of rent. A cell opens its ads. */
export const AdGrid: FC<{ ads: Ad[]; place: string }> = ({ ads, place }) => {
  const { columns, rows } = useMemo(() => gridOf(ads), [ads]);
  // A few very high rents would squeeze the rest together, so they sit at the end.
  const { top } = scaleTo(Math.max(1, quantile(ads.map((a) => a.rent), 0.98)));
  return (
    <figure>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left align-bottom">
              <th className="bg-background sticky left-0 z-10 py-1.5 pr-3 font-medium">Bedrooms</th>
              <th className="px-2 py-1.5 font-medium">All kinds</th>
              {columns.map((name) => (
                <th key={name} className="px-2 py-1.5 font-medium">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ size, ads: all, cells }) => (
              <tr key={size} className="border-b">
                <th className="bg-background sticky left-0 z-10 py-1 pr-3 text-left font-normal whitespace-nowrap">{shortSize(size)}</th>
                {[all, ...cells].map((some, i) => (
                  <td key={i === 0 ? 'all' : columns[i - 1]} className={`p-0 ${i === 0 ? 'bg-muted/40' : ''}`}>
                    <Cell ads={some} top={top} title={`${size}, ${i === 0 ? 'all kinds' : columns[i - 1]!.toLowerCase()}, in ${place}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <figcaption className="text-muted-foreground mt-2 text-xs">
        The small number is how many ads there are. The dots run from $0 to {money(top)} a month, with any higher rents at the end.
      </figcaption>
    </figure>
  );
};

const Cell: FC<{ ads: Ad[]; top: number; title: string }> = ({ ads, top, title }) => {
  const open = useContext(OpenList);
  if (ads.length === 0) return null;
  const rents = ads.map((a) => a.rent);
  const middle = quantile(rents, 0.5);
  const text = ads.length === 1 ? `It asks ${money(middle)} a month.` : `They ask ${money(Math.min(...rents))} to ${money(Math.max(...rents))} a month, with ${money(middle)} in the middle.`;
  return (
    <button
      type="button"
      title={`${adCount(ads.length)}. ${text}`}
      aria-label={`${title}: ${adCount(ads.length)}. ${text}`}
      onClick={() => open({ of: 'ad', ids: ads.map((a) => a.id), title: `${title}: ${adCount(ads.length)}`, text })}
      className="hover:bg-foreground/5 block w-full min-w-24 px-2 py-1 text-left"
    >
      <span className="flex items-baseline justify-between gap-2 tabular-nums">
        <b className="font-semibold">{money(middle)}</b>
        <span className="text-muted-foreground text-xs">{ads.length}</span>
      </span>
      <span className="bg-border/60 relative mx-1 my-1 block h-1.5 rounded-full">
        {ads.map((a) => (
          <span
            key={a.id}
            className="absolute top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full"
            style={{ left: `${Math.min(100, (100 * a.rent) / top)}%`, background: BLUE, opacity: ads.length > 50 ? 0.2 : ads.length > 10 ? 0.4 : 0.7 }}
          />
        ))}
      </span>
    </button>
  );
};
