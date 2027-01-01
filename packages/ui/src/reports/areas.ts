import { EAGLE_RIVER_COUNCILS } from '@anchorage-housing/booking-model/estimates';
import { sqlList, sqlLiteral } from '@anchorage-housing/utils/sql';

import { ALL, inArea, LARGE_AREAS } from '../owners/figures';

/** The part of the Muni a report is about, and the part it is compared with, as a link holds them. */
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
  /** Null when nothing is compared. */
  there: Area | null;
}

/** The areas a link asks for. What it names that is not one of `councils` or a larger area is ignored, since a link may be old or typed by hand. */
export function areasOf({ area = ALL, vs }: AreaSearch, councils: string[]): Areas {
  const known = (id: string) => LARGE_AREAS.some((a) => a.id === id) || councils.includes(id);
  const here = areaOf(known(area) ? area : ALL);
  const there = vs === NONE ? null : vs && vs !== here.id && known(vs) ? areaOf(vs) : here.id === ALL ? null : restOf(here);
  return { here, there };
}

/** The link to an area and what it is compared with, without what goes without saying. */
export const searchOf = (area: string, vs: string | null): AreaSearch => ({
  ...(area === ALL ? {} : { area }),
  ...(vs === area || vs === REST || (vs === null && area === ALL) ? {} : { vs: vs ?? NONE }),
});
