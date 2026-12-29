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
    about: 'One entry in the Muni’s property tax records, with its own parcel id, appraised value and owner of record. It is usually a piece of land and the buildings on it.',
    examples: ['A house and its lot', 'An apartment building with 40 dwellings: one parcel', 'A single condo, which has its own parcel id', 'An empty lot'],
    counterexamples: ['One apartment in a building. That is a dwelling; the whole building is the parcel.', 'All the land one person owns. Each piece is its own parcel.'],
    related: [
      { type: 'dwelling', text: 'stand on a parcel: none on an empty lot, one for a house, many for an apartment building.' },
      { type: 'person', text: 'and companies own parcels. The owner of record owns the whole parcel, so every dwelling on it.' },
      { type: 'registration', text: 'name the parcel they are for, which is how a rental is traced to its owner.' },
    ],
    caution: 'Covers every parcel in the Muni, including offices and vacant land. Filter by living units, the Muni’s count of the dwellings on each, to see only housing.',
  },
  dwelling: {
    about: 'One separate place that someone could live in long term, with its own place to sleep, cook and wash. It counts as a dwelling however it is used: lived in by its owner, rented long-term or rented to visitors.',
    examples: ['A house', 'One condo or apartment', 'A cabin or a mother-in-law apartment with its own kitchen', 'Each half of a duplex: two dwellings on one parcel'],
    counterexamples: ['A bedroom rented out in someone’s house. It is part of a dwelling.', 'A whole apartment building. That is a parcel with many dwellings.', 'A room in a hotel, inn or hostel', 'An RV, tent or yurt'],
    related: [
      { type: 'parcel', text: 'hold dwellings. The owner shown for a dwelling is its parcel’s owner.' },
      { type: 'listing', text: 'rent out a dwelling, a room in it, or several dwellings together. One dwelling can have several listings, such as one per bedroom and one for the whole triplex it is in.' },
      { type: 'registration', text: 'allow a dwelling’s short-term rental. One dwelling can have several, or none if it isn’t rented to visitors.' },
      { type: 'person', text: 'and companies are tied to a dwelling by owning its parcel, registering it or hosting its listings. These can be three different ones.' },
    ],
    caution: 'The Muni’s count of living units says how many dwellings a parcel has. In a building of several, only those registered or listed can be told apart, and only they appear here. The rest are a number on their parcel.',
  },
  listing: {
    about: 'One page on Airbnb that a guest can book. It is an advertisement, not a dwelling.',
    examples: ['A page renting out a whole house', 'A page renting out one bedroom in a shared house', 'A page renting out all three dwellings of a triplex together'],
    counterexamples: ['A dwelling. The same one can be listed twice, so counting listings can overcount dwellings.', 'A rental advertised only on Vrbo or Craigslist, which this data doesn’t cover', 'A booking. One listing takes many.'],
    related: [
      { type: 'dwelling', text: 'are what listings rent out. Most rent out one dwelling or a room in it; some rent out several dwellings together.' },
      { type: 'host', text: 'run listings. Each listing has exactly one host, and can have co-hosts.' },
      { type: 'registration', text: 'are shown on listings by id. Several listings can show the same one.' },
    ],
    caution: 'Airbnb hides the exact address, so a listing is linked to its dwelling mainly by the registration id it shows. Without one, its place on the map is only Airbnb’s pin, which is a circle where the host hides the exact spot.',
  },
  registration: {
    about: 'The Muni’s permission to run a short-term rental, meaning stays under 30 days. Each has an id, such as STR20261234, that the Airbnb listing should show.',
    examples: ['One registration for a house rented out whole', 'Four registrations at one address, one for each bedroom', 'One registration for an inn that lists eight rooms'],
    counterexamples: ['A dwelling. One dwelling can have several registrations.', 'Proof that a place is being rented now. Some registrations have no Airbnb listing.', 'A permit for a long-term rental. Stays of 30 days or more need no registration.'],
    related: [
      { type: 'listing', text: 'show the registration’s id. That id is the main link between Airbnb and the Muni’s records. A few listings that leave it out have been matched to theirs by an AI reviewer.' },
      { type: 'dwelling', text: 'are matched to registrations by address.' },
      { type: 'parcel', text: 'are named on the registration’s license, which leads to the owner.' },
      { type: 'person', text: 'and companies file registrations. The registrant may be the owner, a manager or a company.' },
    ],
    caution: 'Some lodging, such as hotels and hostels, need not register, and the Muni publishes no list of it. A listing without an id is not proof of a violation.',
  },
  host: {
    about: 'One Airbnb account that runs listings in the Muni, as their host or a co-host. It is whoever manages the page, who may not own the dwelling.',
    examples: ['A homeowner renting out a spare room', 'A management company running dozens of dwellings for their owners'],
    counterexamples: ['The parcel’s owner. A manager’s account can be the host of dwellings that other people own.', 'A person. One person can have two accounts, and a company or couple can share one.'],
    related: [
      { type: 'listing', text: 'belong to one host each, who can have co-hosts. A host can have many.' },
      { type: 'dwelling', text: 'are tied to a host through the listings that rent them out, alone or together with others.' },
      { type: 'person', text: 'or a company is behind each account, where an AI reviewer could tell.' },
    ],
    caution: 'Shows only the name on the account, often just a first name, and only listings in the Muni. For someone who only co-hosts, Airbnb gives no more than the name.',
  },
  person: {
    about: 'One real person, matched to the names found in different sources by an AI reviewer, or by a rule where only one person fits. It gathers everything under one record, however each source spells the name.',
    examples: ['Someone who owns a house in their own name and rents out another through an LLC', 'A manager who hosts dwellings that others own', 'Two spouses who own a house together: two people, both linked to it'],
    counterexamples: ['An Airbnb account. That is a host, which may belong to a person or a company.', 'An LLC with one owner. The company is its own record, linked to its owner.', 'A name not matched to anyone yet. It still shows as plain text on the records that give it.'],
    related: [
      { type: 'company', text: 'are owned, managed or held in trust by people.' },
      { type: 'parcel', text: 'are owned by people, some of whom claim one as their primary residence.' },
      { type: 'dwelling', text: 'are tied to people who own the parcel, registered the dwelling or host its listings.' },
      { type: 'host', text: 'are Airbnb accounts they run. Their listings lead to the dwellings they host.' },
      { type: 'registration', text: 'are made under a person’s name or a business name of theirs.' },
      { type: 'filing', text: 'name people as members, managers and officers of a company.' },
      { type: 'voter', text: 'are where a person appears on the State’s voter list, which says where they are registered to vote.' },
    ],
    caution: 'Covers those involved in short-term rentals best, and other parcel owners only where the match is plain. A match can be wrong: the magnifying glass on each linked record gives its reason. Where people are is shown only by community council or city.',
  },
  company: {
    about: 'One company or trust, matched to the names found in different sources by an AI reviewer, or by a rule where only one company at the State has the name. It can own dwellings, but it does not live anywhere: the people behind it do.',
    examples: ['An LLC written three ways in the parcel records', 'A family trust that holds a house, with its trustees', 'A company that manages rentals for other owners'],
    counterexamples: ['Its filing with the State. That is one source about it, and a trust has none.', 'The people who own it. They are records of their own, linked to it.', 'A trade name on a listing. It may be a person’s or a company’s.'],
    related: [
      { type: 'person', text: 'own, manage or are trustees of companies and trusts.' },
      { type: 'filing', text: 'name a company’s owners and managers.' },
      { type: 'parcel', text: 'are owned by companies and trusts.' },
      { type: 'dwelling', text: 'are tied to companies that own the parcel, registered the dwelling or host its listings.' },
      { type: 'host', text: 'are Airbnb accounts they run. Their listings lead to the dwellings they host.' },
      { type: 'registration', text: 'are made under a company’s name.' },
    ],
    caution: 'Alaska keeps no public list of trusts, so who is behind one comes from the parcel records.',
  },
  filing: {
    about: 'What a company has told the State of Alaska about itself: its legal name, and who its members, managers and officers are.',
    examples: ['The filing of an LLC that owns a rental, naming its two members', 'The filing of a corporation based in another state that does business here'],
    counterexamples: ['The company itself. That is a record of its own, which can also have parcels, registrations and Airbnb accounts.', 'A business license. The State issues those separately, and they do not say who owns a company.'],
    related: [
      { type: 'company', text: 'are matched to their filings by name.' },
      { type: 'person', text: 'are named in filings as members, managers and officers.' },
      { type: 'parcel', text: 'are owned by companies under the names on their filings.' },
    ],
    caution: 'Holds only filings of companies that own a parcel or are tied to a short-term rental. The State’s download leaves out dissolved companies, and members can be companies themselves.',
  },
  voter: {
    about: 'One entry in the State’s list of registered voters, for a voter whose name is in the housing records here. Each has an ascension number, which the Division of Elections gives the voter.',
    examples: ['The entry of a homeowner registered to vote in the council where their house is', 'The entry of a rental’s owner who votes in another Alaska city'],
    counterexamples: ['The person. One person’s record gathers this and every other source.', 'Proof of where someone lives now. A voter can move without registering again.'],
    related: [{ type: 'person', text: 'appear on a voter record under the name they registered with. The two are matched by name and address.' }],
    caution: 'Holds only voters matched to a name in the housing records, not the whole list. Party, gender, voting history and street addresses are left out, and a confidential address has only its State House district.',
  },
};
