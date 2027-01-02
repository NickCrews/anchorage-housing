import { useMemo, type FC } from 'react';

import { boundsOf } from '@anchorage-housing/registration-problems/places';
import { sqlLiteral } from '@anchorage-housing/utils/sql';

import { money } from '../../format';
import { ALL } from '../../owners/figures';
import { RENT_ADS } from '../../prices/offerSources';
import type { AdPost } from '../../queries/offers';
import type { Column } from '../../records/types';
import { LayerMap } from '../../workspace/LayerMap';
import type { MapLayer } from '../../workspace/layerStyle';
import { css, type Rgb } from '../../workspace/palette';
import { fixedView } from '../../workspace/view';
import type { Area, Areas } from '../areas';
import { quantile } from '../dwellings';
import { bandOf, NEAR, type Ad, type Kind } from './figures';
import { adCount, difference } from './words';

const COLOR: Record<ReturnType<typeof bandOf>, Rgb> = { less: [217, 89, 28], near: [139, 149, 163], more: [28, 98, 179] };
const BANDS = [
  { band: 'near', label: `Within ${100 * NEAR}%` },
  { band: 'less', label: `At least ${100 * NEAR}% less` },
  { band: 'more', label: `At least ${100 * NEAR}% more` },
] as const;

const AGAINST: Column = { key: 'against', label: 'Against its size', kind: 'text', help: 'The rent against the middle rent asked in the Muni for the same number of bedrooms.' };

/** The ads with an address, colored by their rent against others of their size. A click opens the post. */
export const RentMap: FC<{ homes: Ad[]; posts: AdPost[]; area: Area }> = ({ homes, posts, area }) => {
  const placed = useMemo(() => {
    const postOf = new Map(posts.map((p) => [p.id, p]));
    return homes.flatMap((ad) => {
      const post = postOf.get(ad.id);
      return ad.relative !== null && post && post.lng !== null && post.lat !== null ? [{ id: ad.id, place: ad.place, relative: ad.relative, url: post.url, lng: post.lng, lat: post.lat }] : [];
    });
  }, [homes, posts]);
  const layers = useMemo(
    () =>
      BANDS.flatMap(({ band, label }): MapLayer[] => {
        const some = placed.filter((p) => bandOf(p.relative) === band);
        if (some.length === 0) return [];
        const values = some.map((p) => `(${sqlLiteral(p.id)}, ${sqlLiteral(difference(p.relative))})`).join(', ');
        const source = {
          ...RENT_ADS,
          table: `(SELECT offers.*, a.against FROM ${RENT_ADS.table} JOIN (VALUES ${values}) a(id, against) ON a.id = offers.id) AS ads`,
          noun: label,
          columns: [...RENT_ADS.columns, AGAINST],
          mapped: true,
          card: { tags: ['building_kind'], stats: ['rent', 'bedrooms', 'against', 'posted_on'] },
        };
        return [{ view: fixedView(source, 'true'), style: { shape: 'points', colorBy: null, color: COLOR[band], size: 5, opacity: 0.85 } }];
      }),
    [placed],
  );
  const fit = useMemo(() => {
    const here = placed.filter((p) => area.has(p.place));
    const shown = here.length === 0 ? placed : here;
    return shown.length > 0 ? boundsOf(shown, 500) : null;
  }, [placed, area]);
  const nowhere = !placed.some((p) => area.has(p.place));
  return (
    <figure className="flex min-w-0 flex-col">
      <figcaption className="mb-2 text-sm font-semibold">Rent asked, against the Muni's middle for the same number of bedrooms</figcaption>
      <div className="relative h-96 overflow-hidden rounded-lg border lg:h-auto lg:min-h-96 lg:flex-1">
        <LayerMap
          layers={layers}
          fit={fit}
          legend={false}
          onPick={(id) => {
            const url = placed.find((p) => p.id === id)?.url;
            if (url) window.open(url, '_blank', 'noopener');
          }}
        />
      </div>
      <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {(['less', 'near', 'more'] as const).map((band) => (
          <span key={band} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: css(COLOR[band]) }} />
            {BANDS.find((b) => b.band === band)!.label}
          </span>
        ))}
        <span>{nowhere ? `No ad in ${area.name} gives an address to map.` : `${adCount(placed.length)} with an address. Click one to open its post.`}</span>
      </div>
    </figure>
  );
};

/** Each neighborhood on one line, its bar running from the usual rent toward more or less. Picking one makes the report about it. */
export const PlaceList: FC<{ places: Kind[]; areas: Areas; onArea: (area: string) => void }> = ({ places, areas: { here, others }, onArea }) => {
  const most = Math.max(...places.map((p) => Math.abs(p.relative - 1)), 0.01);
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground mb-1 text-xs">Pick one to make the report about it.</p>
      <ul className="text-xs">
        {places.map(({ key, ads, relative }) => {
          const width = (50 * Math.abs(relative - 1)) / most;
          const picked = [here, ...others].some((a) => a.id === key);
          return (
            <li key={key}>
              <button
                type="button"
                aria-pressed={picked}
                title={`The middle one of ${adCount(ads.length)} asks ${relative.toFixed(2)} times the middle rent for its number of bedrooms. In dollars, the middle rent is ${money(quantile(ads.map((a) => a.rent), 0.5))} a month over all sizes.`}
                onClick={() => onArea(key === here.id ? ALL : key)}
                className={`grid w-full grid-cols-[8.5rem_minmax(0,1fr)_4rem_1.75rem] items-center gap-2 rounded px-1 py-0.5 text-left ${picked ? 'bg-muted font-medium' : 'hover:bg-foreground/5'}`}
              >
                <span className="truncate">{key}</span>
                <span className="relative block h-2.5">
                  <span className="bg-foreground/50 absolute -inset-y-1 left-1/2 w-px" />
                  <span className="absolute inset-y-0" style={{ width: `${width}%`, [relative >= 1 ? 'left' : 'right']: '50%', background: css(relative >= 1 ? COLOR.more : COLOR.less) }} />
                </span>
                <span className="text-right tabular-nums">{difference(relative)}</span>
                <span className="text-muted-foreground text-right font-normal tabular-nums">{ads.length}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-muted-foreground mt-1 text-xs">The last number is how many ads it has.</p>
    </div>
  );
};
