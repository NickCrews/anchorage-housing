/** Readings of the made-up posts in these tests, as a reader would give them. */

import type { Reading, ReadOffer } from '@anchorage-housing/facebook-parser/readings';

import { post } from '../../facebook-export/test/fixtures.ts';
import { hashText } from '../src/anonymize.ts';

export const RENTAL = 'House for rent, 3 bed 2 bath, $2,100/mo. 1234 Example St, Anchorage';
export const CONDO_UNIT = 'Condo for rent, 2 bed 1 bath, $1,500/mo. 500 Example St #A2, Anchorage';
export const CONDO = 'Condo for rent, 2 bed 1 bath, $1,500/mo. 500 Example St, Anchorage';
export const CABIN = 'Cabin for rent in Girdwood, 1 bed 1 bath, $1,500/mo';
export const WANTED = 'Looking for a 2 bedroom to rent, we live at 1234 W 32nd Ave now';

const OFFERS: Record<string, ReadOffer[]> = {
  [post().body!]: [{ kind: 'for_rent', building: 'apartment', beds: 2, baths: 1, rent: 1650, period: 'month', deposit: 1650, place: 'Spenard' }],
  [RENTAL]: [{ kind: 'for_rent', building: 'house', beds: 3, baths: 2, rent: 2100, period: 'month', address: '1234 Example St', place: 'Anchorage' }],
  [CONDO_UNIT]: [{ kind: 'for_rent', building: 'condo', beds: 2, baths: 1, rent: 1500, period: 'month', address: '500 Example St #A2', place: 'Anchorage' }],
  [CONDO]: [{ kind: 'for_rent', building: 'condo', beds: 2, baths: 1, rent: 1500, period: 'month', address: '500 Example St', place: 'Anchorage' }],
  [CABIN]: [{ kind: 'for_rent', building: 'cabin', beds: 1, baths: 1, rent: 1500, period: 'month', place: 'Girdwood' }],
  [WANTED]: [{ kind: 'wanted_to_rent', beds: 2, address: '1234 W 32nd Ave' }],
  '2 bed for rent $1,500/mo': [{ kind: 'for_rent', beds: 2, rent: 1500 }],
  '2 bed for rent $1,400/mo': [{ kind: 'for_rent', beds: 2, rent: 1400 }],
  '2 bed for rent $1,300/mo': [{ kind: 'for_rent', beds: 2, rent: 1300 }],
};

export const fixtureReadings: ReadonlyMap<string, Reading> = new Map(
  Object.entries(OFFERS).map(([text, offers]) => [hashText(text), { text_key: hashText(text), reader: 'claude@1', offers }]),
);
