import { EAGLE_RIVER_COUNCILS } from '@anchorage-housing/booking-model/estimates';
import { sqlList, sqlLiteral } from '@anchorage-housing/utils/sql';

import { ALL, inArea, LARGE_AREAS } from '../owners/figures';
import { SERIES_COLORS } from './colors';

/** The part of the Muni a report is about, and the parts it is compared with, as a link holds them: `vs` has commas between. */
export interface AreaSearch {
  area?: string;
  vs?: string;
}
export const validateAreaSearch = (search: Record<string, unknown>): AreaSearch => {
  const text = (key: keyof AreaSearch) => (typeof search[key] === 'string' && search[key] ? { [key]: search[key] } : {});
  return { ...text('area'), ...text('vs') };
};

export interface Area {
  /** `ALL`, `REST`, the id of a larger area, or the name of a community council. */
  id: string;
  /** As a list of choices names it: `Whole Muni`. */
  label: string;
  /** As a sentence names it: `the whole Muni`. */
  name: string;
  has: (council: string | null) => boolean;
  /** SQL that is true for its rows of a table with a `council`, and never null. */
  where: string;
}

export const REST = 'rest';
export const NONE = 'none';

const NAMES: Record<string, string> = { [ALL]: 'the whole Muni', bowl: 'the Anchorage Bowl' };

export function areaOf(id: string): Area {
  const label = LARGE_AREAS.find((a) => a.id === id)?.label ?? id;
  const er = sqlList(EAGLE_RIVER_COUNCILS);
  const where =
    id === ALL ? 'true' : id === 'bowl' ? `(council IS NOT NULL AND council <> 'Girdwood' AND council NOT IN ${er})` : id === 'eagle-river' ? `coalesce(council IN ${er}, false)` : `council IS NOT DISTINCT FROM ${sqlLiteral(id)}`;
  return { id, label, name: NAMES[id] ?? label, has: inArea(id), where };
}

const restOf = (here: Area): Area => ({ id: REST, label: 'Rest of the Muni', name: 'the rest of the Muni', has: (c) => !here.has(c), where: `NOT ${here.where}` });

export interface Areas {
  here: Area;
  /** Those it is compared with, in the order charts show them. None when nothing is compared. */
  others: Area[];
}

/** As many as a chart has colors for, beside `here`. */
export const MOST_OTHERS = SERIES_COLORS.length - 1;

/** What an area is compared with when a link doesn't say. */
const usual = (area: string) => (area === ALL ? [] : [REST]);

/** The areas a link asks for. What it names that is not one of `councils` or a larger area is ignored, since a link may be old or typed by hand. */
export function areasOf({ area = ALL, vs }: AreaSearch, councils: string[]): Areas {
  const known = (id: string) => LARGE_AREAS.some((a) => a.id === id) || councils.includes(id);
  const here = areaOf(known(area) ? area : ALL);
  const asked = [...new Set(vs?.split(','))].filter((id) => id !== here.id && (known(id) || (id === REST && here.id !== ALL)));
  const ids = vs === NONE ? [] : asked.length > 0 ? asked.slice(0, MOST_OTHERS) : usual(here.id);
  return { here, others: ids.map((id) => (id === REST ? restOf(here) : areaOf(id))) };
}

/** The link to an area and those it is compared with, without what goes without saying. */
export function searchOf(area: string, vs: string[]): AreaSearch {
  const others = vs.filter((id) => id !== area && !(id === REST && area === ALL)).join(',');
  return {
    ...(area === ALL ? {} : { area }),
    ...(others === usual(area).join(',') ? {} : { vs: others || NONE }),
  };
}

/** The areas' names as a chart's groups, for a chart with a mark for each. */
export const namesOf = ({ here, others }: Areas): string[] => [here, ...others].map((a) => a.label);
