import { offersSql } from '../queries/offers';
import { COUNCIL } from '../records/values';
import type { Source } from '../workspace/view';

/** The offers the model learns from: one row per place advertised in a post, with its asking price. */
export const OFFERS: Source = {
  table: offersSql(['for_rent', 'for_sale']),
  needs: 'database',
  noun: 'offers',
  idKey: 'id',
  labelKey: 'label',
  columns: [
    { key: 'label', label: 'Place', kind: 'text', width: 220, address: true, help: 'The address or area the post gives. Many posts name only a neighborhood.' },
    { key: 'offer', label: 'Offer', kind: 'tag', width: 110, values: ['For rent', 'For sale'], help: 'Whether the place is for rent or for sale.' },
    { key: 'rent', label: 'Monthly rent', kind: 'money', width: 130, help: 'The rent asked: when a post gives several amounts, the most repeated. What was agreed may differ, and utilities may or may not be included.' },
    { key: 'sale', label: 'Sale price', kind: 'money', width: 120, help: 'The price asked, not the price paid.' },
    { key: 'building_kind', label: 'Building', kind: 'tag', width: 130, help: 'The kind of building, read from the post by an AI model, so a few are wrong.' },
    { key: 'bedrooms', label: 'Bedrooms', kind: 'int', width: 115, help: 'As the post states.' },
    { key: 'bathrooms', label: 'Bathrooms', kind: 'int', width: 120, help: 'As the post states.' },
    { key: 'sqft', label: 'Square feet', kind: 'int', width: 125, help: 'As the post states. Most leave it out.' },
    { ...COUNCIL, key: 'community_council', label: 'Council', kind: 'tag', width: 160, help: 'The community council the place is in. A post that says only Girdwood is in Girdwood; otherwise empty when the post gives too little to locate it.' },
    { key: 'parcel_id', label: 'Parcel', kind: 'link', to: 'parcel', width: 190, help: 'The parcel at the address, when the post gives a full one. Empty for a condo when the post leaves out the unit.' },
    { key: 'posted_on', label: 'Posted', kind: 'date', width: 120, help: 'When it was posted, or collected if the post shows no date.' },
    { key: 'url', label: 'Post', kind: 'url', width: 80, help: 'The post on Facebook. It may need a group membership, or be gone.' },
  ],
  mapped: true,
  card: { tags: ['offer', 'building_kind'], stats: ['rent', 'sale', 'bedrooms', 'bathrooms', 'sqft', 'posted_on'] },
  defaultSort: { key: 'posted_on', desc: true },
};

/** Advertisements of a dwelling or a room to rent. */
export const RENT_ADS: Source = {
  ...OFFERS,
  table: offersSql(['for_rent', 'room_for_rent']),
  noun: 'ads',
  columns: OFFERS.columns.filter((c) => c.key !== 'sale').map((c) => (c.key === 'offer' ? { ...c, width: 130, values: ['For rent', 'Room for rent'], help: 'Whether a whole home or a room in one is for rent.' } : c)),
  mapped: false,
};
