import { int, money, pct1 } from '../format';
import type { Preset } from '../workspace/Workspace';

export interface Dashboard {
  /** Its page, `/dashboards/<slug>`. */
  slug: string;
  title: string;
  summary: string;
  /** Its picture on the homepage, under `public/previews/`. */
  preview: string;
  preset: Preset;
}

export const dashboardPage = (slug: string) => `/dashboards/${slug}`;

/** Has a page of its own, `registrations/RegistrationsPage.tsx`, with its preset in a second tab. */
export const REGISTRATIONS_SLUG = 'registrations';

/** Every dashboard, in the order the homepage and the header's Dashboards menu list them. */
export const DASHBOARDS: Dashboard[] = [
  {
    slug: 'airbnb-listings',
    title: 'Airbnb listings',
    summary: 'Every active listing: where it is, what it earns, how often it is booked and who runs it.',
    preview: 'dashboard-airbnb-listings.jpg',
    preset: {
      showCharts: true,
      tables: ['listing', 'host'],
      layers: { listing: { colorBy: 'revenue' } },
      sorts: { listing: { key: 'revenue', desc: true } },
      charts: { listing: ['revenue', 'occupancy', 'nightly_price', 'status', 'listing_kind', 'bedrooms', 'community_council'] },
      stats: [
        { type: 'listing', label: 'Listings', sql: 'count(*)', format: int },
        { type: 'listing', label: 'Entire-home listings', sql: "count(*) FILTER (WHERE listing_kind = 'Entire home')", format: int },
        { type: 'listing', label: 'Earned last month', sql: 'sum(revenue)', estimated: true, format: (n) => money(n, true) },
        { type: 'listing', label: 'Typical listing earned', sql: 'median(revenue)', estimated: true, format: money },
        { type: 'listing', label: 'Typical share of nights booked', sql: 'median(occupancy) / 100', estimated: true, format: pct1 },
        { type: 'listing', label: 'No guests in 90 nights', sql: "count(*) FILTER (WHERE status IN ('Open, no bookings', 'Closed by host'))", estimated: true, format: int },
        { type: 'listing', label: 'Hosts', sql: 'count(DISTINCT host_id)', format: int },
      ],
    },
  },
  {
    slug: REGISTRATIONS_SLUG,
    title: 'Registrations on listings',
    summary: "Listings whose registration doesn't line up with the Muni's records, each a lead to check, and what every listing shows for a registration.",
    preview: 'dashboard-registration.jpg',
    preset: {
      showCharts: true,
      tables: ['listing', 'registration', 'host'],
      layers: { listing: { colorBy: 'registration' } },
      charts: {
        listing: ['registration', 'community_council', 'listing_kind', 'host_listings', 'first_seen_date'],
        registration: ['issued_date', 'expires_date', 'status', 'community_council'],
      },
      stats: [
        { type: 'listing', label: 'Listings', sql: 'count(*)', format: int },
        { type: 'listing', label: 'Show an active registration', sql: "avg((registration = 'Registered')::INTEGER)", format: pct1 },
        { type: 'listing', label: 'Hotels, hostels and similar', sql: "count(*) FILTER (WHERE registration = 'Hotel or hostel')", format: int },
        { type: 'listing', label: 'Show none', sql: "count(*) FILTER (WHERE registration_id IS NULL AND claims_exempt IS NOT TRUE AND registration <> 'Hotel or hostel')", format: int },
        { type: 'listing', label: 'Lapsed or not on file', sql: "count(*) FILTER (WHERE registration IN ('Lapsed', 'Id not on file') OR (matched_registration_id IS NOT NULL AND registration_id IS NOT NULL))", format: int },
        { type: 'listing', label: 'Claim an exemption', sql: "count(*) FILTER (WHERE claims_exempt AND registration <> 'Hotel or hostel')", format: int },
        { type: 'listing', label: 'Registered, but don’t show it', sql: "count(*) FILTER (WHERE registration = 'Registered, not shown')", format: int },
        { type: 'registration', label: 'Registrations', sql: 'count(*)', format: int },
        { type: 'registration', label: 'With no Airbnb listing', sql: 'count(*) FILTER (WHERE len(listing_ids) = 0)', format: int },
      ],
    },
  },
  {
    slug: 'owners',
    title: 'Who owns short-term rentals',
    summary: 'The dwellings registered or listed as short-term rentals, their owners of record, and whether those owners live in them or in Alaska.',
    preview: 'dashboard-owners.jpg',
    preset: {
      showCharts: true,
      tables: ['dwelling', 'person', 'company', 'parcel'],
      layers: { dwelling: { colorBy: 'owner_mail_outside_alaska' } },
      filters: { parcel: { listed_whole: { op: 'range', min: 1, max: null } } },
      charts: {
        dwelling: ['owner_mail_outside_alaska', 'has_homeowner_exemption', 'str_status', 'community_council', 'bedrooms'],
        person: ['primary_residence_in', 'dwellings', 'mail_outside_alaska'],
        company: ['kind', 'dwellings', 'mail_outside_alaska'],
      },
      stats: [
        { type: 'dwelling', label: 'Dwellings', sql: 'count(*)', format: int },
        { type: 'dwelling', label: 'Listed whole', sql: "count(*) FILTER (WHERE str_status = 'listed_whole')", format: int },
        { type: 'dwelling', label: 'With a known owner', sql: 'count(owner_name)', format: int },
        { type: 'dwelling', label: "Of those, mail goes outside Alaska", sql: 'avg(owner_mail_outside_alaska::INTEGER)', format: pct1 },
        { type: 'dwelling', label: 'Of those, have a homeowner exemption', sql: 'avg(has_homeowner_exemption::INTEGER)', format: pct1 },
      ],
    },
  },
  {
    slug: 'housing-stock',
    title: 'Housing stock',
    summary: "Every Muni parcel with a dwelling on it: its living units, type, appraised value and owner's state.",
    preview: 'dashboard-housing-stock.jpg',
    preset: {
      showCharts: true,
      tables: ['parcel', 'dwelling'],
      layers: { parcel: { colorBy: 'parcel_type' } },
      filters: { parcel: { living_units: { op: 'range', min: 1, max: null } }, dwelling: {} },
      sorts: { parcel: { key: 'living_units', desc: true } },
      charts: { parcel: ['parcel_type', 'appraised_total_value', 'living_units', 'has_homeowner_exemption', 'owner_state', 'community_council'] },
      stats: [
        { type: 'parcel', label: 'Parcels', sql: 'count(*)', format: int },
        { type: 'parcel', label: 'Living units', sql: 'sum(living_units)', format: int },
        { type: 'parcel', label: 'Median appraised value', sql: 'median(appraised_total_value)', format: money },
        { type: 'parcel', label: 'Have a homeowner exemption', sql: 'avg(has_homeowner_exemption::INTEGER)', format: pct1 },
        { type: 'parcel', label: 'Living units listed whole on Airbnb', sql: 'sum(listed_whole)', format: int },
      ],
    },
  },
];
