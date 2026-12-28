export interface DataSource {
  name: string;
  what: string;
  /** How often it is read: the schedules in `.github/workflows`. */
  updated: string;
  /** Days between scheduled reads. One read longer ago than two of them is shown as behind. */
  every?: number;
  /** Its row in the database's `source_freshness` view. */
  key: string;
}

/** Every source in the database, as the homepage and About page list them. */
export const SOURCES: DataSource[] = [
  { key: 'property_parcels', name: "The Muni's parcel records", what: 'Every parcel: its outline, type, living units, appraised value, exemptions and owner of record', updated: 'Daily', every: 1 },
  { key: 'muni_licenses', name: "The Muni's license portal", what: 'Short-term rental registrations and other business licenses', updated: 'Daily', every: 1 },
  { key: 'muni_permits', name: "The Muni's permit portal", what: 'Building permits', updated: 'Planned' },
  { key: 'airbnb', name: 'Airbnb', what: 'Every listing in the Muni, its host, asking price, and which nights are open', updated: 'Daily', every: 1 },
  { key: 'facebook', name: 'Facebook housing posts', what: "Asking rents and sale prices, with a link to each post but not who posted it", updated: 'From time to time' },
  { key: 'hud', name: 'HUD', what: 'Fair Market Rents for every Alaska borough and census area', updated: 'Monthly', every: 31 },
  { key: 'state_business', name: 'The State of Alaska', what: 'Business licenses, and company filings with their members, managers and officers', updated: 'Weekly', every: 7 },
  { key: 'state_voters', name: 'The Division of Elections', what: 'The public voter list, used to tell whether an owner or host lives here', updated: 'From time to time' },
];

export const MCP_URL = 'https://mcp.anchoragehousing.info';
