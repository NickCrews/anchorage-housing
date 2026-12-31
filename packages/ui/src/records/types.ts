/**
 * The record types the explorer shows, and their columns. Each type's
 * rows come from a table `queries/records.ts` builds, `records_<plural>`, with an
 * `id` and a `label` (what the record is called) and the columns below.
 */
import { STATE_SEARCH } from './stateSearch';
import { BEDROOMS, COUNCIL, PERSON_OR_ORG_KIND, FILING_STATUS, DWELLING_TYPE, FREHM, LISTING_KIND, LISTING_STATUS, LIVES_HERE, LIVES_IN, LIVES_THERE, OWNER_KIND, OWNER_MAILING, PARCEL_TYPE, REGISTRATION, REGISTRATION_STATUS, STR_STATUS } from './values';

/** In the order the tables' tabs list them. */
export const RECORD_TYPES = ['parcel', 'dwelling', 'person', 'company', 'listing', 'registration', 'host', 'filing', 'voter'] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

/**
 * What a field links to: one type of record, or a person or company, since an
 * owner, a registrant or a host can be either. Their ids say which.
 */
export type LinkTarget = RecordType | 'person_or_org';
const PERSON_OR_ORG: readonly RecordType[] = ['person', 'company'];
export const isPersonOrOrg = (type: LinkTarget): boolean => type === 'person_or_org' || PERSON_OR_ORG.includes(type);
/** The type a record has in `records_labels` and `records_links`, which hold people and companies as one type. */
export const labelType = (type: LinkTarget): LinkTarget => (isPersonOrOrg(type) ? 'person_or_org' : type);
/** The types of record a link can lead to. */
export const typesOf = (to: LinkTarget): readonly RecordType[] => (to === 'person_or_org' ? PERSON_OR_ORG : [to]);
/** The type of the record that a link to `id` opens. A trust is with the companies: both hold property for the people behind them. */
export const recordType = (to: LinkTarget, id: string): RecordType => (to === 'person_or_org' ? (id.startsWith('psn') ? 'person' : 'company') : to);
/** What one of a link's records is called. */
export const singularOf = (to: LinkTarget): string => (to === 'person_or_org' ? 'Person, company or trust' : RECORDS[to].singular);

export type ColumnKind =
  | { kind: 'text' }
  | { kind: 'int' }
  /** A calendar year: a number written without a thousands separator. */
  | { kind: 'year' }
  | { kind: 'money' }
  | { kind: 'date' }
  | { kind: 'bool' }
  /** A value from a short list, shown as a colored tag. */
  | { kind: 'tag' }
  /** A list of short values, each a tag. */
  | { kind: 'tags' }
  | { kind: 'url' }
  /** An id, or a list of ids, of another record type: badges that open it. */
  | { kind: 'link'; to: LinkTarget }
  | { kind: 'links'; to: LinkTarget };

export type Column = ColumnKind & {
  key: string;
  label: string;
  /** For a link: the column holding the linked record's label, when the row has it. */
  labelKey?: string;
  /** For a link: the table's search box finds rows by the linked records' names, not only their ids. */
  searchNames?: true;
  /** For links a reviewer makes: the column with the name the source gives, shown until they do, and whether the row has the officials of that name's company (`owner_officials`). `others`: the column listing whom that name includes besides those linked, shown after them. */
  unlinked?: { name: string; officials?: true; others?: string };
  /** For links to people and companies: the row's list of what each link rests on. */
  notes?: string;
  /** Leaves out who is behind the linked records, when that is the row's own record or is listed elsewhere. */
  closed?: boolean;
  /** Width in the grid, px. */
  width?: number;
  /** For a tag: what to show for a stored value, such as 'Listed whole' for `listed_whole`. */
  names?: Record<string, string>;
  /** For a tag: its values in the order they take colors; see `values.ts`. */
  values?: readonly string[];
  /** For a number: what follows it, such as '%'. */
  suffix?: string;
  ordered?: boolean;
  neutral?: readonly string[];
  /** For text: a street address, stored in capitals and shown in title case. */
  address?: boolean;
  /** How to read the field: what it means, where it comes from and how far to trust it. Shown wherever the field's name is. */
  help: string;
  /** Which records can have a value, when others never could; a profile leaves the field out of the rest. */
  appliesTo?: (row: Record<string, unknown>) => boolean;
  /** Why a record has no value, for a reader pointing at the dash shown instead. */
  empty?: Reason;
  /** For a list: the word for an empty one that is an answer, not a gap. */
  none?: string;
  /** Why a number is zero. */
  zero?: Reason;
  /** Shown in tables, to sort, chart and filter by, but not among a profile's fields: a count or summary of its other fields, or a fact about a linked record, which that record's card gives. Links need no flag: a profile shows them as cards. */
  tableOnly?: boolean;
  /** Rests on assumptions a reader can change; its explanation opens the estimates dialog. */
  estimated?: true;
  /** A section at the end of a profile that holds the field, apart from the rest: what a listing earns, where someone is, or when the record was read. */
  group?: 'earnings' | 'locations' | 'freshness';
};

/** Words, or how to choose them from the record's row. */
export type Reason = string | ((row: Record<string, unknown>) => string);

export interface RecordTypeInfo {
  type: RecordType;
  /** 'dwellings': the table `records_dwellings` and the page `/explore/dwellings`. */
  plural: string;
  title: string;
  /** One of them, as a dialog's heading names it. */
  singular: string;
  /** The column the grid is sorted by at first. */
  defaultSort: { key: string; desc: boolean };
  /** The record's page on the site it comes from. */
  external?: (id: string, row: Record<string, unknown>) => { label: string; href: string } | null;
  columns: Column[];
  /** Fields only the record's dialog shows, after the columns. */
  details: Column[];
}

/** Fields several types share. */
const council: Column = {
  key: 'community_council', label: 'Council', kind: 'tag', width: 150, ...COUNCIL,
  help: "The community council whose boundary the location falls in. A few places are outside every council.",
  empty: 'The address is outside every community council, or could not be placed on the map.',
};
const ownerName: Column = {
  key: 'owner_name', label: 'Owner of record', kind: 'text', width: 200,
  help: "As the Muni's parcel records spell it, so one owner may appear under several spellings. A company or trust may stand in for a person.",
  empty: "No parcel is linked, and the owner's name comes from the parcel.",
};
const owner: Column = {
  key: 'owned_by', label: 'Owners', kind: 'links', to: 'person_or_org', width: 320, unlinked: { name: 'owner_name', officials: true, others: 'owners_not_matched' },
  help: "Who owns it. A company or trust holds who owns it, its trustees and its managers. A manager or officer runs a company and may own none of it. A solid outline is a person or company matched to the owner of record in AI review, mostly for short-term rentals. A dashed outline is a name as the Muni's or the State's records give it, not matched to anyone yet. A parcel can have both. Point at a badge to see what its link rests on.",
  empty: (row) => (row.owner_name ? `The name is from the Muni's records${Array.isArray(row.owner_officials) && row.owner_officials.length ? ", and who is behind it from the company's filing with the State" : ''}. It is not matched to a person or company yet.` : "No parcel is linked, so the owner isn't known."),
};
const exemption: Column = {
  key: 'has_homeowner_exemption', label: 'Homeowner exemption', kind: 'bool', width: 130,
  help: "Whether the owner claims the Muni's property tax exemption for a primary residence. The best available sign that an owner lives there, but it is the owner's claim, and some who live there never apply.",
  empty: "No parcel is linked, so the owner's exemptions aren't known.",
};
const mailOutside = (key: string, label: string): Column => ({
  key, label, kind: 'bool', width: 130, tableOnly: true,
  help: 'Whether property tax mail goes to an address outside Alaska. That is where the bill goes, not proof of where the owner lives.',
  empty: "No parcel is linked, so the owner's mailing address isn't known.",
});
const parcelUnits = 'Dwellings on the parcel, as the Muni counts them for property tax. A condo unit is its own parcel with one. So is a house in a development where the Muni gives every house the count of the whole. Recent construction may be missing.';
const noUnits = "The Muni's records count none here: vacant land, a business, or construction not recorded yet.";
const noParcel = 'No parcel is linked: the registration names none, or there is no registration on file.';

const room: Column = {
  key: 'room', label: 'Room', kind: 'text',
  help: 'The room of the dwelling it is for, from the unit in its registered address or an AI reviewer.',
  empty: 'It is not known to be for a single room.',
};

/** Why an estimate for the last full month is missing or zero, from the listing's row. */
const noEstimate = (row: Record<string, unknown>): string => {
  if (row.calendar_nights == null) {
    return row.is_active
      ? 'Its calendar was not recorded in the last full month. It is probably a newer listing.'
      : 'Its calendar was not recorded in the last full month, because the listing was already off Airbnb.';
  }
  if (row.nights_offered === 0) return 'No night of the last full month was open or looked booked: the host seems to have closed the whole month.';
  return 'No asking price was recorded for the listing, because no stay could be priced.';
};
const noBooking = (row: Record<string, unknown>): string =>
  row.nights_offered === 0 ? noEstimate(row) : `None of the ${String(row.nights_offered)} nights it offered in the last full month looked booked.`;

/** What a listing, or a dwelling through its listings, earns. */
const EARNINGS: Column[] = [
  { group: 'earnings', estimated: true, key: 'occupancy', label: 'Occupancy', kind: 'int', suffix: '%', width: 130, help: 'Estimated share of the nights offered in the last full month that were booked. Airbnb shows that a night is closed, not whether a guest booked it.', empty: noEstimate, zero: noBooking },
  { group: 'earnings', key: 'nightly_price', label: 'Price per night', kind: 'money', width: 140, help: 'The asking price Airbnb showed for open stays in the last full month, before cleaning fees and taxes: the middle one of those we recorded. It is not estimated, but guests may have paid a different price.', empty: (row) => (row.calendar_nights == null ? noEstimate(row) : 'No asking price was recorded, because no stay could be priced.') },
  { group: 'earnings', estimated: true, key: 'revenue', label: 'Earnings last month', kind: 'money', width: 180, help: "Estimated earnings in the last full month: the nights estimated to be booked, times the price per night. Before costs and Airbnb's fees.", empty: noEstimate, zero: noBooking },
];
/** Whether a dwelling has a listing of it alone. What a listing of several dwellings earns is not any one's. */
const hasListing = (row: Record<string, unknown>) => Number(row.listings_of_it_alone) > 0;
const OF_DWELLING = ' Of several listings of the whole dwelling, the one that earned most counts; listings of its rooms are added up. Listings of it together with other dwellings are left out.';
const noListing = (row: Record<string, unknown>) =>
  Array.isArray(row.listing_ids) && row.listing_ids.length > 0
    ? 'It is listed only together with other dwellings, and what that earns is not split between them.'
    : 'No active Airbnb listing was traced to it.';
/** The same for a dwelling. */
const DWELLING_EARNINGS: Column[] = EARNINGS.map((c) => {
  const { empty } = c;
  return { ...c, help: c.help + OF_DWELLING, appliesTo: hasListing, empty: (row) => (!hasListing(row) ? noListing(row) : typeof empty === 'function' ? empty({ ...row, is_active: true }) : (empty ?? '')) };
});

/** What a dwelling listed whole was used for, on all of its nights. */
const notListedWhole = 'No active Airbnb listing rents out the whole of it.';
const DWELLING_USE: Column[] = [
  { group: 'earnings', estimated: true, key: 'guest_share', label: 'Nights with guests', kind: 'int', suffix: '%', width: 150, appliesTo: (row) => row.use_nights != null, help: 'Estimated share of all its past nights on record, up to a year, that Airbnb guests booked through any listing of the whole dwelling. Unlike occupancy, nights the host closed count too.', empty: notListedWhole, zero: 'No night on record looked booked.' },
  { group: 'earnings', estimated: true, key: 'unsold_share', label: 'Nights unsold', kind: 'int', suffix: '%', width: 140, appliesTo: (row) => row.use_nights != null, help: 'Estimated share of all its past nights on record that were on offer on Airbnb with no booking. Probably nobody slept there, unless guests booked another way.', empty: notListedWhole, zero: 'Every night it offered looked booked, or it offered none.' },
  { group: 'earnings', estimated: true, key: 'closed_share', label: 'Nights closed', kind: 'int', suffix: '%', width: 140, appliesTo: (row) => row.use_nights != null, help: 'Estimated share of all its past nights on record that the host closed on every listing. The owner, a long-term tenant, guests from another site or nobody may have slept there; Airbnb does not say.', empty: notListedWhole, zero: 'The host closed no night on record.' },
  { group: 'earnings', estimated: true, key: 'dwelling_frehm', label: 'Mainly a short-term rental (FREHM)', kind: 'tag', width: 180, ...FREHM, appliesTo: (row) => row.use_nights != null, help: 'Yes if, over its past nights on record, it had guests on about a quarter of them and was open to guests or booked on at least half. This is the FREH test researchers use for listings, applied to the dwelling, so one listed twice counts once.', empty: notListedWhole },
];

const COARSE = 'Shown as the community council in Anchorage and as the city elsewhere or for a post office box, never as an address.';

/** What people and companies are to each other: for a company or trust, who is behind it, then for anyone, what they are behind. */
const ROLES: Column[] = [
  { key: 'owner_ids', label: 'Owned by', notes: 'owner_notes', kind: 'links', to: 'person_or_org', width: 260, help: "Who owns a share of the company: the members, shareholders, partners and owners that a company filing names. In an LLC, 'member' means owner.", empty: (row) => (row.kind === 'company' ? 'No filing we found names its owners.' : 'Only a company has owners.') },
  { key: 'trustee_ids', label: 'Trustee', notes: 'trustee_notes', kind: 'links', to: 'person_or_org', width: 220, help: "Who holds the trust's property for it: the people the Muni's records name as its trustees, or whose name the trust carries.", empty: (row) => (row.kind === 'trust' ? 'No record names its trustees.' : 'Only a trust has trustees.') },
  { key: 'manager_ids', label: 'Manager', notes: 'manager_notes', kind: 'links', to: 'person_or_org', width: 220, help: 'Who runs it without a known share in it: a manager, officer or director in its filing, or a company that manages for it.', empty: 'No manager who is not also an owner is known.' },
  { key: 'owner_of_ids', label: 'Companies owned', notes: 'owner_of_notes', kind: 'links', to: 'person_or_org', width: 220, closed: true, help: 'Companies whose filing names it as a member, shareholder, partner or owner. What they own is listed under them, not here.', empty: 'No company filing matched to it names it as an owner.' },
  { key: 'trustee_of_ids', label: 'Trustee of', notes: 'trustee_of_notes', kind: 'links', to: 'person_or_org', width: 220, closed: true, help: 'Trusts it is a trustee of, or that carry its name. What they own is listed under them, not here.', empty: 'It is not known to be a trustee.' },
  { key: 'manager_of_ids', label: 'Manager of', notes: 'manager_of_notes', kind: 'links', to: 'person_or_org', width: 220, closed: true, help: 'Companies and trusts it runs without a known share in them.', empty: 'It is not known to manage a company it does not own.' },
  { key: 'connected_ids', label: 'Possibly connected', notes: 'connected_notes', kind: 'links', to: 'person_or_org', width: 220, closed: true, help: 'People, companies and trusts that share something with it, mostly a mailing address, while no document says what one is to the other. It can be a spouse, a tenant, an accountant or nothing.', empty: 'None is known.' },
];

/** Why a host known only as a co-host lacks what comes from a host's account. */
const ONLY_COHOSTS = 'It only co-hosts, and Airbnb gives just the name of a co-host.';

const noOfficials = (row: Record<string, unknown>): string =>
  row.owner_name ? "The owner of record is not a company in the State's filings under that name, or its filing names nobody. The State's list leaves out dissolved companies." : "The Muni's records name no owner.";

/** The fields of people and of companies. */
const PERSON_OR_ORG_COLUMNS: Column[] = [
  { key: 'label', label: 'Name', kind: 'text', width: 220, help: 'The name an AI reviewer gave it, or the one the State has. The sources may spell it several ways.' },
  { key: 'kind', label: 'Kind', kind: 'tag', tableOnly: true, width: 120, ...PERSON_OR_ORG_KIND, help: 'A company or a trust.' },
  ...ROLES,
  { group: 'locations', key: 'primary_residence_in', label: 'Primary residence', kind: 'tags', width: 170, none: 'None claimed', appliesTo: (row) => row.kind !== 'company', help: `Where they own a dwelling and claim the Muni's property tax exemption for a primary residence. Shown as the community council, and withheld for someone whose address the voter list keeps confidential.`, empty: (row) => (Array.isArray(row.parcel_ids) && row.parcel_ids.length ? 'No parcel matched to them has the exemption. An owner who lives there may never have applied.' : 'No parcel in the Muni is matched to them as owner, so there is none to claim it on.') },
  { group: 'locations', key: 'votes_in', label: 'Registered to vote in', kind: 'tag', width: 170, help: `Where the State's voter list says the person lives. A voter declares it as their home. ${COARSE} Someone who keeps their address confidential has only the State House district.`, empty: (row) => (row.residence_confidential ? 'The voter list keeps this address confidential.' : 'Not matched to a voter in Alaska. They may live elsewhere, not be registered, or share a name with others.') },
  { group: 'locations', key: 'voter_mail_in', label: 'Voter mail goes to', kind: 'tag', width: 160, help: `The mailing address on the State's voter list. ${COARSE}`, empty: (row) => (row.residence_confidential ? 'Left out, because the voter list keeps their home address confidential.' : 'Not matched to a voter in Alaska.') },
  { group: 'locations', key: 'owner_mail_in', label: 'Tax bills go to', kind: 'tags', width: 170, help: `Where the Muni sends the property tax bills of their parcels. It can be a home, an office or a manager. ${COARSE}`, empty: 'No parcel is matched to them as owner.' },
  { group: 'locations', key: 'office_in', label: 'Business is at', kind: 'tags', width: 170, help: `The physical address on their State business licenses: an office, a home or the business itself. ${COARSE}`, empty: 'No State business license is matched to them.' },
  { group: 'locations', key: 'license_mail_in', label: 'Business mail goes to', kind: 'tags', width: 170, help: `The mailing address on their State business licenses. ${COARSE}`, empty: 'No State business license is matched to them.' },
  { key: 'dwellings', label: 'STR dwellings', kind: 'int', width: 130, tableOnly: true, help: 'Dwellings that are short-term rentals and that they own, registered, host or co-host, each counted once.', zero: 'They are tied to no dwelling that is a short-term rental now.' },
  { key: 'owned_dwelling_ids', label: 'Dwellings owned', kind: 'links', to: 'dwelling', width: 230, help: 'Dwellings on parcels whose owner of record is matched to them, rented short-term or not. In a building of several, only those a registration or listing tells apart.', empty: 'No dwelling is known on a parcel matched to them as owner. They may own others under names not matched yet.' },
  { key: 'hosted_dwelling_ids', label: 'Dwellings hosted', kind: 'links', to: 'dwelling', width: 230, help: 'Dwellings that an active Airbnb listing rents out, alone or together with others, and whose host or co-host is matched to them. Someone else may own the dwelling.', empty: (row) => (Array.isArray(row.host_ids) && row.host_ids.length ? 'Their hosts have no active listing traced to a dwelling.' : 'No host is matched to them.') },
  { key: 'owned_listing_ids', label: 'Listings owned', kind: 'links', to: 'listing', width: 230, help: 'Active Airbnb listings that rent out a dwelling they own, alone or together with others, whoever runs them.', empty: 'No active Airbnb listing was traced to a dwelling they are known to own.' },
  { key: 'hosted_listing_ids', label: 'Listings hosted', kind: 'links', to: 'listing', width: 230, help: 'Active Airbnb listings whose host or co-host is matched to them, whoever owns the dwelling.', empty: (row) => (Array.isArray(row.host_ids) && row.host_ids.length ? 'Their hosts have no active listing in the Muni.' : 'No host is matched to them.') },
  { key: 'registration_ids', label: 'Registrations', kind: 'links', to: 'registration', width: 200, help: 'Short-term rental registrations made under their name.', empty: 'No registration was made under a name matched to them.' },
  { key: 'host_ids', label: 'Hosts', kind: 'links', to: 'host', width: 190, closed: true, help: 'The hosts matched to them: the Airbnb accounts they run, as host or co-host.', empty: 'No host is matched to them. Many hosts give only a first name, which is too little to match.' },
  { key: 'parcel_ids', label: 'Parcels owned', kind: 'links', to: 'parcel', width: 230, help: 'Parcels whose owner of record is matched to them.', empty: 'No parcel is matched to them as owner. They may own some under names not matched yet.' },
  { key: 'voter_ids', label: 'Voter record', kind: 'links', to: 'voter', width: 200, closed: true, help: "Where they appear on the State's voter list, matched mostly by name and address.", empty: 'Not matched to a voter in Alaska. They may live elsewhere, not be registered, or share a name with others.' },
  { key: 'filing_ids', label: 'State filing', kind: 'links', to: 'filing', width: 220, closed: true, help: "The company's filing with the State, which names its members, managers and officers.", empty: (row) => (row.kind === 'company' ? "No company of this name is in the State's download, which leaves out dissolved companies." : 'Only companies file with the State.') },
  mailOutside('mail_outside_alaska', 'Mail outside AK'),
];
/** Those only a company or trust can have, and only a person. */
const COMPANY_ONLY = new Set(['kind', 'owner_ids', 'trustee_ids', 'manager_ids', 'filing_ids']);
const PERSON_ONLY = new Set(['votes_in', 'voter_mail_in', 'voter_ids', 'trustee_of_ids']);
const reviewerNote: Column = { key: 'note', label: 'Note', kind: 'text', help: 'A note from the AI reviewer.', empty: 'The reviewer left no note.' };

export const RECORDS: Record<RecordType, RecordTypeInfo> = {
  parcel: {
    type: 'parcel',
    plural: 'parcels',
    title: 'Parcels',
    singular: 'Parcel',
    defaultSort: { key: 'living_units', desc: true },
    external: (id) => ({ label: "See it on the Muni's site", href: `https://property.muni.org/Datalets/Datalet.aspx?mode=&UseSearch=no&pin=${encodeURIComponent(id)}` }),
    columns: [
      { key: 'label', label: 'Address', kind: 'text', width: 210, address: true, help: "The site address in the Muni's parcel records. Vacant land often has none, and then the parcel id is shown." },
      owner,
      { key: 'parcel_type', label: 'Type', kind: 'tag', width: 130, ...PARCEL_TYPE, help: "The Muni's appraisal grouping. Each condo unit is a parcel of its own; an apartment building is one parcel. See Land use for finer detail." },
      { key: 'living_units', label: 'Living units', kind: 'int', width: 120, help: parcelUnits, empty: noUnits, zero: noUnits },
      { key: 'appraised_total_value', label: 'Appraised value', kind: 'money', width: 130, help: "The Muni's appraised value of land and buildings together. Made for property tax: it can trail the market, and it is not a sale price.", empty: "The Muni's records give no value.", zero: 'The Muni puts no value on it. This is common for land a government or utility owns, or that several condos share.' },
      { key: 'dwelling_ids', label: 'Dwellings', kind: 'links', to: 'dwelling', width: 230, help: 'The dwellings on the parcel that can be told apart. Where the Muni counts several living units, those are the ones registered or listed as short-term rentals.', empty: (row) => (Number(row.living_units ?? 0) > 1 ? `The Muni counts ${String(row.living_units)} living units here, and no registration or listing tells them apart.` : 'No dwelling is known here.') },
      { key: 'registration_ids', label: 'Registrations', kind: 'links', to: 'registration', width: 200, help: 'Short-term rental registrations, active or not, whose license names this parcel.', empty: 'No short-term rental registration names this parcel.' },
      council,
      { key: 'land_use', label: 'Land use', kind: 'text', width: 190, help: "The Muni's detailed use code, such as Residential 2 Family. It describes the building, not who lives there or how it is rented.", empty: "The Muni's records give no land use." },
      { key: 'owner_lives_there', label: 'Owner lives here?', kind: 'tag', width: 170, ...LIVES_HERE, help: "Whether an owner is registered to vote here or claims the Muni's property tax exemption for a primary residence, or every owner we know of votes at another address. It is the owner's word. Someone who lives here may never have applied, and with several owners the claim can be one owner's.", empty: 'Left out for a company, for land with no dwelling on it, and for an owner whose address the voter list keeps confidential.' },
      { ...exemption, tableOnly: true },
      { ...ownerName, tableOnly: true },
      { key: 'owner_officials', label: 'Behind the owner', kind: 'tags', tableOnly: true, width: 230, help: "For a parcel a company owns: the members, managers, officers and partners in the company's filing with the State, and those of its parent companies. A manager or officer runs the company and may own none of it.", empty: noOfficials },
      { key: 'owner_state', label: 'Owner state', kind: 'tag', width: 120, tableOnly: true, help: 'The state on the mailing address for property tax bills, as typed in the records, so it includes some misspellings and foreign codes.', empty: "The Muni's records give no state for the owner's mail, as with some addresses abroad." },
      { key: 'zoning_district', label: 'Zoning', kind: 'tag', width: 110, help: "The zoning district's code, such as R1. Codes starting CE apply in Chugiak and Eagle River; those starting G, in Girdwood.", empty: "The Muni's records give no zoning." },
      { key: 'filing_ids', label: 'State filing', kind: 'links', to: 'filing', width: 360, help: "The State filing of the company that owns the parcel: the one company whose legal name is the owner's.", empty: "The owner's name is not that of one company in the State's download." },
      { key: 'listed_whole', label: 'Listed whole', kind: 'int', width: 120, tableOnly: true, help: 'How many of its dwellings are on Airbnb whole now, not by the room.', zero: 'No dwelling here is known to be on Airbnb whole now.' },
    ],
    details: [
      { key: 'id', label: 'Parcel id', kind: 'text', help: "The Muni's 11-digit parcel id." },
      { key: 'owner_city', label: 'Tax bills go to', kind: 'text', address: true, help: 'The city the Muni sends the property tax bill to. The street address is left out here.', empty: "The Muni's records give none." },
      { key: 'exemption_types_all', label: 'Exemptions', kind: 'text', help: 'Every property tax exemption on the parcel, as the Muni names them.', empty: 'The parcel has no property tax exemption.' },
    ],
  },
  dwelling: {
    type: 'dwelling',
    plural: 'dwellings',
    title: 'Dwellings',
    singular: 'Dwelling',
    defaultSort: { key: 'label', desc: false },
    columns: [
      { key: 'label', label: 'Address', kind: 'text', width: 230, address: true, help: "From the parcel, the registration, or an AI reviewer. A dwelling known only from an Airbnb listing has no address, and is called by the listing's name. Some have only the building's address: nothing says which unit they are." },
      { key: 'dwelling_type', label: 'Dwelling type', kind: 'tag', width: 170, ...DWELLING_TYPE, help: "What the Muni says the land is used for, for property tax: a single-family house, a condo, or one of the dwellings in a duplex or apartment building. A condo is a way of owning, so it can be a flat, a townhouse or a detached house.", empty: 'No parcel is linked, or the Muni records its use as something other than a type of dwelling.' },
      { key: 'owner_lives_there', label: 'Owner lives here?', kind: 'tag', width: 190, ...LIVES_IN, help: "Whether an owner is registered to vote here or claims the Muni's property tax exemption for a primary residence, or every owner we know of votes at another address. It is the owner's word, and some who live there never apply. The exemption is for the whole parcel, so where it has several dwellings it does not say which one the owner lives in.", empty: 'A company owns it, or an owner has asked the State to keep their address private.' },
      { key: 'bedrooms', label: 'Bedrooms', kind: 'int', width: 110, appliesTo: (row) => row.bedrooms != null, help: 'As its Airbnb listing states. Known only for dwellings listed whole.', empty: 'Bedrooms come from an Airbnb listing of the whole dwelling, and it has none.', zero: 'A studio.' },
      { key: 'str_status', label: 'STR status', kind: 'tag', width: 150, ...STR_STATUS, help: 'Whether the dwelling is a short-term rental now: listed on Airbnb whole, listed by the room, or registered with no active Airbnb listing. It can still be one that is on another site or that could not be traced.' },
      owner,
      { key: 'listing_ids', label: 'Listings', kind: 'links', to: 'listing', width: 230, help: 'Active Airbnb listings of this dwelling, of rooms in it, or of it together with others, such as a whole triplex. One dwelling can have several, for example from two managers.', empty: (row) => (row.str_status === 'registered' ? 'It is registered as a short-term rental, but no active Airbnb listing shows its id. It may be listed on another site, or not rented now.' : 'No active Airbnb listing was traced to it.') },
      { key: 'registration_ids', label: 'Registrations', kind: 'links', to: 'registration', width: 200, help: 'Short-term rental registrations at this dwelling, active or not.', empty: 'No short-term rental registration was found at its address.' },
      { key: 'host_ids', label: 'Hosts', kind: 'links', to: 'host', width: 320, help: 'The Airbnb accounts its listings run from. Often a property manager rather than the owner.', empty: 'It has no active Airbnb listing, so no host.' },
      ...DWELLING_EARNINGS, ...DWELLING_USE,
      council,
      { key: 'hosted_by', label: 'Hosted by', kind: 'links', to: 'person_or_org', width: 320, help: 'The people, companies and trusts an AI reviewer matched the Airbnb host and co-hosts to.', empty: (row) => (Array.isArray(row.host_ids) && row.host_ids.length ? 'No reviewer has matched its Airbnb host or a co-host to a person, company or trust yet.' : 'It has no active Airbnb listing, so no host.') },
      { key: 'registered_by', label: 'Registrant', kind: 'links', to: 'person_or_org', width: 200, help: 'The person, company or trust the name on the registration is matched to.', empty: (row) => (Array.isArray(row.registration_ids) && row.registration_ids.length ? 'The name on its registration is not matched to a person, company or trust yet.' : 'It has no registration, so no registrant.') },
      { key: 'parcel_id', label: 'Parcel', kind: 'link', to: 'parcel', width: 190, help: 'The parcel the dwelling is on.', empty: noParcel },
      { ...exemption, tableOnly: true },
      { ...ownerName, tableOnly: true },
      mailOutside('owner_mail_outside_alaska', 'Owner mail outside AK'),
      { key: 'parcel_living_units', label: 'Living units on parcel', kind: 'int', tableOnly: true, width: 150, help: parcelUnits, empty: 'No parcel is linked, or the Muni gives no count for it.', zero: noUnits },
    ],
    details: [
      { key: 'note', label: 'Note', kind: 'text', help: 'A note from the AI reviewer.', empty: 'No reviewer has left a note.' },
    ],
  },
  listing: {
    type: 'listing',
    plural: 'listings',
    title: 'Listings',
    singular: 'Airbnb listing',
    defaultSort: { key: 'last_seen_date', desc: true },
    external: (_, row) => (row.url ? { label: 'Open on Airbnb', href: String(row.url) } : null),
    columns: [
      { key: 'label', label: 'Name', kind: 'text', width: 260, help: "The listing's title on Airbnb, written by the host." },
      { key: 'host_id', label: 'Host', kind: 'link', to: 'host', searchNames: true, width: 320, help: 'The Airbnb account the listing runs from. Often a property manager rather than the owner.', empty: 'Airbnb did not show the host when the listing was read.' },
      { key: 'cohost_ids', label: 'Co-hosts', kind: 'links', to: 'host', searchNames: true, width: 320, help: 'Others who manage the listing along with the host, such as a property manager, a partner or the owner. Airbnb gives only a first name or a business name.', empty: (row) => (row.cohosts_read ? 'The listing names no co-host.' : 'The listing has not been read since we began recording co-hosts.') },
      { key: 'dwelling_ids', label: 'Dwellings', kind: 'links', to: 'dwelling', width: 220, help: 'What the listing rents out: usually one dwelling or a room in it, or several dwellings together, such as a whole triplex. Found mainly through its registration id.', empty: (row) => (row.registration === 'Hotel or hostel' ? 'The listing is in a hotel, hostel or similar lodging, which is not a dwelling.' : row.is_active ? 'It could not be traced to a dwelling, or is not in one, such as an RV, a tent or a room at an inn.' : 'Only active listings are traced to a dwelling.') },
      owner,
      { estimated: true, key: 'status', label: 'Status', kind: 'tag', width: 150, ...LISTING_STATUS, help: 'What its last 90 nights show: guests, open nights nobody booked, or mostly nights its host closed. A listing closed by its host may be seasonal, lived in or rented long-term. One that is abandoned drops out of Airbnb search, and so is not active here.', empty: 'It is no longer on Airbnb.' },
      ...EARNINGS,
      { key: 'listing_kind', label: 'Type', kind: 'tag', width: 130, ...LISTING_KIND, help: 'What the guest gets: an entire home or a room in one, as the host chose on Airbnb, or a place in a hotel, inn, hostel or similar lodging.' },
      { key: 'bedrooms', label: 'Bedrooms', kind: 'tag', width: 130, ...BEDROOMS, help: 'As the host states on Airbnb.', empty: 'The listing does not say, which is common for a single room.' },
      { key: 'registration', label: 'Registration', kind: 'tag', width: 160, ...REGISTRATION, help: 'Whether the registration id on the listing is on file with the Muni and active. "Registration not on file" may be a typo, a new registration or one the Muni does not publish, not proof of an unregistered rental. "Registered, but not shown" means we found an active registration for the place that the listing leaves out. "Hotel or hostel" lodging generally does not register.' },
      { key: 'registration_id', label: 'Registration shown', kind: 'link', to: 'registration', width: 170, help: 'The registration id the host typed on the listing. The address and owner come from it, unless an AI reviewer found that it is for another dwelling.', empty: (row) => (row.registration === 'Hotel or hostel' ? 'The listing is in a hotel, hostel or similar lodging, which generally does not register.' : row.claims_exempt ? 'The listing says it is exempt from registration, so it shows no id.' : 'The listing shows no registration id.') },
      { key: 'matched_registration_id', label: 'Registration not shown', kind: 'link', to: 'registration', width: 180, help: 'A registration that covers this place, though the listing does not show its id. A person or an AI found it by comparing the place, names and titles, and it could be wrong.', empty: 'The listing shows its registration, or nobody has found one for it.' },
      { ...council, help: 'From the registered address.', empty: 'The council comes from the registered address, and no registration on file is known for the listing.' },
      { key: 'is_active', label: 'Active', kind: 'bool', width: 110, help: 'Whether the latest daily search found it. A listing the host has paused or removed becomes inactive.' },
      { key: 'host_listings', label: "Host's listings", kind: 'int', width: 130, tableOnly: true, help: 'Active listings in the Muni that its host has as host or co-host, or a co-host of it has if that is more. Listings elsewhere are not counted.', zero: 'Neither its host nor a co-host has an active listing in the Muni now.' },
      { ...ownerName, tableOnly: true, empty: "The owner is known only for a listing whose registration is on file and names a parcel." },
      { key: 'owner_kind', label: 'Owner type', kind: 'tag', width: 120, ...OWNER_KIND, tableOnly: true, help: "Read from the owner's name, such as one ending in LLC, so a few are wrong. Unknown when the listing can't be traced to a parcel." },
      { key: 'owner_mailing', label: "Owner's mail goes to", kind: 'tag', width: 170, ...OWNER_MAILING, tableOnly: true, help: "Where the Muni sends the parcel's property tax bill. Not proof of where the owner lives." },
      { key: 'owner_lives_there', label: 'Owner lives there?', kind: 'tag', width: 180, ...LIVES_THERE, tableOnly: true, help: 'Whether an owner is registered to vote there or claims the homeowner exemption, or every owner we know of votes at another address.' },
      { group: 'freshness', key: 'first_seen_date', label: 'First seen', kind: 'date', width: 130, help: 'The first daily search that found it. Listings from before the searches began all share the earliest dates.' },
      { group: 'freshness', key: 'last_seen_date', label: 'Last seen', kind: 'date', width: 130, help: 'The latest daily search that found it.' },
      { key: 'url', label: 'Airbnb', kind: 'url', width: 90, tableOnly: true, help: 'The listing on Airbnb. The page is gone if the host removed it.' },
    ],
    details: [
      room,
      { key: 'guest_capacity', label: 'Sleeps', kind: 'int', help: 'The most guests the host accepts.', empty: 'The listing does not say.' },
      { key: 'beds', label: 'Beds', kind: 'int', help: 'As the host states on Airbnb.', empty: 'The listing does not say.', zero: 'The host put zero.' },
      { key: 'bathrooms', label: 'Bathrooms', kind: 'text', help: 'As the host states on Airbnb.', empty: 'The listing does not say.' },
      { key: 'building_type', label: 'Building', kind: 'text', address: true, help: 'The kind of building, as the host chose on Airbnb.', empty: 'The listing does not say.' },
    ],
  },
  registration: {
    type: 'registration',
    plural: 'registrations',
    title: 'Registrations',
    singular: 'Short-term rental registration',
    defaultSort: { key: 'id', desc: true },
    external: (_, row) => (row.status_url ? { label: "Open the Muni's license page", href: String(row.status_url) } : null),
    columns: [
      { key: 'id', label: 'Registration id', kind: 'text', width: 130, help: 'The id the Muni issues and hosts must show on their listings.' },
      { key: 'label', label: 'Registered address', kind: 'text', width: 280, address: true, help: "From the license page: either the address in the Muni's parcel records or what the registrant typed." },
      { key: 'registered_by', label: 'Registrant', kind: 'links', to: 'person_or_org', width: 320, unlinked: { name: 'business_name' }, help: 'Who registered it. A solid outline is a person or company matched to the business name; a company or trust holds the people behind it. A dashed outline is the name as the registration gives it.', empty: (row) => (row.business_name ? 'The name is as the registration gives it. Nobody has matched it to a person, company or trust yet.' : 'The registration gives no name.') },
      { key: 'listing_ids', label: 'Listings', kind: 'links', to: 'listing', width: 230, help: 'Airbnb listings, active or not, that show this id, or that were matched to it though they do not show it.', empty: 'No Airbnb listing shows this id, and none has been matched to it. The place may be listed on another site, or not rented.' },
      { key: 'dwelling_ids', label: 'Dwelling', kind: 'links', to: 'dwelling', width: 220, help: 'The dwelling at the registered address.', empty: 'The registered address could not be matched to a dwelling.' },
      { key: 'parcel_id', label: 'Parcel', kind: 'link', to: 'parcel', width: 190, help: 'The parcel the license names.', empty: 'The license names no parcel, or several.' },
      { key: 'status', label: 'Status', kind: 'tag', width: 120, ...REGISTRATION_STATUS, help: "The license's status on the Muni's portal.", empty: "The Muni's portal shows no license page for it." },
      council,
      { key: 'issued_date', label: 'Issued', kind: 'date', width: 130, help: 'When the Muni issued the license.', empty: "The Muni's records give no date." },
      { key: 'expires_date', label: 'Expires', kind: 'date', width: 130, help: 'When the license expires unless renewed.', empty: "The Muni's records give no date." },
      { key: 'is_active', label: 'Active', kind: 'bool', width: 110, help: "Whether the license is active and has not expired. Some registrations known only from the Muni's older map are kept as inactive." },
      { key: 'business_name', label: 'Business name', kind: 'text', tableOnly: true, width: 200, help: 'As the registrant typed it. One business can be spelled several ways.', empty: 'The registrant left it blank.' },
    ],
    details: [
      room,
      { key: 'submitted_date', label: 'Submitted', kind: 'date', help: 'When the application was submitted.', empty: "Known only for registrations on the Muni's older map." },
    ],
  },
  host: {
    type: 'host',
    plural: 'hosts',
    title: 'Hosts',
    singular: 'Airbnb host',
    defaultSort: { key: 'active_listings', desc: true },
    // The id of someone who only co-hosts is their profile's.
    external: (id) => ({ label: 'Open profile on Airbnb', href: `https://www.airbnb.com/users/${id.startsWith('profile') ? 'profile' : 'show'}/${encodeURIComponent(id.replace('profile', ''))}` }),
    columns: [
      { key: 'label', label: 'Name', kind: 'text', width: 200, help: 'The name on the Airbnb profile, often a first name or a company. Different hosts can share a name.' },
      { key: 'hosted_by', label: 'Person, company or trust', kind: 'links', to: 'person_or_org', width: 320, help: 'Who an AI reviewer matched the host to.', empty: 'No reviewer has matched this host to a person, company or trust yet. A host often gives only a first name.' },
      { key: 'active_listings', label: 'Active listings', kind: 'int', width: 130, tableOnly: true, help: 'Active listings in the Muni that it hosts or co-hosts. Listings elsewhere are not counted.', zero: 'None of its listings in the Muni was found in the latest daily search.' },
      { key: 'listing_ids', label: 'Listings', kind: 'links', to: 'listing', width: 260, help: "The host's listings in the Muni, active ones first.", empty: (row) => (row.only_cohosts ? 'It is not the host of any listing we have read, only a co-host.' : 'No listing now names this host. It may have been handed to another account.') },
      { key: 'cohosted_listing_ids', label: 'Co-hosted listings', kind: 'links', to: 'listing', width: 230, help: 'Listings in the Muni that another account hosts and this one helps run, active ones first.', empty: 'No listing we have read names this host as a co-host.' },
      { key: 'dwelling_ids', label: 'Dwellings', kind: 'links', to: 'dwelling', width: 260, help: "The dwellings rented out by the active listings it hosts or co-hosts, alone or together with others.", empty: 'The host has no active listing traced to a dwelling.' },
      { key: 'hosting_started_year', label: 'Hosting since', kind: 'year', width: 130, help: 'The year on the Airbnb profile, which may have begun with a listing somewhere else.', empty: (row) => (row.only_cohosts ? ONLY_COHOSTS : 'The Airbnb profile did not say when it was read.') },
      { key: 'only_cohosts', label: 'Only co-hosts', kind: 'bool', width: 130, tableOnly: true, help: 'Whether it is a co-host of listings in the Muni and the host of none we have read.' },
      { key: 'is_active', label: 'Active', kind: 'bool', width: 110, help: 'Whether the host has a listing in the Muni that the latest daily search found.' },
    ],
    details: [
      { key: 'about', label: 'About', kind: 'text', help: "The host's own description on Airbnb.", empty: (row) => (row.only_cohosts ? ONLY_COHOSTS : 'The host wrote nothing on Airbnb.') },
      { group: 'freshness', key: 'first_seen_date', label: 'First seen', kind: 'date', help: 'The first daily search that found a listing they host.', empty: ONLY_COHOSTS },
      { group: 'freshness', key: 'last_seen_date', label: 'Last seen', kind: 'date', help: 'The latest daily search that found one.', empty: ONLY_COHOSTS },
    ],
  },
  person: {
    type: 'person',
    plural: 'people',
    title: 'People',
    singular: 'Person',
    defaultSort: { key: 'dwellings', desc: true },
    columns: PERSON_OR_ORG_COLUMNS.filter((c) => !COMPANY_ONLY.has(c.key)),
    details: [reviewerNote],
  },
  company: {
    type: 'company',
    plural: 'companies',
    title: 'Companies and trusts',
    singular: 'Company or trust',
    defaultSort: { key: 'dwellings', desc: true },
    columns: PERSON_OR_ORG_COLUMNS.filter((c) => !PERSON_ONLY.has(c.key)),
    details: [reviewerNote],
  },
  filing: {
    type: 'filing',
    plural: 'filings',
    title: 'State filings',
    singular: 'State filing',
    defaultSort: { key: 'label', desc: false },
    external: () => ({ label: 'Look it up with the State', href: STATE_SEARCH.entities }),
    columns: [
      { key: 'label', label: 'Company', kind: 'text', width: 260, help: 'The legal name on the filing. No two companies in Alaska can have the same one.' },
      { key: 'id', label: 'Entity number', kind: 'text', width: 130, help: "The State's number for the company. Type it into the State's search to see the original filing and its documents." },
      { key: 'linked_ids', label: 'Company here', kind: 'links', to: 'person_or_org', width: 260, help: 'The company this filing was matched to by name.', empty: 'This company has no record here yet.' },
      { key: 'official_ids', label: 'People matched', kind: 'links', to: 'person_or_org', width: 260, help: 'The people and companies matched to names on the filing.', empty: 'No name on it is matched to a person, company or trust yet.' },
      { key: 'officials', label: 'Names on it', kind: 'tags', tableOnly: true, width: 260, help: 'Everyone the filing names, the registered agent last.', empty: 'The filing names nobody.' },
      { key: 'parcel_ids', label: 'Parcels owned', kind: 'links', to: 'parcel', width: 230, help: 'Parcels whose owner of record has the name on the filing.', empty: 'No parcel has this name as its owner of record.' },
      { key: 'status', label: 'Status', kind: 'tag', width: 140, ...FILING_STATUS, help: "Whether the company is up to date with its reports to the State. The State's download leaves out dissolved companies." },
      { key: 'entity_type', label: 'Type', kind: 'tag', width: 190, help: 'The kind of company.' },
      { key: 'formed_date', label: 'Formed', kind: 'date', width: 120, help: 'When it was formed or registered in Alaska.', empty: 'The filing gives no date.' },
      { key: 'home_state', label: 'Home state', kind: 'tag', width: 130, help: 'The state whose law it was formed under.', empty: 'The filing gives none.' },
      { key: 'physical_address', label: 'Physical address', kind: 'text', width: 280, address: true, help: 'As the company filed it with the State. For a small company it is often the home of an owner, or its registered agent.', empty: 'The filing gives none.' },
      { key: 'mailing_address', label: 'Mailing address', kind: 'text', width: 280, address: true, help: 'As the company filed it with the State.', empty: 'The filing gives none.' },
    ],
    details: [
      { group: 'freshness', key: 'read_date', label: 'Read from the State', kind: 'date', help: "The date of the State's download the filing is from." },
    ],
  },
  voter: {
    type: 'voter',
    plural: 'voters',
    title: 'Voter records',
    singular: 'Voter record',
    defaultSort: { key: 'label', desc: false },
    columns: [
      { key: 'label', label: 'Name on the list', kind: 'text', width: 240, help: "As the State's voter list spells it." },
      { key: 'id', label: 'Ascension number', kind: 'text', width: 150, help: 'The number the Alaska Division of Elections gives each voter, in the ASCENSION column of its list.' },
      { key: 'linked_ids', label: 'Person', kind: 'links', to: 'person', width: 220, help: 'The person here who is this voter.' },
      { key: 'votes_in', label: 'Registered to vote in', kind: 'tag', width: 180, help: `Where the list says the voter lives. A voter declares it as their home. ${COARSE} A confidential address has only the State House district.`, empty: (row) => (row.residence_confidential ? 'The voter list keeps this address confidential.' : 'The address could not be placed.') },
      { key: 'voter_mail_in', label: 'Voter mail goes to', kind: 'tag', width: 170, help: `The mailing address on the list. ${COARSE}`, empty: (row) => (row.residence_confidential ? 'Left out, because the list keeps their home address confidential.' : 'The list gives none.') },
      { key: 'residence_confidential', label: 'Confidential address', kind: 'bool', width: 170, help: 'Whether the voter asked the State to keep their home address out of the list.' },
      { key: 'registration_date', label: 'Registered', kind: 'date', width: 130, help: 'The registration date on the list, which can be that of a later change and not the first time.', empty: 'The list gives no date.' },
    ],
    details: [
      { group: 'freshness', key: 'list_date', label: 'Date of the voter list', kind: 'date', help: "The date of the State's list the record is from." },
    ],
  },
};

export const BY_PLURAL = new Map(Object.values(RECORDS).map((info) => [info.plural, info]));
