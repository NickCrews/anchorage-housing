/** The values of category columns, in the order they take colors (`workspace/palette.ts`), and what readers see for them. */
import { REGISTRATION_VALUES } from '@anchorage-housing/booking-model/listings';
import { LISTING_STATUS as STATUSES } from '@anchorage-housing/booking-model/use';

/** How a category column's values are colored: spread into a `Column`. */
interface Values {
  values: readonly string[];
  /** The values run from less to more, so they shade one hue. */
  ordered?: boolean;
  /** Values shown grey: unknown, or everything else. */
  neutral?: readonly string[];
  names?: Record<string, string>;
}

export const STR_STATUS: Values = {
  values: ['listed_whole', 'listed_rooms', 'registered'],
  neutral: ['none'],
  names: { listed_whole: 'Listed whole', listed_rooms: 'Listed by the room', registered: 'Registered, not on Airbnb', none: 'No short-term rental found' },
};
/** Whether a listing has guests, from its past nights. */
export const LISTING_STATUS: Values = { values: STATUSES.slice(0, 3), neutral: STATUSES.slice(3) };
export const LISTING_KIND: Values = { values: ['Entire home', 'Room', 'Hotel or hostel'], neutral: ['Unknown'] };
export const REGISTRATION: Values = {
  values: REGISTRATION_VALUES,
  names: { Lapsed: 'Registration lapsed', 'Id not on file': 'Registration not on file', 'Claims exempt': 'Claims to be exempt', 'None shown': 'No registration shown', 'Registered, not shown': 'Registered, but not shown' },
};
export const REGISTRATION_STATUS: Values = { values: ['Active', 'Issued', 'Expired'] };
export const OWNER_KIND: Values = { values: ['Individual', 'Company', 'Trust'], neutral: ['Unknown'] };
export const OWNER_MAILING: Values = { values: ['In the Muni', 'Outside Alaska', 'Elsewhere in Alaska'], neutral: ['Unknown'] };
export const LIVES_THERE: Values = { values: ['Owner lives there', 'Owner votes elsewhere', 'Owner may live elsewhere'], neutral: ['Owner not known'] };
/** The same on the parcel's own record. */
export const LIVES_HERE: Values = { ...LIVES_THERE, names: { 'Owner lives there': 'Owner lives here' } };
/** The same on a dwelling, which can be one of several on its parcel. */
export const LIVES_IN: Values = { values: ['Owner lives here', 'Owner votes elsewhere', 'Owner may live elsewhere', 'Owner lives on the parcel'], neutral: ['Owner not known'] };
export const DWELLING_TYPE: Values = { values: ['Single-family house', 'Condo', 'Apartment', 'Duplex', 'Triplex', 'Fourplex', 'House with ADU', 'Mobile home'] };
export const PERSON_OR_ORG_KIND: Values = { values: ['person', 'company', 'trust'], names: { person: 'Person', company: 'Company', trust: 'Trust' } };
export const FILING_STATUS: Values = { values: ['Good Standing', 'Non-Compliant'] };
export const FREHM: Values = { values: ['No', 'Yes'], neutral: ['Unknown'] };
export const BEDROOMS: Values = {
  values: ['Studio', '1 bedroom', '2 bedrooms', '3 bedrooms', '4 bedrooms', '5 bedrooms', '6 bedrooms', '7 bedrooms', '8 bedrooms', '9 bedrooms', '10 bedrooms'],
  ordered: true,
};
export const BEDROOMS_SHORT: Values = { values: ['Studio', '1', '2', '3', '4', '5+'], ordered: true, neutral: ['Not listed'] };
export const PARCEL_TYPE: Values = {
  values: ['RESIDENTIAL', 'CONDO', 'VACANT LAND', 'COMMERCIAL', 'INDUSTRIAL', 'APARTMENT', 'MOBILE HOME', 'MH PARK'],
  neutral: ['OTHER'],
  names: {
    RESIDENTIAL: 'Residential',
    CONDO: 'Condo',
    'VACANT LAND': 'Vacant land',
    COMMERCIAL: 'Commercial',
    INDUSTRIAL: 'Industrial',
    APARTMENT: 'Apartment',
    'MOBILE HOME': 'Mobile home',
    'MH PARK': 'Mobile home park',
    OTHER: 'Other',
  },
};
/** Community councils, alphabetical. There are more than there are hues, so the hues repeat; a council's name is always beside its color. */
export const COUNCIL: Values = {
  values: [
    'Abbott Loop', 'Airport Heights', 'Basher', 'Bayshore/Klatt', 'Bear Valley', 'Birchwood', 'Campbell Park', 'Chugiak', 'Downtown', 'Eagle River',
    'Eagle River Valley', 'Eklutna Valley', 'Fairview', 'Girdwood', 'Glen Alps', 'Government Hill', 'Hillside', "Huffman/O'Malley", 'Midtown',
    'Mountain View', 'North Star', 'Northeast', 'Old Seward/Oceanview', 'Portage Valley', 'Rabbit Creek', 'Rogers Park', 'Russian Jack Park', 'Sand Lake',
    'Scenic Foothills', 'South Addition', 'South Fork', 'Spenard', 'Taku Campbell', 'Turnagain', 'Turnagain Arm', 'Umed-Tudor Area',
  ],
};
