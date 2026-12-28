/**
 * What property is taxed in each part of the Muni, for the year in `LEVY_YEAR`. Update all of it together.
 *
 * Rates are from the Muni's table for each tax district (`MILL_LEVY_TABLE`), which AO 2026-43
 * sets for the Muni's own levies and AO 2026-44 for the school district's. What each area's
 * property is worth to the tax collector is summed from the Muni's parcel records.
 */
export const LEVY_YEAR = 2026;

export const MILL_LEVY_TABLE = 'https://www.muni.org/Documents/Departments/Finance/Treasury/Property%20Taxes/Real%20Estate%20Property%20Taxes/2026%20Mill%20Levy%20Table.pdf';
/** How the school district's rate is worked out: its tax need, divided by the taxable value of the whole Muni. */
export const SCHOOL_TAX_CALCULATION =
  'https://www.muni.org/Documents/Departments/Management%20and%20Budget/Operating%20Budgets/2026%20Revised%20Operating%20Budget/Web-06%20-%20ASD%20Documents%20and%20Tax%202026%201Q.pdf';

/** Mills: dollars a year for each $1,000 of taxable value. */
export const SCHOOL_MILLS = 6.32;
/** The levies everyone pays: general, ambulance lease, and police IT. */
export const AREAWIDE_MILLS = 0.42;

export type Place = 'girdwood' | 'bowl' | 'north' | 'turnagain';

export interface PlaceTax {
  name: string;
  /** The service areas: police, fire, roads and parks. */
  localMills: number;
  /** Taxable value, dollars. */
  taxable: number;
  /** Taxable value of the median home its owner lives in, dollars. */
  home: number;
}

export const PLACES: Record<Place, PlaceTax> = {
  // One levy pays for Girdwood's fire, roads, parks and police contract.
  girdwood: { name: 'Girdwood', localMills: 5.34, taxable: 1_029_000_000, home: 589_300 },
  // Police 3.64, fire 2.27, roads 2.24, parks 0.67, Chugach State Park access 0.01. The Hillside's own road districts are counted at these rates too.
  bowl: { name: 'Anchorage Bowl', localMills: 8.83, taxable: 34_314_000_000, home: 288_700 },
  // Police 3.64, fire 2.27, roads 2.10, parks 1.01.
  north: { name: 'Eagle River and Chugiak', localMills: 9.02, taxable: 4_924_000_000, home: 321_750 },
  turnagain: { name: 'Turnagain Arm', localMills: 0.16, taxable: 99_000_000, home: 485_050 },
};

/** The Muni's own figure, from `SCHOOL_TAX_CALCULATION`. It is more than the places add up to, since it also counts property that is not on a parcel, such as business equipment. */
export const MUNI_TAXABLE = 43_859_437_334;

/** The most the Girdwood Valley Service Area may levy (AMC 27.30.020). */
export const GIRDWOOD_MAX_MILLS = 6;
export const ROOM_TAX = 0.12;

const NORTH = new Set(['Eagle River', 'Eagle River Valley', 'South Fork', 'Chugiak', 'Birchwood', 'Eklutna Valley', 'Eklutna']);

export const placeOf = (council: string | null): Place =>
  council === 'Girdwood' ? 'girdwood' : council === 'Turnagain Arm' ? 'turnagain' : council && NORTH.has(council) ? 'north' : 'bowl';

export const totalMills = (place: Place) => SCHOOL_MILLS + AREAWIDE_MILLS + PLACES[place].localMills;
