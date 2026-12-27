/**
 * What property is taxed in each part of the Muni, for the year in `LEVY_YEAR`. Update all of it together.
 *
 * Rates are the Muni's levies from AO 2026-43, and the school district's. What each area's
 * property is worth to the tax collector is summed from the Muni's parcel records.
 */
export const LEVY_YEAR = 2026;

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
  // Police 3.64, fire 2.27, roads 2.24, parks 0.67. The Hillside's own road districts are counted at these rates too.
  bowl: { name: 'Anchorage Bowl', localMills: 8.82, taxable: 34_314_000_000, home: 288_700 },
  // Police 3.64, fire 2.27, roads 2.10, parks 1.01.
  north: { name: 'Eagle River and Chugiak', localMills: 9.02, taxable: 4_924_000_000, home: 321_750 },
  turnagain: { name: 'Turnagain Arm', localMills: 0.16, taxable: 99_000_000, home: 485_050 },
};

export const MUNI_TAXABLE = Object.values(PLACES).reduce((sum, p) => sum + p.taxable, 0);

/** The most the Girdwood Valley Service Area may levy (AMC 27.30.020). */
export const GIRDWOOD_MAX_MILLS = 6;
export const ROOM_TAX = 0.12;

const NORTH = new Set(['Eagle River', 'Eagle River Valley', 'South Fork', 'Chugiak', 'Birchwood', 'Eklutna Valley', 'Eklutna']);

export const placeOf = (council: string | null): Place =>
  council === 'Girdwood' ? 'girdwood' : council === 'Turnagain Arm' ? 'turnagain' : council && NORTH.has(council) ? 'north' : 'bowl';

export const totalMills = (place: Place) => SCHOOL_MILLS + AREAWIDE_MILLS + PLACES[place].localMills;
