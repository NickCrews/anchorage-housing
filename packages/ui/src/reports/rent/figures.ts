import { prepare, type Example } from '@anchorage-housing/price-model/prepare';
import type { FmrRow, OfferRow } from '@anchorage-housing/price-model/rows';
import { DEFAULT_SETTINGS } from '@anchorage-housing/price-model/settings';

import { FEWEST, groupBy } from '../../owners/figures';
import { quantile, SIZES } from '../dwellings';

/** One advertisement of a dwelling or a room to rent, with reposts counted once. */
export interface Ad {
  /** Its row's id in `offersSql`. */
  id: string;
  rent: number;
  /** One of `SIZES`, or `ROOM`. Null when the post gives no bedrooms. */
  size: string | null;
  bedrooms: number | null;
  /** The community council at its address, or else the part of town the post names. */
  place: string | null;
  building: string | null;
  furnished: boolean | null;
  utilities: boolean | null;
  /** The rent over the middle rent for the size. Null for a room, and for a size with too few ads. */
  relative: number | null;
}

export const ROOM = 'A room in a home';

/** Names a post gives that say only that it is in the Muni. */
const WHOLE_CITY = 'anchorage';

const BUILDINGS: Record<string, string> = {
  house: 'House',
  apartment: 'Apartment',
  condo: 'Condo',
  townhouse: 'Townhouse',
  multiplex: 'Duplex to fourplex',
  manufactured_home: 'Mobile home',
  cabin: 'Cabin',
};

export const sizeOfAd = (bedrooms: number | null) => (bedrooms === null ? null : SIZES[Math.min(5, Math.floor(bedrooms))]!);

const middle = (ads: Ad[]) => quantile(ads.map((a) => a.rent), 0.5);

/**
 * Drops ads that repeat another in other words: the same facts, rent and address in the
 * same named place. Those that name no place are kept, since two homes can share the rest.
 */
function withoutRepeats(examples: Example[], placeOf: (e: Example) => string | null, addressOf: (e: Example) => string | null): Example[] {
  const latest = new Map<string, Example>();
  for (const e of examples) {
    const place = placeOf(e);
    const key = place === null ? e.id : JSON.stringify([place, addressOf(e), e.price, e.bedrooms, e.bathrooms, e.sqft, e.buildingKind]);
    const seen = latest.get(key);
    if (!seen || e.postedOn > seen.postedOn) latest.set(key, e);
  }
  return [...latest.values()];
}

/** The advertisements in the Muni with a rent to believe, by the price model's choices of which those are. */
export function adsOf(rows: OfferRow[]): { homes: Ad[]; rooms: Ad[] } {
  const named = new Map(rows.map((r) => [`${r.post_occurrence_id}-${r.offer_index}`, r]));
  const placeOf = (e: Example) => {
    const row = named.get(e.id)!;
    return row.community_council ?? (row.place_hint?.toLowerCase() === WHOLE_CITY ? null : row.place_hint);
  };
  const ofKind = (kind: 'for_rent' | 'room_for_rent') => withoutRepeats(prepare(rows, kind, DEFAULT_SETTINGS).examples, placeOf, (e) => named.get(e.id)!.geocoded_address);
  const ad = (e: Example, isRoom: boolean): Ad => {
    return {
      id: e.id,
      rent: e.price,
      size: isRoom ? ROOM : sizeOfAd(e.bedrooms),
      bedrooms: e.bedrooms,
      place: placeOf(e),
      building: (e.buildingKind && BUILDINGS[e.buildingKind]) ?? null,
      furnished: e.furnished,
      utilities: e.utilitiesIncluded,
      relative: null,
    };
  };
  const homes = ofKind('for_rent').map((e) => ad(e, false));
  const usual = new Map([...groupBy(homes, (a) => [a.size])].filter(([, ads]) => ads.length >= FEWEST).map(([size, ads]) => [size, middle(ads)]));
  return {
    homes: homes.map((a) => ({ ...a, relative: a.size !== null && usual.has(a.size) ? a.rent / usual.get(a.size)! : null })),
    rooms: ofKind('room_for_rent').map((e) => ad(e, true)),
  };
}

export interface Kind {
  key: string;
  ads: Ad[];
  /** The middle of `relative`: 1.1 is 10% above the usual rent for the same bedrooms. */
  relative: number;
}

/** Ads of each kind against others with as many bedrooms, the dearest first. Kinds with too few are left out. */
export function relativeBy(homes: Ad[], kind: (a: Ad) => string | null): Kind[] {
  return [...groupBy(homes.filter((a) => a.relative !== null), (a) => [kind(a)])]
    .flatMap(([key, ads]) => (ads.length < FEWEST ? [] : [{ key, ads, relative: quantile(ads.map((a) => a.relative!), 0.5) }]))
    .sort((a, b) => b.relative - a.relative || a.key.localeCompare(b.key));
}

/** Ads by size, smallest first. Sizes with too few are left out. */
export function bySize(ads: Ad[]): { key: string; ads: Ad[] }[] {
  const groups = groupBy(ads, (a) => [a.size]);
  return [ROOM, ...SIZES].flatMap((key) => {
    const some = groups.get(key) ?? [];
    return some.length >= FEWEST ? [{ key, ads: some }] : [];
  });
}

/** Ads that give no bedrooms, and those whose building is not given or is another kind. */
export const NO_SIZE = 'Not stated';
export const OTHER_BUILDING = 'Other or not stated';

export interface Grid {
  columns: string[];
  /** The ads of each size, then those of them in each column's kind of building. */
  rows: { size: string; ads: Ad[]; cells: Ad[][] }[];
}

/** Every ad by size and kind of building. Those that no ad has are left out. */
export function gridOf(ads: Ad[]): Grid {
  const buildingOf = (a: Ad) => a.building ?? OTHER_BUILDING;
  const columns = [...Object.values(BUILDINGS), OTHER_BUILDING].filter((name) => ads.some((a) => buildingOf(a) === name));
  const sizes = groupBy(ads, (a) => [a.size ?? NO_SIZE]);
  return {
    columns,
    rows: [ROOM, ...SIZES, NO_SIZE].flatMap((size) => {
      const some = sizes.get(size);
      return some ? [{ size, ads: some, cells: columns.map((name) => some.filter((a) => buildingOf(a) === name)) }] : [];
    }),
  };
}

/** How a rent compares with the middle one for its size: at least this much more or less is `more` or `less`. */
export const NEAR = 0.1;
export const bandOf = (relative: number) => (relative >= 1 + NEAR ? 'more' : relative <= 1 - NEAR ? 'less' : 'near');

/** HUD's Fair Market Rents for one number of bedrooms, oldest first. */
export const fairRents = (fmr: FmrRow[], bedrooms: number) => fmr.filter((r) => r.bedrooms === bedrooms).toSorted((a, b) => a.fiscal_year - b.fiscal_year);

/** The share of income a home can take and still count as affordable, by HUD's standard. */
export const AFFORDABLE = 0.3;
export const incomeFor = (rent: number) => (12 * rent) / AFFORDABLE;
