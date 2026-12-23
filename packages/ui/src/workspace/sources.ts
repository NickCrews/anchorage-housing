import { RECORDS, type RecordType } from '../records/types';
import type { Filters } from './filters';
import type { LayerStyle } from './layerStyle';
import { TYPE_COLOR } from './palette';
import type { Source } from './view';

/** What the map's tooltip lists for each record type; hosts, people, companies, filings and voter records have no place on the map. */
const TOOLTIP: Record<RecordType, string[]> = {
  dwelling: ['dwelling_type', 'owner_lives_there', 'str_status', 'community_council', 'bedrooms', 'owner_name'],
  listing: ['listing_kind', 'bedrooms', 'registration', 'revenue', 'occupancy'],
  registration: ['id', 'status', 'community_council'],
  parcel: ['parcel_type', 'living_units', 'owner_name', 'appraised_total_value'],
  host: [],
  person: [],
  company: [],
  voter: [],
  filing: [],
};

/** Each record type as a workspace source. */
export const RECORD_SOURCES = Object.fromEntries(
  Object.values(RECORDS).map((info): [RecordType, Source] => [
    info.type,
    {
      table: `records_${info.plural}`,
      needs: 'records',
      noun: info.title.toLowerCase(),
      type: info.type,
      idKey: 'id',
      labelKey: 'label',
      columns: info.columns,
      mapped: !['host', 'person', 'company', 'filing', 'voter'].includes(info.type),
      tooltip: TOOLTIP[info.type],
      defaultSort: info.defaultSort,
    },
  ]),
) as Record<RecordType, Source>;

const ACTIVE: Filters = { is_active: { op: 'in', values: ['true'] } };

/** The filters a table opens with. They show as chips, so a reader can see and remove them. */
export const DEFAULT_FILTERS: Record<RecordType, Filters> = {
  dwelling: { str_status: { op: 'in', values: ['listed_whole', 'listed_rooms', 'registered'] } },
  listing: ACTIVE,
  registration: ACTIVE,
  parcel: {},
  host: ACTIVE,
  person: {},
  company: {},
  voter: {},
  filing: {},
};

/** The columns charted at first. */
export const DEFAULT_CHARTS: Record<RecordType, string[]> = {
  dwelling: ['str_status', 'community_council', 'bedrooms', 'owner_mail_outside_alaska'],
  listing: ['listing_kind', 'revenue', 'registration', 'community_council'],
  registration: ['community_council', 'issued_date', 'status'],
  parcel: ['parcel_type', 'living_units', 'appraised_total_value', 'community_council'],
  host: ['active_listings', 'hosting_started_year'],
  person: ['primary_residence_in', 'votes_in', 'dwellings', 'mail_outside_alaska'],
  company: ['kind', 'office_in', 'dwellings', 'mail_outside_alaska'],
  voter: ['votes_in', 'voter_mail_in', 'registration_date'],
  filing: ['entity_type', 'status', 'home_state', 'formed_date'],
};

/** Bottom to top: the large layers under the small ones. */
export const LAYER_ORDER = ['parcel', 'dwelling', 'registration', 'listing'] as const satisfies readonly RecordType[];
export type LayerType = (typeof LAYER_ORDER)[number];

export const defaultStyle = (type: LayerType): LayerStyle => ({
  shape: type === 'parcel' ? 'outlines' : 'points',
  colorBy: null,
  color: TYPE_COLOR[type],
  size: type === 'parcel' ? 1.5 : 4,
  opacity: type === 'parcel' ? 0.5 : 0.8,
});
