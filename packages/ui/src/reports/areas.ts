import { EAGLE_RIVER_COUNCILS } from '@anchorage-housing/booking-model/estimates';
import { sqlList, sqlLiteral } from '@anchorage-housing/utils/sql';

import { ALL, formatPick, inArea, LARGE_AREAS, parsePick, pick, REST, type Pick } from '../owners/figures';
import { SERIES_COLORS } from './colors';

/**
 * The groups a report compares, as a link holds them: `Girdwood,rest` or `all~often,all~occasional`, with the one it is mainly about first.
 * Every report with an `AreaPicker` reads the same ones, so a link between reports can carry them. One that has no kinds to choose from ignores them.
 */
export interface GroupsSearch {
  groups?: string;
}
export const validateGroupsSearch = (search: Record<string, unknown>): GroupsSearch => (typeof search.groups === 'string' && search.groups ? { groups: search.groups } : {});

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

/** As many as a chart has colors for. */
export const MOST_GROUPS = SERIES_COLORS.length;

/** Groups that can be compared: the rest of the Muni only beside a part of it, and no more than a chart can show. */
export function comparable(picks: Pick[]): Pick[] {
  const first = picks.find((p) => p.area !== REST);
  if (!first) return [];
  return [first, ...picks.filter((p) => p !== first && !(p.area === REST && first.area === ALL))].slice(0, MOST_GROUPS);
}

/** The groups a link asks for, or `start` when it asks for none. An area that is not one of `councils` or a larger area is ignored, since a link may be old or typed by hand. Without `councils`, any is taken. */
export function picksOf({ groups = '' }: GroupsSearch, councils?: string[], start: Pick[] = [pick(ALL)]): Pick[] {
  const known = (id: string) => id === REST || LARGE_AREAS.some((a) => a.id === id) || !councils || councils.includes(id);
  const picks = comparable(groups.split(',').flatMap((text) => parsePick(text) ?? []).filter((p) => known(p.area)));
  return picks.length > 0 ? picks : start;
}

/** The areas of some groups, each once, whatever their kinds. */
export function areasOf(picks: Pick[]): Areas {
  const [first, ...others] = comparable([...new Set(picks.map((p) => p.area))].map((area) => pick(area)));
  const here = areaOf(first?.area ?? ALL);
  return { here, others: others.map(({ area }) => (area === REST ? restOf(here) : areaOf(area))) };
}

/** The link to some groups. */
export const searchOf = (picks: Pick[]): GroupsSearch => ({ groups: picks.map(formatPick).join(',') });

/** An area beside the rest of the Muni, which is what it is compared with until the reader chooses. */
export const besideRest = (area: string): Pick[] => comparable([pick(area), pick(REST)]);

/** The areas' names as a chart's groups, for a chart with a mark for each. */
export const namesOf = ({ here, others }: Areas): string[] => [here, ...others].map((a) => a.label);
