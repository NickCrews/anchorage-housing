import { AREAWIDE_MILLS, SCHOOL_MILLS } from '../incentive/levies';

/**
 * Every tax district's levies for `LEVY_YEAR`, in mills, from the Muni's table (`MILL_LEVY_TABLE`). Every
 * district also pays `SCHOOL_MILLS` and `AREAWIDE_MILLS`. Update them together.
 */
export interface District {
  name: string;
  police: number;
  fire: number;
  /** Roads and drainage, street lights, and the rural and limited road service areas. */
  roads: number;
  /** Parks and recreation, and access to Chugach State Park. */
  parks: number;
  /** The Girdwood Valley Service Area's one levy for roads, fire, parks and its police contract. */
  girdwood: number;
}

const district = (name: string, police: number, fire: number, roads: number, parks: number, girdwood = 0): District => ({ name, police, fire, roads, parks, girdwood });

export const DISTRICTS: Record<string, District> = {
  1: district('City/Anchorage', 3.64, 2.27, 2.24, 0.68),
  2: district('Hillside', 3.64, 2.27, 0, 0.68),
  3: district('Spenard', 3.64, 2.27, 2.24, 0.68),
  4: district('Girdwood Valley', 0, 0, 0, 0, 5.34),
  5: district('Glen Alps SA w/o Fire', 3.64, 0, 2.75, 0.01),
  8: district('Spenard w/o Building Safety', 3.64, 2.27, 2.24, 0.68),
  9: district('Stuckagain Heights w/o Parks & Rec', 3.64, 2.27, 1.25, 0.01),
  10: district('Eagle River', 3.64, 2.27, 2.1, 1.01),
  11: district('Municipal Landfill w/o ERPRSA', 3.64, 2.27, 0, 0),
  12: district('Canyon Road (Glen Alps SA)', 3.64, 2.27, 2.75, 0.68),
  15: district('Muni/Outside Bowl w/o APD (w Turnagain Arm Police)', 0.16, 0, 0, 0),
  16: district('Muni/Outside Bowl with Police', 3.64, 0, 0, 0),
  19: district('Upper OMalley LRSA', 3.64, 2.27, 2, 0.68),
  20: district('Talus West LRSA', 3.64, 2.27, 0.34, 0.68),
  21: district('Rabbit Ck View/Rabbit Ck Hts LRSA w/ APRSA', 3.64, 2.27, 2.5, 0.68),
  22: district('Chugiak Fire Service Area', 3.64, 1, 2.1, 1.01),
  23: district('Rabbit Ck View/Rabbit Ck Hts LRSA w/o APRSA', 3.64, 2.27, 2.5, 0.01),
  28: district('Birch Tree/Elmore LRSA', 3.64, 2.27, 1.5, 0.68),
  30: district('Eagle River Valley RRSA w/o Fire', 3.64, 0, 2.1, 1.01),
  31: district('South Goldenview Area RRSA', 3.64, 2.27, 1.8, 0.68),
  32: district('Section 6/Campbell Airstrip LRSA', 3.64, 2.27, 1.25, 0.68),
  33: district('Skyranch Estates LRSA', 3.64, 2.27, 1.3, 0.68),
  34: district('Valli-Vue Estates LRSA', 3.64, 2.27, 1.4, 0.68),
  35: district('Mountain Park Estates LRSA', 3.64, 2.27, 1, 0.68),
  36: district('SRW Homeowners LRSA', 3.64, 2.27, 1.5, 0.68),
  37: district('Mountain Park/Robin Hill LRSA', 3.64, 2.27, 1.3, 0.68),
  40: district('Raven Woods/Bubbling Brook LRSA', 3.64, 2.27, 1.5, 0.68),
  41: district('Upper Grover LRSA', 3.64, 2.27, 1, 0.68),
  42: district('View Point', 3.64, 0, 2.24, 0.01),
  43: district('Bear Valley LRSA', 3.64, 2.27, 1.5, 0.01),
  44: district('Villages Scenic Parkway LRSA', 3.64, 2.27, 1, 0.68),
  45: district('Sequoia Estates LRSA', 3.64, 2.27, 1.5, 0.68),
  46: district('Eaglewood Contributing RSA', 3.64, 2.27, 0.42, 1.01),
  47: district('Gateway Contributing RSA', 3.64, 0, 0.32, 1.01),
  48: district('Paradise Valley South LRSA', 3.64, 2.27, 1, 0.68),
  50: district('ER Street Lights SA w/ Anchorage Fire', 3.64, 2.27, 2.3, 1.01),
  51: district('ER Street Lights SA w/ Chugiak Fire', 3.64, 1, 2.3, 1.01),
  52: district('Rockhill LRSA', 3.64, 2.27, 1.5, 0.68),
  53: district('Totem LRSA', 3.64, 2.27, 1, 0.68),
  54: district('Lakehill LRSA', 3.64, 2.27, 1.5, 0.68),
  55: district('South Goldenview RRSA w/o Fire', 3.64, 0, 1.8, 0.01),
  56: district('Bear Valley LRSA w/o Fire', 3.64, 0, 1.5, 0.01),
  57: district('Homestead LRSA', 3.64, 2.27, 1.3, 0.68),
  58: district('Eagle River Valley RRSA w/ ERSL w/o Fire', 3.64, 0, 2.3, 1.01),
  59: district('Rabbit Ck View/Rabbit Ck Hts LRSA w/o APRSA w/o Fire', 3.64, 0, 2.5, 0.01),
  60: district('Muni/Outside Bowl with Police and CASA', 3.64, 0, 0, 0.01),
};

export const localMills = (d: District) => d.police + d.fire + d.roads + d.parks + d.girdwood;

/** Everything a district pays, in mills. */
export const districtMills = (d: District) => SCHOOL_MILLS + AREAWIDE_MILLS + localMills(d);
