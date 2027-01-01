/** What a tax incentive does to each owner's choice, to the housing supply, and to everyone's tax bills. */
import { ROOM_TAX_RATE } from '@anchorage-housing/booking-model/estimates';
import { median as middle } from '@anchorage-housing/price-model/prepare';

import type { IncentiveDwelling } from '../../queries/incentive';
import { AREAWIDE_MILLS, MUNI_TAXABLE, PLACES, placeOf, SCHOOL_MILLS, type Place } from './levies';
import type { Assumptions, Policy, Settings } from './settings';

/** Kinds of owner, by what a dwelling is to them. Each dwelling is in one. */
export const PROFILES = ['home', 'spare', 'getaway', 'single', 'fleet', 'unknown'] as const;
export type Profile = (typeof PROFILES)[number];

export const PROFILE: Record<Profile, { name: string; about: string }> = {
  home: { name: 'The owner’s own home', about: 'The owner lives there, it is the only dwelling on the property, and they hold nights back. They rent it out when they are away, so it can’t become a long-term rental.' },
  spare: { name: 'A spare dwelling where the owner lives', about: 'The owner lives on the property, which has another dwelling, or guests can book nearly every night, so it is likely a separate apartment.' },
  getaway: { name: 'A place kept partly for the owner’s use', about: 'The owner lives elsewhere, lists one or two dwellings, and guests can’t have at least 10% of the nights. This is the pattern of a second home that helps pay for itself.' },
  single: { name: 'One or two rentals', about: 'The owner lives elsewhere, lists one or two dwellings, and offers nearly every night.' },
  fleet: { name: 'Three or more rentals', about: 'The owner has three or more dwellings listed whole, wherever they live.' },
  unknown: { name: 'Owner not known', about: 'We could not match the listing to a property or its owner.' },
};

/** Percent of nights held back at which a dwelling looks partly kept for its owner. */
const HELD_BACK = 10;
const FLEET = 3;

export function profileOf(d: Pick<IncentiveDwelling, 'owner_id' | 'place' | 'fleet' | 'living_units' | 'closed'>): Profile {
  if (d.owner_id === null) return 'unknown';
  const heldBack = (d.closed ?? 0) >= HELD_BACK;
  if (d.place === 'property') return d.living_units <= 1 && heldBack ? 'home' : 'spare';
  if (d.fleet >= FLEET) return 'fleet';
  return heldBack ? 'getaway' : 'single';
}

export interface Dwelling extends IncentiveDwelling {
  profile: Profile;
  taxPlace: Place;
  /** A long-term rental's yearly rent, unfurnished, by the price model. */
  yearlyRent: number;
  /** The converted dwelling's part of the building's value. */
  ownBuilding: number;
  /** Listed dwellings on the same parcel, this one included. */
  listedOnParcel: number;
}

export function describeDwellings(rows: readonly IncentiveDwelling[], monthlyRent: (d: IncentiveDwelling) => number): Dwelling[] {
  const listed = new Map<string, number>();
  for (const { parcel_id } of rows) if (parcel_id !== null) listed.set(parcel_id, (listed.get(parcel_id) ?? 0) + 1);
  return rows.map((d) => {
    const profile = profileOf(d);
    const listedOnParcel = (d.parcel_id !== null && listed.get(d.parcel_id)) || 1;
    // A spare dwelling shares its building with the owner's, even where the Muni counts only one.
    const dwellings = Math.max(d.living_units, listedOnParcel, profile === 'spare' ? 2 : 1);
    return { ...d, profile, taxPlace: placeOf(d.council), yearlyRent: 12 * monthlyRent(d), ownBuilding: (d.building ?? 0) / dwellings, listedOnParcel };
  });
}

/** What the owner's own use of the dwelling is worth to them. */
const ownUseOf = (profile: Profile, s: Assumptions) => (profile === 'getaway' ? s.ownUse : 0);

export interface Calculus {
  /** A year of Airbnb earnings, after costs. */
  short: number;
  /** A year of rent, after costs. */
  long: number;
  ownUse: number;
  /** What changing to a long-term rental would cost the owner each year, before any benefit. Negative when it would pay. */
  gap: number;
}

/** The owner's yearly choice; null without an estimate of what the dwelling earns. */
export function calculus(d: Dwelling, s: Assumptions): Calculus | null {
  if (d.earnings === null) return null;
  const short = d.earnings * (s.earnings / 100) * (1 - s.strCosts / 100);
  const long = d.yearlyRent * (s.rent / 100) * (1 - s.ltrCosts / 100);
  const ownUse = ownUseOf(d.profile, s);
  return { short, long, ownUse, gap: short + ownUse - long };
}

type Levies = Record<'school' | 'areawide' | 'local', number>;

const waived = (place: Place, levies: Policy['levies']): Levies => ({
  school: levies === 'all' ? SCHOOL_MILLS : 0,
  areawide: levies === 'local' ? 0 : AREAWIDE_MILLS,
  local: PLACES[place].localMills,
});
const total = (l: Levies) => l.school + l.areawide + l.local;

/** Dollars a year the owner gets. */
export function benefitOf(d: Dwelling, p: Policy): number {
  if (p.formula === 'cash') return p.amount;
  const mills = total(waived(d.taxPlace, p.levies));
  const covered = p.covers === 'structure' ? (d.building ?? 0) / d.listedOnParcel : d.ownBuilding;
  const covers = Math.min(covered, d.taxable ?? 0);
  if (p.formula === 'credit') return Math.min(p.amount, (covers * mills) / 1000);
  return (covers * (p.percent / 100) * mills) / 1000;
}

export function qualifies(d: Dwelling, p: Policy): boolean {
  if (p.scope === 'girdwood' && d.taxPlace !== 'girdwood') return false;
  if (d.profile === 'home') return false;
  if (p.who === 'small') return d.profile !== 'unknown' && d.fleet < FLEET;
  if (p.who === 'local') return d.place === 'property' || d.place === 'muni';
  return true;
}

/**
 * How owners respond. An owner's own reasons to stay short-term, which we can't see, are spread
 * around the money by about `SPREAD` dollars a year. Every owner here chose to stay
 * short-term, so their reasons add up to more than nothing; a benefit moves those it outweighs.
 * Only a part of them, `REACH`, would hear of the program, trust it, and act in its first few years.
 *
 * The middle is set so that $8,000 a year moves about one in twenty of those who qualify, close to
 * what Truckee's grants of about that size did. The low and high are half and two and a half times that.
 */
export const SPREAD = 20_000;
export const REACH = { low: 0.16, middle: 0.32, high: 0.8 };
export type Reach = keyof typeof REACH;

export function movedBy(gap: number, benefit: number): number {
  const staying = (x: number) => 1 / (1 + Math.exp((x - gap) / SPREAD));
  return 1 - staying(Math.max(0, benefit)) / staying(0);
}

/** Part of room-tax guests who book elsewhere in the Muni when a listing goes away. */
const GUESTS_KEPT = 0.5;
/** Part of dwellings still long-term after a program stops paying, from fifteen such programs. */
export const STAY_AFTER = 0.72;
export const PEOPLE_PER_DWELLING = 2.5;

export interface Outcome {
  /** Dwellings that qualify, and the owners of them we know. */
  qualify: number;
  /** Dwellings that become long-term rentals because of the benefit. */
  added: number;
  /** Dwellings that would have changed anyway, and collect it too. */
  anyway: number;
  /** A year's benefits. */
  cost: number;
  /** Benefits a year for each dwelling added; null with none. */
  costPerAdded: number | null;
  /** Room tax a year that is no longer collected. */
  roomTax: number;
  /** Mills added to every bill for the levies everyone pays, and for each place's own. */
  sharedMills: number;
  localMills: Record<Place, number>;
  addedBy: Record<Profile, number>;
  qualifyBy: Record<Profile, number>;
  addedIn: Record<Place, number>;
}

const zeros = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
const PLACE_KEYS = Object.keys(PLACES) as Place[];

export function outcome(dwellings: readonly Dwelling[], s: Settings, reach: Reach = 'middle'): Outcome {
  const eligible = dwellings.filter((d) => qualifies(d, s)).map((d) => {
    const money = calculus(d, s);
    if (!money || d.building === null) return { d, benefit: 0, moves: 0, known: false };
    const benefit = benefitOf(d, s);
    return { d, benefit, moves: REACH[reach] * movedBy(money.gap, benefit), known: true };
  });
  // A dwelling with no estimate, or no parcel, moves as often as the average of the rest, for the average benefit.
  const known = eligible.filter((e) => e.known);
  const mean = (of: (e: (typeof eligible)[number]) => number) => (known.length ? known.reduce((sum, e) => sum + of(e), 0) / known.length : 0);
  const [meanMoves, meanBenefit] = [mean((e) => e.moves), mean((e) => e.benefit)];

  const claims = eligible.map((e) => {
    const moves = e.known ? e.moves : meanMoves;
    const benefit = e.known ? e.benefit : meanBenefit;
    return { d: e.d, benefit, moves, anyway: benefit > 0 ? (1 - moves) * (s.anyway / 100) : 0 };
  });
  const wanted = claims.reduce((sum, c) => sum + c.moves + c.anyway, 0);
  const room = s.max > 0 && wanted > s.max ? s.max / wanted : 1;

  const result: Outcome = {
    qualify: eligible.length, added: 0, anyway: 0, cost: 0, costPerAdded: null, roomTax: 0, sharedMills: 0,
    localMills: zeros(PLACE_KEYS), addedBy: zeros(PROFILES), qualifyBy: zeros(PROFILES), addedIn: zeros(PLACE_KEYS),
  };
  let shared = 0;
  const local = zeros(PLACE_KEYS);
  for (const { d, benefit, moves, anyway } of claims) {
    const added = moves * room;
    const cost = (added + anyway * room) * benefit;
    result.added += added;
    result.anyway += anyway * room;
    result.cost += cost;
    result.addedBy[d.profile] += added;
    result.qualifyBy[d.profile] += 1;
    result.addedIn[d.taxPlace] += added;
    result.roomTax += added * (d.earnings ?? 0) * (s.earnings / 100) * ROOM_TAX_RATE * (1 - GUESTS_KEPT);
    if (s.formula === 'cash') {
      // Paid by whoever runs the program: Girdwood's service area, or everyone.
      if (s.scope === 'girdwood') local.girdwood += cost;
      else shared += cost;
    } else {
      const parts = waived(d.taxPlace, s.levies);
      shared += (cost * (parts.school + parts.areawide)) / total(parts);
      local[d.taxPlace] += (cost * parts.local) / total(parts);
    }
  }
  result.costPerAdded = result.added > 0 ? result.cost / result.added : null;
  result.sharedMills = (1000 * shared) / MUNI_TAXABLE;
  for (const place of PLACE_KEYS) result.localMills[place] = (1000 * local[place]) / PLACES[place].taxable;
  return result;
}

/** What the outcome adds to a year's bill for the median home its owner lives in. */
export const addedToHome = (o: Outcome, place: Place) => ((o.sharedMills + o.localMills[place]) * PLACES[place].home) / 1000;

/**
 * Benefits paid for each year that a dwelling is a long-term rental because of them, over ten
 * years, when most stay long-term after the benefit ends.
 */
export const HORIZON = 10;
export const costPerYearHoused = (o: Outcome, years: number) =>
  o.costPerAdded === null ? null : (o.costPerAdded * years) / (years + Math.max(0, HORIZON - years) * STAY_AFTER);

/** Percent of dwellings for which `benefit` dollars a year at least covers what the owner gives up. */
export const coveredShare = (gaps: readonly number[], benefit: number) => (gaps.length ? (100 * gaps.filter((g) => g <= benefit).length) / gaps.length : 0);

/** The middle value, or null of none. */
export const median = (values: readonly number[]): number | null => (values.length ? middle(values) : null);
