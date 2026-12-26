import { useMemo } from 'react';

import { EAGLE_RIVER_COUNCILS } from '@anchorage-housing/booking-model/estimates';
import { COUNCIL_DWELLINGS_SQL, dwellingEarningsSql, LARGE_OPERATOR, OWNED_DWELLINGS_SQL, OWNERS_AND_OPERATORS_SQL, type SORTS } from '../queries/owners';
import { useQuery } from '../records/sql';
import { useRoomStore } from '../store';

/** Where an owner or operator lives, nearest the dwelling first. `muni` is off the property. */
export const PLACES = ['property', 'muni', 'alaska', 'outside'] as const;
export type Place = (typeof PLACES)[number] | 'unknown';

/** What an owner's place rests on: the rules of `who_homes` in `queries/owners.ts`, in order. */
export const BASES = ['exemption_here', 'voter_here', 'exemption_elsewhere', 'voter_elsewhere', 'bill_here', 'precinct', 'bill_elsewhere'] as const;
export type Basis = (typeof BASES)[number] | 'none';
export const isDocumented = (basis: Basis) => basis.startsWith('exemption') || basis.startsWith('voter') || basis === 'precinct';

/** Whose name an owner holds a dwelling in. `small_company` is a company we traced to a few people, and `company` is any other. */
export type Sort = (typeof SORTS)[number];

/** Who operates a dwelling: its owner, or someone close to them, and any operator who is neither, by the size of the largest. */
export type OperatedBy = 'owner' | 'owner_small' | 'owner_large' | 'small' | 'large' | 'unknown';

/** One dwelling with an active listing. */
export interface Dwelling {
  id: string;
  /** Its community council. */
  council: string | null;
  /** Listed whole, and not only by the room. */
  isWhole: boolean;
  parcel: string | null;
  /** Null where the owner is not known. */
  owner: string | null;
  place: Place;
  basis: Basis;
  /** Null where the owner is not known. */
  sort: Sort | null;
  /** The name on the property record is a company's, small or not. */
  isCompany: boolean;
  isExempt: boolean;
  voterHere: boolean;
  hasVoter: boolean;
  billedHere: boolean;
  /** How many voters share the owner's name, where none also shares an address. */
  nameOnlyVoters: number;
  listings: string[];
  /** Ids in `Data.people`. */
  operators: string[];
  operatedBy: OperatedBy;
  /** Estimated earnings over the finished months on record. */
  revenue: number;
  /** Estimated share of nights booked over those months. Null with under 30 nights on record. */
  booked: number | null;
}

/** An owner, an operator, or both: a person, a few people who count as one, or a company. */
export interface Person {
  id: string;
  /** Null for one who owns no listed dwelling. */
  sort: Sort | null;
  /** The nearest to any of their dwellings. */
  place: Place;
  /** Every listed dwelling in the Muni that they own. */
  owns: Dwelling[];
  /** Every listed dwelling in the Muni that they run, their own or not. */
  runs: Dwelling[];
}

export interface Data {
  dwellings: Dwelling[];
  people: Map<string, Person>;
  /** Every dwelling in each community council, rented or not. */
  stock: Map<string | null, number>;
}

/** Every dwelling, owner and operator, once the tables are built. */
export function useOwners(): { data: Data | null; error: string | null } {
  const model = useRoomStore((s) => s.estimates.assumptions.model);
  const dwellings = useQuery(OWNED_DWELLINGS_SQL, 'owners');
  const people = useQuery(OWNERS_AND_OPERATORS_SQL, 'owners');
  const stock = useQuery(COUNCIL_DWELLINGS_SQL, 'owners');
  const earned = useQuery(dwellingEarningsSql(model), 'owners');
  const data = useMemo(() => {
    if (dwellings.previous.length === 0 || people.previous.length === 0 || stock.previous.length === 0 || earned.previous.length === 0) return null;
    const earnedBy = new Map(earned.previous.map((r) => [String(r.id), r]));
    const all = dwellings.previous.map(
      (r): Dwelling => ({
        id: String(r.dwelling_id),
        council: r.community_council === null ? null : String(r.community_council),
        isWhole: r.is_whole === true,
        parcel: r.parcel_id === null ? null : String(r.parcel_id),
        owner: r.owner_id === null ? null : String(r.owner_id),
        place: r.place as Place,
        basis: r.basis as Basis,
        sort: r.sort as Sort | null,
        isCompany: r.is_company === true,
        isExempt: r.is_exempt === true,
        voterHere: r.voter_here === true,
        hasVoter: r.has_voter === true,
        billedHere: r.billed_here === true,
        nameOnlyVoters: Number(r.name_only_voters ?? 0),
        listings: r.listing_ids as string[],
        operators: r.operator_ids as string[],
        operatedBy: r.operated_by as OperatedBy,
        revenue: Number(earnedBy.get(String(r.dwelling_id))?.revenue ?? 0),
        booked: Number(earnedBy.get(String(r.dwelling_id))?.nights ?? 0) < 30 ? null : Number(earnedBy.get(String(r.dwelling_id))?.booked ?? 0),
      }),
    );
    const owned = groupBy(all, (d) => [d.owner]);
    const run = groupBy(all, (d) => d.operators);
    return {
      dwellings: all,
      people: new Map(
        people.previous.map((r) => {
          const id = String(r.id);
          return [id, { id, sort: r.sort === 'not_owner' ? null : (r.sort as Sort), place: r.place as Place, owns: owned.get(id) ?? [], runs: run.get(id) ?? [] }];
        }),
      ),
      stock: new Map(stock.previous.map((r) => [r.community_council === null ? null : String(r.community_council), Number(r.dwellings)])),
    };
  }, [dwellings.previous, people.previous, earned.previous, stock.previous]);
  return { data, error: dwellings.error ?? people.error ?? earned.error ?? stock.error };
}

/** Households in the Municipality of Anchorage, 2020 to 2024. */
export const HOUSEHOLDS = 108_597;
export const HOUSEHOLDS_URL = 'https://www.census.gov/quickfacts/fact/table/anchoragemunicipalitycountyalaska/PST045224';

/** A group of listed dwellings: the ones in `area` that are of `kind`. */
export interface Pick {
  area: string;
  kind: string;
}

export const ALL = 'all';

const isBowl = (council: string | null) => council !== null && council !== 'Girdwood' && !EAGLE_RIVER_COUNCILS.includes(council);

/** Areas larger than a neighborhood. Every other area is a community council, by name. */
export const LARGE_AREAS: { id: string; label: string; within: string; has: (council: string | null) => boolean }[] = [
  { id: ALL, label: 'Whole Muni', within: 'in the Muni', has: () => true },
  { id: 'bowl', label: 'Anchorage Bowl', within: 'in the Anchorage Bowl', has: isBowl },
  { id: 'eagle-river', label: 'Eagle River and Chugiak', within: 'in Eagle River and Chugiak', has: (council) => council !== null && EAGLE_RIVER_COUNCILS.includes(council) },
];
const inArea = (area: string) => LARGE_AREAS.find((a) => a.id === area)?.has ?? ((council: string | null) => council === area);

/** Ten nights in a 30-day month. */
const OFTEN = 1 / 3;

/** Where a dwelling comes among all of the Muni's by earnings: 0 for the most, up to 1. */
type Rank = Map<string, number>;

const always = () => true;

/** Kinds of dwelling, each with the words that follow "dwellings" in a sentence, by what is compared. Earnings are ranked over the whole Muni, and only dwellings with nights on record are ranked. */
export const KINDS: { group: string; kinds: { id: string; label: string; phrase: string; has: (d: Dwelling, rank: Rank, held: Partial<Record<string, number>>) => boolean }[] }[] = [
  { group: '', kinds: [{ id: ALL, label: 'All listed dwellings', phrase: '', has: always }] },
  {
    group: 'How often it is booked',
    kinds: [
      { id: 'often', label: 'Booked 10 or more nights a month', phrase: 'booked 10 or more nights a month', has: (d) => d.booked !== null && d.booked >= OFTEN },
      { id: 'occasional', label: 'Booked under 10 nights a month', phrase: 'booked under 10 nights a month', has: (d) => d.booked !== null && d.booked < OFTEN },
    ],
  },
  {
    group: 'What it earns',
    kinds: [
      { id: 'top-tenth', label: 'Top 10% by earnings', phrase: 'in the top 10% by earnings', has: (d, rank) => (rank.get(d.id) ?? 1) < 0.1 },
      { id: 'top-half', label: 'Top half by earnings', phrase: 'in the top half by earnings', has: (d, rank) => (rank.get(d.id) ?? 1) < 0.5 },
      { id: 'bottom-half', label: 'Bottom half by earnings', phrase: 'in the bottom half by earnings', has: (d, rank) => rank.has(d.id) && rank.get(d.id)! >= 0.5 },
    ],
  },
  {
    group: 'What is listed',
    kinds: [
      { id: 'whole', label: 'Listed whole', phrase: 'listed whole', has: (d) => d.isWhole },
      { id: 'rooms', label: 'Only rooms listed', phrase: 'listed only by the room', has: (d) => !d.isWhole },
    ],
  },
  {
    group: 'Who has it',
    kinds: [
      { id: 'one', label: 'Owner has only this one in the Muni', phrase: 'whose owner has only that one in the Muni', has: (d, _, held) => d.owner !== null && held[d.owner] === 1 },
      { id: 'several', label: 'Owner has two or more in the Muni', phrase: 'whose owner has two or more in the Muni', has: (d, _, held) => d.owner !== null && held[d.owner]! > 1 },
      { id: 'person', label: 'Held in a person’s or trust’s name', phrase: 'held in a person’s or trust’s name', has: (d) => d.owner !== null && !d.isCompany },
      { id: 'company', label: 'Held in a company’s name', phrase: 'held in a company’s name', has: (d) => d.isCompany },
    ],
  },
];
const kindOf = (id: string) => KINDS.flatMap((g) => g.kinds).find((k) => k.id === id);

/** The fewest dwellings a group can have to be shown. Fewer say little, and could show where one person lives. */
export const FEWEST = 10;

/** The neighborhoods with enough dwellings to look at alone. */
export const neighborhoods = (data: Data): string[] => {
  const counts = countBy(data.dwellings.filter((d) => d.council !== null && d.owner !== null), (d) => d.council!);
  return Object.keys(counts).filter((c) => counts[c]! >= FEWEST).sort();
};

/** Reads a pick from the URL, as `area` or `area~kind`. */
export function parsePick(text: string | undefined): Pick | null {
  if (!text) return null;
  const [area, kind = ALL] = text.split('~') as [string, string?];
  return { area, kind: kindOf(kind) ? kind : ALL };
}
export const formatPick = ({ area, kind }: Pick) => (kind === ALL ? area : `${area}~${kind}`);

export function pickLabel({ area, kind }: Pick): string {
  const place = LARGE_AREAS.find((a) => a.id === area)?.label ?? area;
  if (area === ALL && kind !== ALL) return kindOf(kind)!.label;
  return kind === ALL ? place : `${place}: ${kindOf(kind)!.label.toLowerCase()}`;
}

/** Everyone who owns or runs a dwelling. */
const behind = (d: Dwelling): string[] => [...new Set([...(d.owner === null ? [] : [d.owner]), ...d.operators])];

/** An owner as a group sees them. */
export interface Owner extends Person {
  sort: Sort;
  /** Those they own in the group. */
  here: Dwelling[];
}
export interface Operator extends Person {
  /** Those they run in the group. */
  here: Dwelling[];
}

export interface Group {
  pick: Pick;
  label: string;
  dwellings: Dwelling[];
  /** Those with a known owner. */
  known: Dwelling[];
  /** Every dwelling in the area, rented or not. */
  stock: number;
  /** Whoever owns at least one of the group's dwellings. */
  owners: Owner[];
  /** Whoever runs at least one. Many are also owners. */
  operators: Operator[];
  /** Ids of all owners and operators, each once. */
  people: string[];
}

/** A place against the Muni alone, not a dwelling. */
const awayFrom = (place: Place): Place => (place === 'property' ? 'muni' : place);

/** Every dwelling, owner and operator of a group. An owner lives "on the property" only if it is one in the group. */
export function groupFor(data: Data, pick: Pick): Group {
  const isIn = inArea(pick.area);
  const isKind = kindOf(pick.kind)?.has ?? always;
  const ranked = data.dwellings.filter((d) => d.booked !== null).sort((a, b) => b.revenue - a.revenue || a.id.localeCompare(b.id));
  const rank: Rank = new Map(ranked.map((d, i) => [d.id, i / ranked.length]));
  const held = countBy(data.dwellings.filter((d) => d.owner !== null), (d) => d.owner!);
  const dwellings = data.dwellings.filter((d) => isIn(d.council) && isKind(d, rank, held));
  return {
    pick,
    label: pickLabel(pick),
    dwellings,
    known: dwellings.filter((d) => d.owner !== null),
    stock: [...data.stock].reduce((n, [council, count]) => n + (isIn(council) ? count : 0), 0),
    owners: [...groupBy(dwellings, (d) => [d.owner])].map(([id, here]): Owner => {
      const person = data.people.get(id)!;
      const sort = person.sort!;
      const place = nearest(here.map((d) => d.place));
      return { ...person, sort, here, place: sort === 'company' ? awayFrom(place) : place };
    }),
    operators: [...groupBy(dwellings, (d) => d.operators)].map(([id, here]): Operator => {
      const person = data.people.get(id)!;
      return { ...person, here, place: awayFrom(person.place) };
    }),
    people: peopleOf(dwellings),
  };
}

/** Everyone who owns or runs any of the dwellings, each once. */
export const peopleOf = (dwellings: Dwelling[]) => [...new Set(dwellings.flatMap(behind))];

export const countBy = <T, K extends string>(items: Iterable<T>, key: (item: T) => K): Partial<Record<K, number>> => {
  const counts: Partial<Record<K, number>> = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return counts;
};

export const sum = (items: Dwelling[], value: (d: Dwelling) => number) => items.reduce((total, d) => total + value(d), 0);

const nearest = (places: Place[]): Place => PLACES.find((p) => places.includes(p)) ?? 'unknown';

export const groupBy = <T>(items: T[], keys: (item: T) => (string | null)[]): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    for (const key of keys(item)) {
      if (key === null) continue;
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
  }
  return groups;
};

/** How many dwellings an owner owns, or an operator runs. */
export const FLEETS = ['1', '2', '3', '4', '5-10', '11+'] as const;
export type Fleet = (typeof FLEETS)[number];
export const fleetOf = (n: number): Fleet => (n > 10 ? '11+' : n > 4 ? '5-10' : (String(n) as Fleet));

/** Who runs an owner's dwellings in a group, taken together. */
export type Help = 'self' | 'shared' | 'small' | 'large';
export function helpOf({ here }: Owner): Help {
  const by = here.map((d) => d.operatedBy);
  if (by.every((b) => b === 'owner')) return 'self';
  if (by.some((b) => b.startsWith('owner'))) return 'shared';
  return by.includes('large') ? 'large' : 'small';
}

/** Whose dwellings an operator runs, over all they run in the Muni. */
export type Runs = 'own' | 'both' | 'others' | 'unknown';
export function runsOf({ id, runs }: Operator): Runs {
  const known = runs.filter((d) => d.owner !== null);
  const own = known.filter((d) => d.owner === id).length;
  return known.length === 0 ? 'unknown' : own === known.length ? 'own' : own ? 'both' : 'others';
}

/** For how many owners an operator runs dwellings, counting themselves. */
export type Clients = '1' | '2-4' | '5+' | 'unknown';
export function clientsOf({ runs }: Operator): Clients {
  const n = new Set(runs.flatMap((d) => d.owner ?? [])).size;
  return n === 0 ? 'unknown' : n === 1 ? '1' : n < 5 ? '2-4' : '5+';
}

export interface Rule {
  name: string;
  /** What it asks of owners or operators, in plain words. */
  meaning: string;
  /** The rule after an "if". */
  clause: string;
  /** What it would and would not affect. */
  example: string;
  /** Ids of the dwellings it would not allow as they are now. */
  affected: Set<string>;
}

/** Example rules, over every dwelling with a known owner. A cap leaves an owner the dwellings where they live first. */
export function rules({ dwellings, people }: Data): Rule[] {
  const known = dwellings.filter((d) => d.owner !== null);
  // An owner whose home is not known is not said to break a rule on where owners live, and may live at one of their dwellings.
  const placed = known.filter((d) => d.place !== 'unknown');
  const held = [...groupBy(known, (d) => [d.owner]).values()].map((ds) => [...ds].sort((a, b) => Number(b.place === 'property') - Number(a.place === 'property') || a.id.localeCompare(b.id)));
  const rule = (name: string, meaning: string, clause: string, example: string, affected: Dwelling[]): Rule => ({ name, meaning, clause, example, affected: new Set(affected.map((d) => d.id)) });
  return [
    rule('Owners must live on the property', 'You could only rent out a place where you live, or one next to it on the same piece of land.', 'owners had to live on the property', 'A Girdwood condo whose owner lives in Midtown is affected. A duplex whose owner lives in the other half is not.', placed.filter((d) => d.place !== 'property')),
    rule('Owners must live on the property and prove it with a tax exemption or voter record', 'You could only rent out a place where you live, and you would have to show that you live there.', 'owners had to live on the property and prove it with a tax exemption or voter record', 'Someone who lives in the house they rent out, but has not claimed the homeowner tax exemption or registered to vote there, is affected.', placed.filter((d) => d.place !== 'property' || !isDocumented(d.basis))),
    rule('Owners must live in the Muni', 'You could rent out any place you own, as long as you live somewhere between Girdwood and Eklutna.', 'owners had to live in the Muni', 'A condo whose owner lives in Seattle is affected. One whose owner lives in Eagle River is not.', known.filter((d) => d.place === 'alaska' || d.place === 'outside')),
    rule('Owners may rent their own home and one other', 'You could rent out the place where you live, and one more.', 'owners could rent out only their own home and one other', 'An owner lists the house they live in and two condos. One of the condos is affected.', held.flatMap((ds) => (ds[0]!.place === 'unknown' ? ds.slice(2) : ds.filter((d) => d.place !== 'property').slice(1)))),
    rule('One listed dwelling per owner', 'You could rent out one dwelling, whether or not you live there.', 'each owner could have only one listed dwelling', 'An owner lists three condos. Two of them are affected.', held.flatMap((ds) => ds.slice(1))),
    rule('Two listed dwellings per owner', 'You could rent out two dwellings, whether or not you live there.', 'each owner could have only two listed dwellings', 'An owner lists three condos. One of them is affected.', held.flatMap((ds) => ds.slice(2))),
    rule('No company owners', 'Only people could own a short-term rental, not companies.', 'companies could not own listed dwellings', 'A condo owned by an LLC is affected, even if the LLC belongs to one person.', known.filter((d) => d.isCompany)),
    rule(`Operators may run at most ${LARGE_OPERATOR - 1} dwellings`, `Nobody could run more than ${LARGE_OPERATOR - 1} short-term rentals, whether they own them or run them for others.`, `nobody could run more than ${LARGE_OPERATOR - 1} dwellings`, 'An operator hosts two dwellings and co-hosts four. All six are affected, whoever owns them.', known.filter((d) => d.operators.some((id) => people.get(id)!.runs.length >= LARGE_OPERATOR))),
  ];
}
