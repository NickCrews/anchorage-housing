import type { AverageHouse, TaxCell } from '../../queries/taxes';
import { total } from '../dwellings';
import { AREAWIDE_MILLS, SCHOOL_MILLS } from '../incentive/levies';
import { DISTRICTS, type District } from './districts';

/** What each levy pays for. */
export const LEVIES: { key: string; name: string; mills: (d: District) => number }[] = [
  { key: 'schools', name: 'Schools', mills: () => SCHOOL_MILLS },
  { key: 'police', name: 'Police', mills: (d) => d.police },
  { key: 'fire', name: 'Fire', mills: (d) => d.fire },
  { key: 'roads', name: 'Roads and street lights', mills: (d) => d.roads },
  { key: 'parks', name: 'Parks', mills: (d) => d.parks },
  { key: 'girdwood', name: 'Girdwood Valley Service Area', mills: (d) => d.girdwood },
  { key: 'areawide', name: 'Everything the whole Muni shares', mills: () => AREAWIDE_MILLS },
];

export interface Levied {
  key: string;
  name: string;
  dollars: number;
  mills: number;
}

/** The tax district that holds nearly all of some property's taxable value, if one does. */
export function mainDistrict(cells: Pick<TaxCell, 'district' | 'taxable'>[]): District | null {
  const all = total(cells, (c) => c.taxable);
  const id = cells.toSorted((a, b) => b.taxable - a.taxable)[0]?.district;
  return id != null && DISTRICTS[id] && total(cells.filter((c) => c.district === id), (c) => c.taxable) > 0.9 * all ? DISTRICTS[id] : null;
}

/** What some property pays for each levy in a year, and the rate that comes to over all of it. Property in a district we have no rates for is left out. */
export function levied(cells: Pick<TaxCell, 'district' | 'taxable'>[]): Levied[] {
  const known = cells.flatMap((c) => (c.district !== null && DISTRICTS[c.district] ? [{ taxable: c.taxable, district: DISTRICTS[c.district]! }] : []));
  const base = total(known, (c) => c.taxable);
  return LEVIES.map(({ key, name, mills }) => {
    const dollars = total(known, (c) => (c.taxable * mills(c.district)) / 1000);
    return { key, name, dollars, mills: base > 0 ? (1000 * dollars) / base : 0 };
  });
}

/** The most the homeowner exemption takes off a home, and the most of its value (AMC 12.15.015). */
export const HOMEOWNER_EXEMPTION = { dollars: 75_000, share: 0.4 };

/** A year's tax on a home of this value, if its owner lives there and claims the homeowner exemption. */
export const homeBill = (value: number, mills: number) => ((value - Math.min(HOMEOWNER_EXEMPTION.dollars, HOMEOWNER_EXEMPTION.share * value)) * mills) / 1000;

/** What takes the average house of one area to that of another, in dollars. The parts add up to the whole difference. */
export interface Gap {
  /** Larger lots, at what the Muni's lots of that size are worth on average. */
  lot: number;
  /** Land worth more than other lots of its size. */
  place: number;
  /** Newer buildings, at what the Muni's houses of that age are worth on average. */
  age: number;
  /** Buildings worth more than others of their age. */
  building: number;
}
export const gapOf = (here: AverageHouse, there: AverageHouse): Gap => ({
  lot: here.usual_land - there.usual_land,
  place: here.land - here.usual_land - (there.land - there.usual_land),
  age: here.usual_building - there.usual_building,
  building: here.building - here.usual_building - (there.building - there.usual_building),
});

/** How the appraised value of some property changed over two years: the part that is new, and the rest as a share of what was there. */
export function changeOf(cells: Pick<TaxCell, 'now' | 'before_2' | 'built'>[]): { now: number; before: number; all: number; built: number; reappraised: number } {
  const [now, before, built] = [total(cells, (c) => c.now), total(cells, (c) => c.before_2), total(cells, (c) => c.built)];
  return { now, before, all: now / before - 1, built: built / before, reappraised: (now - built) / before - 1 };
}
