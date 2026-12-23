/**
 * What each record type is, in words for a reader new to the data. The
 * meanings follow docs/TERMINOLOGY.md. Examples describe kinds of case
 * and hold no counts, which change with each update.
 */
import type { RecordType } from './types';

export interface Definition {
  /** What one record stands for. */
  about: string;
  examples: string[];
  /** Things easily taken for one, and what they are instead. */
  counterexamples: string[];
  /** How it connects to the other types. */
  related: { type: RecordType; text: string }[];
  /** What the data leaves out or gets wrong. */
  caution: string;
}

export const DEFINITIONS: Record<RecordType, Definition> = {
  parcel: {
    about: 'One property in the Muni’s tax records, with its own parcel number, appraised value and owner of record. It is usually a piece of land and the buildings on it.',
    examples: ['A house and its lot', 'An apartment building with 40 units: one parcel', 'A single condo, which has its own parcel number', 'An empty lot'],
    counterexamples: ['One apartment in a building. That is a dwelling; the whole building is the parcel.', 'All the land one person owns. Each property is its own parcel.'],
    related: [
      { type: 'dwelling', text: 'stand on a parcel: none on an empty lot, one for a house, many for an apartment building.' },
      { type: 'entity', text: 'own parcels. The owner of record owns the whole parcel, so every dwelling on it.' },
      { type: 'registration', text: 'name the parcel they are for, which is how a rental is traced to its owner.' },
    ],
    caution: 'Covers every parcel in the Muni, including offices and vacant land. Filter by living units to see only housing.',
  },
  dwelling: {
    about: 'One separate place for a household to live year-round, with its own place to sleep, cook and wash. It counts as a dwelling however it is used: lived in by its owner, rented long-term or rented to visitors.',
    examples: ['A house', 'One condo or apartment', 'A cabin or a mother-in-law apartment with its own kitchen', 'Each half of a duplex: two dwellings on one parcel'],
    counterexamples: ['A bedroom rented out in someone’s house. It is part of a dwelling.', 'A whole apartment building. That is a parcel with many dwellings.', 'A hotel room'],
    related: [
      { type: 'parcel', text: 'hold dwellings. The owner shown for a dwelling is its parcel’s owner.' },
      { type: 'listing', text: 'advertise dwellings. One dwelling can have several listings, such as one per bedroom, and one listing can cover several dwellings.' },
      { type: 'registration', text: 'permit a dwelling’s short-term rental. One dwelling can have several, or none if it isn’t rented to visitors.' },
    ],
    caution: 'Not a full count of dwellings. Where a parcel holds several, only the units named by a registration or listing appear, so most apartments are missing.',
  },
  listing: {
    about: 'One page on Airbnb that a guest can book. It is an advertisement, not a dwelling.',
    examples: ['A page renting out a whole house', 'A page renting out one bedroom in a shared house', 'A page renting out all three units of a triplex together'],
    counterexamples: ['A dwelling. The same one can be listed twice, so counting listings can overcount dwellings.', 'A rental advertised only on Vrbo or Craigslist, which this data doesn’t cover', 'A booking. One listing takes many.'],
    related: [
      { type: 'dwelling', text: 'are what listings rent out, whole or by the room.' },
      { type: 'host', text: 'run listings. Each listing has exactly one host.' },
      { type: 'registration', text: 'are shown on listings by number. Several listings can show the same one.' },
    ],
    caution: 'Airbnb hides the exact address, so a listing is linked to its dwelling mainly by the registration number it shows. Without one, its place on the map is approximate.',
  },
  registration: {
    about: 'The Muni’s permission to run a short-term rental, meaning stays under 30 days. Each has a number, such as STR20261234, that the Airbnb listing should show.',
    examples: ['One registration for a house rented out whole', 'Four registrations at one address, one for each bedroom', 'One registration for an inn that lists eight rooms'],
    counterexamples: ['A dwelling. One dwelling can have several registrations.', 'Proof that a place is being rented now. Some registrations have no Airbnb listing.', 'A permit for a long-term rental. Stays of 30 days or more need no registration.'],
    related: [
      { type: 'listing', text: 'show the registration’s number. That number is the only link between Airbnb and the Muni’s records.' },
      { type: 'dwelling', text: 'are matched to registrations by address.' },
      { type: 'parcel', text: 'are named on the registration’s license, which leads to the owner.' },
      { type: 'entity', text: 'file registrations. The registrant may be the owner, a manager or a company.' },
    ],
    caution: 'Some lodging, such as hotels and hostels, need not register, and the Muni publishes no list of it. A listing without a number is not proof of a violation.',
  },
  host: {
    about: 'One Airbnb account that runs listings in the Muni. It is whoever manages the page, who may not own the dwelling.',
    examples: ['A homeowner renting out a spare room', 'A management company running dozens of dwellings for their owners'],
    counterexamples: ['The property’s owner. A manager’s account can be the host of dwellings that other people own.', 'A person. One person can have two accounts, and a company or couple can share one.'],
    related: [
      { type: 'listing', text: 'belong to one host each. A host can have many.' },
      { type: 'dwelling', text: 'are tied to a host through the listings.' },
      { type: 'entity', text: 'are the real person or company behind the account, where a reviewer could tell.' },
    ],
    caution: 'Shows only the name on the account, often just a first name, and only listings in the Muni. Co-hosts are not recorded.',
  },
  entity: {
    about: 'One real person, company or trust that a reviewer has matched to the names found in different sources. It gathers everything under one record, however each source spells the name.',
    examples: ['An LLC written three ways in the parcel records', 'A company that is the registrant of some dwellings and the Airbnb host of others', 'Two spouses who own a house together: two people, both linked to it'],
    counterexamples: ['An Airbnb account. That is a host, which may belong to one of these.', 'A name nobody has reviewed yet. It still shows on its own record as plain text.'],
    related: [
      { type: 'parcel', text: 'are owned by people and companies.' },
      { type: 'registration', text: 'are filed by them.' },
      { type: 'host', text: 'are Airbnb accounts they run.' },
      { type: 'dwelling', text: 'are linked through any of those roles.' },
    ],
    caution: 'Covers mostly those involved in short-term rentals, not every property owner. Every match is a judgment: the magnifying glass on each linked record gives its reason.',
  },
  filing: {
    about: 'What a company has told the State of Alaska about itself: its legal name, and who its members, managers and officers are.',
    examples: ['The filing of an LLC that owns a rental, naming its two members', 'The filing of a corporation based in another state that does business here'],
    counterexamples: ['The company itself. That is a record under people and companies, which can also have parcels, registrations and Airbnb accounts.', 'A business license. The State issues those separately, and they do not say who owns a company.'],
    related: [
      { type: 'entity', text: 'are the companies that filed, and the people their filings name.' },
      { type: 'parcel', text: 'are owned by companies under the names on their filings.' },
    ],
    caution: 'Holds only filings of companies that own a parcel or are tied to a short-term rental. The State’s download leaves out dissolved companies, and members can be companies themselves.',
  },
};
