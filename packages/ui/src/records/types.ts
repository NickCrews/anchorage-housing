/**
 * The record types the records pages show, and their columns. Each type's
 * rows come from a table `prepare.ts` builds, `records_<plural>`, with an
 * `id` and a `label` (what a badge linking to the record shows) and the
 * columns below.
 */

export const RECORD_TYPES = ['dwelling', 'listing', 'registration', 'parcel', 'host', 'entity'] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

export type ColumnKind =
  | { kind: 'text' }
  | { kind: 'int' }
  | { kind: 'money' }
  | { kind: 'date' }
  | { kind: 'bool' }
  /** A value from a short list, shown as a colored tag. */
  | { kind: 'tag' }
  /** A list of short values, each a tag. */
  | { kind: 'tags' }
  | { kind: 'url' }
  /** An id, or a list of ids, of another record type: badges that open it. */
  | { kind: 'link'; to: RecordType }
  | { kind: 'links'; to: RecordType };

export type Column = ColumnKind & {
  key: string;
  label: string;
  /** Width in the grid, px. */
  width?: number;
  /** What the column means, shown on the header. */
  help?: string;
};

export interface RecordTypeInfo {
  type: RecordType;
  /** 'dwellings': the table `records_dwellings` and the page `#/records/dwellings`. */
  plural: string;
  title: string;
  /** One line on what a record of this type is. */
  about: string;
  /** The column the grid is sorted by at first. */
  defaultSort: { key: string; desc: boolean };
  /** The filter the grid opens with, if any. */
  defaultFilter?: { key: string; value: string };
  columns: Column[];
}

export const RECORDS: Record<RecordType, RecordTypeInfo> = {
  dwelling: {
    type: 'dwelling',
    plural: 'dwellings',
    title: 'Dwellings',
    about:
      'A home: a single-unit parcel, or a unit or room found through a registration or listing. Its id stays the same when its address is corrected.',
    defaultSort: { key: 'label', desc: false },
    defaultFilter: { key: 'str_status', value: 'listed_whole' },
    columns: [
      { key: 'label', label: 'Address', kind: 'text', width: 230 },
      { key: 'community_council', label: 'Council', kind: 'tag', width: 140 },
      { key: 'str_status', label: 'STR status', kind: 'tag', width: 120, help: 'listed_whole, listed_rooms, registered, none' },
      { key: 'bedrooms', label: 'Bedrooms', kind: 'int', width: 90 },
      { key: 'parcel_id', label: 'Parcel', kind: 'link', to: 'parcel', width: 170 },
      { key: 'parcel_living_units', label: 'Parcel units', kind: 'int', width: 100 },
      { key: 'registration_ids', label: 'Registrations', kind: 'links', to: 'registration', width: 230 },
      { key: 'listing_ids', label: 'Listings', kind: 'links', to: 'listing', width: 230 },
      { key: 'covering_listing_ids', label: 'Covered by combos', kind: 'links', to: 'listing', width: 200 },
      { key: 'host_ids', label: 'Hosts', kind: 'links', to: 'host', width: 160 },
      { key: 'owner_name', label: 'Owner of record', kind: 'text', width: 200 },
      { key: 'owner_entity_ids', label: 'Owner entities', kind: 'links', to: 'entity', width: 200 },
      { key: 'registrant_entity_ids', label: 'Registrant entities', kind: 'links', to: 'entity', width: 200 },
      { key: 'host_entity_ids', label: 'Host entities', kind: 'links', to: 'entity', width: 200 },
      { key: 'owner_mail_outside_alaska', label: 'Owner mail outside AK', kind: 'bool', width: 110 },
      { key: 'has_homeowner_exemption', label: 'Homeowner exemption', kind: 'bool', width: 110 },
      { key: 'conflicts', label: 'To review', kind: 'tags', width: 200 },
      { key: 'corrected_fields', label: 'Corrected', kind: 'tags', width: 120 },
      { key: 'created_by', label: 'Created by', kind: 'tag', width: 110 },
      { key: 'created_on', label: 'Created', kind: 'date', width: 110 },
      { key: 'id', label: 'Id', kind: 'text', width: 230 },
    ],
  },
  listing: {
    type: 'listing',
    plural: 'listings',
    title: 'Listings',
    about: 'An Airbnb listing, active or once seen.',
    defaultSort: { key: 'last_seen_date', desc: true },
    columns: [
      { key: 'label', label: 'Name', kind: 'text', width: 260 },
      { key: 'is_active', label: 'Active', kind: 'bool', width: 80 },
      { key: 'listing_type', label: 'Type', kind: 'tag', width: 120 },
      { key: 'bedrooms', label: 'Bedrooms', kind: 'text', width: 100 },
      { key: 'dwelling_ids', label: 'Dwelling', kind: 'links', to: 'dwelling', width: 220 },
      { key: 'covers_dwelling_ids', label: 'Covers dwellings', kind: 'links', to: 'dwelling', width: 220 },
      { key: 'registration_id', label: 'Registration printed', kind: 'link', to: 'registration', width: 170 },
      { key: 'host_id', label: 'Host', kind: 'link', to: 'host', width: 160 },
      { key: 'claims_exempt', label: 'Claims exempt', kind: 'bool', width: 100 },
      { key: 'first_seen_date', label: 'First seen', kind: 'date', width: 110 },
      { key: 'last_seen_date', label: 'Last seen', kind: 'date', width: 110 },
      { key: 'url', label: 'Airbnb', kind: 'url', width: 90 },
      { key: 'id', label: 'Id', kind: 'text', width: 180 },
    ],
  },
  registration: {
    type: 'registration',
    plural: 'registrations',
    title: 'Registrations',
    about: "A Muni short-term rental registration: an STR Certificate on a license page, or one only the archived layer holds.",
    defaultSort: { key: 'id', desc: true },
    columns: [
      { key: 'id', label: 'Registration', kind: 'text', width: 130 },
      { key: 'label', label: 'Registered address', kind: 'text', width: 300 },
      { key: 'is_active', label: 'Active', kind: 'bool', width: 80 },
      { key: 'status', label: 'Status', kind: 'tag', width: 110 },
      { key: 'community_council', label: 'Council', kind: 'tag', width: 140 },
      { key: 'dwelling_ids', label: 'Dwelling', kind: 'links', to: 'dwelling', width: 220 },
      { key: 'listing_ids', label: 'Listings printing it', kind: 'links', to: 'listing', width: 230 },
      { key: 'parcel_id', label: 'Parcel', kind: 'link', to: 'parcel', width: 170 },
      { key: 'business_name', label: 'Business name', kind: 'text', width: 200 },
      { key: 'registrant_entity_ids', label: 'Registrant entities', kind: 'links', to: 'entity', width: 200 },
      { key: 'issued_date', label: 'Issued', kind: 'date', width: 110 },
      { key: 'expires_date', label: 'Expires', kind: 'date', width: 110 },
    ],
  },
  parcel: {
    type: 'parcel',
    plural: 'parcels',
    title: 'Parcels',
    about: 'A Muni parcel with its owner of record and its living units.',
    defaultSort: { key: 'listed_whole', desc: true },
    columns: [
      { key: 'label', label: 'Address', kind: 'text', width: 220 },
      { key: 'id', label: 'Parcel', kind: 'text', width: 120 },
      { key: 'community_council', label: 'Council', kind: 'tag', width: 140 },
      { key: 'parcel_type', label: 'Type', kind: 'tag', width: 120 },
      { key: 'living_units', label: 'Living units', kind: 'int', width: 100 },
      { key: 'dwelling_ids', label: 'Dwellings', kind: 'links', to: 'dwelling', width: 230 },
      { key: 'listed_whole', label: 'Listed whole', kind: 'int', width: 100 },
      { key: 'dwellings_unidentified', label: 'Units no dwelling names', kind: 'int', width: 120 },
      { key: 'registration_ids', label: 'Registrations', kind: 'links', to: 'registration', width: 230 },
      { key: 'owner_name', label: 'Owner of record', kind: 'text', width: 200 },
      { key: 'owner_state', label: 'Owner state', kind: 'tag', width: 90 },
      { key: 'owner_entity_ids', label: 'Owner entities', kind: 'links', to: 'entity', width: 200 },
      { key: 'has_homeowner_exemption', label: 'Homeowner exemption', kind: 'bool', width: 110 },
      { key: 'land_use', label: 'Land use', kind: 'text', width: 180 },
      { key: 'zoning_district', label: 'Zoning', kind: 'tag', width: 90 },
      { key: 'appraised_total_value', label: 'Appraised', kind: 'money', width: 110 },
    ],
  },
  host: {
    type: 'host',
    plural: 'hosts',
    title: 'Hosts',
    about: 'An Airbnb host profile.',
    defaultSort: { key: 'active_listings', desc: true },
    columns: [
      { key: 'label', label: 'Name', kind: 'text', width: 200 },
      { key: 'is_active', label: 'Active', kind: 'bool', width: 80 },
      { key: 'active_listings', label: 'Active listings', kind: 'int', width: 110 },
      { key: 'listing_ids', label: 'Listings', kind: 'links', to: 'listing', width: 260 },
      { key: 'dwelling_ids', label: 'Dwellings', kind: 'links', to: 'dwelling', width: 260 },
      { key: 'host_entity_ids', label: 'Entities', kind: 'links', to: 'entity', width: 200 },
      { key: 'hosting_started_year', label: 'Hosting since', kind: 'int', width: 110 },
      { key: 'id', label: 'Id', kind: 'text', width: 130 },
    ],
  },
  entity: {
    type: 'entity',
    plural: 'entities',
    title: 'Entities',
    about: 'A person or organization named as an owner, registrant, licensee or host, from the decisions under entities/.',
    defaultSort: { key: 'dwellings', desc: true },
    columns: [
      { key: 'label', label: 'Name', kind: 'text', width: 220 },
      { key: 'kind', label: 'Kind', kind: 'tag', width: 110 },
      { key: 'id', label: 'Id', kind: 'text', width: 90 },
      { key: 'dwellings', label: 'STR dwellings', kind: 'int', width: 110, help: 'Dwellings with an STR status it owns, registers or hosts' },
      { key: 'dwelling_ids', label: 'Dwellings', kind: 'links', to: 'dwelling', width: 230 },
      { key: 'parcel_ids', label: 'Parcels owned', kind: 'links', to: 'parcel', width: 230 },
      { key: 'registration_ids', label: 'Registrations', kind: 'links', to: 'registration', width: 230 },
      { key: 'host_ids', label: 'Host profiles', kind: 'links', to: 'host', width: 160 },
      { key: 'mail_outside_alaska', label: 'Mail outside AK', kind: 'bool', width: 110 },
      { key: 'living_units', label: 'Living units owned', kind: 'int', width: 120 },
      { key: 'mailing_places', label: 'Mailing places', kind: 'tags', width: 200 },
      { key: 'note', label: 'Note', kind: 'text', width: 220 },
    ],
  },
};

export const BY_PLURAL = new Map(Object.values(RECORDS).map((info) => [info.plural, info]));
