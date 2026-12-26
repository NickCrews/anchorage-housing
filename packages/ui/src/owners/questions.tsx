import type { ReactNode } from 'react';

import { Estimated } from '../estimates/Estimated';
import type { Explained, Grain } from './explain';
import {
  type Clients,
  clientsOf,
  type Dwelling,
  type Fleet,
  fleetOf,
  FLEETS,
  type Group,
  type Help,
  helpOf,
  type OperatedBy,
  type Operator,
  type Owner,
  type Place,
  type Runs,
  runsOf,
  type Sort,
} from './figures';
import { LARGE_OPERATOR, SMALL_COMPANY } from '../queries/owners';
import { DwellingTip, Example } from './Tips';

/**
 * The report's questions. It has a chapter for each grain of the data: dwellings,
 * then their owners, then their operators. Each question sorts its chapter's
 * dwellings, owners or operators into a few answers, one row each.
 */

/** One row. */
interface Answer {
  key: string;
  label: string;
  /** What is true of those in the row, after "Of the 20 owners, 5% (1) ...". */
  says: string;
  /** What the row's name means, in plain words. How we work it out belongs in the question's dialog. */
  meaning?: string;
  /** A made-up case that is in the row. */
  example?: string;
}

export interface Question {
  id: string;
  title: string;
  /** How it is counted, behind the "i". */
  info: ReactNode;
  answers: Answer[];
  /** An answer to show only when it has someone in it, in place of a row of zeros. */
  rare?: string;
  /** One of the chapter's dwellings, owners or operators, and the answer they are in. */
  sorted: (group: Group) => { id: string; key: string; here: Dwelling[] }[];
  /** Each row also says what share of the group's dwellings and earnings its owners or operators have. */
  weighed?: boolean;
}

export interface Chapter {
  id: string;
  /** For the bar at the top. */
  name: string;
  grain: Grain;
  title: string;
  questions: Question[];
}

const ofDwellings = (key: (d: Dwelling) => string) => (g: Group) => g.known.map((d) => ({ id: d.id, key: key(d), here: [d] }));
const ofOwners = (key: (owner: Owner) => string) => (g: Group) => g.owners.map((o) => ({ id: o.id, key: key(o), here: o.here }));
const ofOperators = (key: (operator: Operator) => string) => (g: Group) => g.operators.map((o) => ({ id: o.id, key: key(o), here: o.here }));

/** Rows in the order given, each checked to be a key of the answers. */
const rows = <K extends string>(answers: Record<K, Omit<Answer, 'key'>>, order: K[]): Answer[] => order.map((key) => ({ key, ...answers[key] }));

const NOT_KNOWN = 'No record we have says where they live or are based.';

const DWELLING_PLACE: Record<Place, Omit<Answer, 'key'>> = {
  property: {
    label: 'On the property',
    says: 'have an owner who lives on the same parcel',
    meaning: 'The owner lives at the dwelling, or next to it on the same piece of land.',
    example: 'Someone who rents out a spare room, the other half of their duplex, or a cabin in their backyard.',
  },
  muni: {
    label: 'Elsewhere in the Muni',
    says: 'have an owner who lives, or a company based, in the Muni on a different parcel',
    meaning: 'The owner is not at this dwelling, but lives or is based elsewhere in the Municipality of Anchorage, which runs from Girdwood to Eklutna.',
    example: 'A Girdwood cabin whose owner lives in South Anchorage.',
  },
  alaska: { label: 'Elsewhere in Alaska', says: 'have an owner who lives, or a company based, in Alaska outside the Muni', example: 'A condo whose owner lives in Wasilla.' },
  outside: { label: 'Outside Alaska', says: 'have an owner who lives, or a company based, outside Alaska', example: 'A condo whose owner lives in Seattle.' },
  unknown: { label: 'Not known', says: 'have an owner whose place we don’t know', meaning: NOT_KNOWN },
};

const OWNER_PLACE: Record<Place, Omit<Answer, 'key'>> = {
  property: {
    label: 'At one or more of their dwellings',
    says: 'live on the same parcel as at least one of their dwellings in this group',
    meaning: 'They live at one of the dwellings they rent out, or next to it on the same piece of land. They may also have other dwellings where they don’t live.',
    example: 'Someone who rents out a room in their house, and a condo across town.',
  },
  muni: {
    label: 'In the Muni, but at none of them',
    says: 'live or are based in the Muni, but not at any of their dwellings in this group',
    meaning: 'They live in the Municipality of Anchorage, or are a company based there, but not at any of the dwellings they own in this group.',
    example: 'Someone who lives in Eagle River and rents out two condos Downtown.',
  },
  alaska: { label: 'Elsewhere in Alaska', says: 'live or are based in Alaska, outside the Muni', example: 'Someone who lives in Palmer and rents out a condo in Anchorage.' },
  outside: { label: 'Outside Alaska', says: 'live or are based outside Alaska', example: 'Someone who moved to Oregon and rents out the house they left.' },
  unknown: { label: 'Not known', says: 'live or are based somewhere we don’t know', meaning: NOT_KNOWN },
};

const OPERATOR_PLACE: Record<Exclude<Place, 'property'>, Omit<Answer, 'key'>> = {
  muni: { label: 'In the Muni', says: 'live or are based in the Muni', meaning: 'They live in the Municipality of Anchorage, or have their office there.', example: 'Someone who hosts the apartment over their own garage.' },
  alaska: { label: 'Elsewhere in Alaska', says: 'live or are based in Alaska, outside the Muni', example: 'A company in Wasilla that runs a condo in Anchorage.' },
  outside: { label: 'Outside Alaska', says: 'live or are based outside Alaska', example: 'Someone in Arizona who hosts their own cabin in Girdwood.' },
  unknown: {
    label: 'Not known',
    says: 'live or are based somewhere we don’t know',
    meaning: 'We have only the name they use on Airbnb, which is often just a first name.',
    example: 'A co-host called Kim, whose name matches no owner.',
  },
};

const SORT: Record<Sort, { label: string; dwelling: string; owner: string; meaning: string; example: string }> = {
  person: {
    label: 'People, in their own name',
    dwelling: 'are in the name of one or more people',
    owner: 'are people who hold at least one of their listed dwellings in their own name',
    meaning: 'The property record names one or more people directly. A couple who own a dwelling together count as one owner.',
    example: 'A couple who own a cabin together.',
  },
  trust: {
    label: 'People, through a trust',
    dwelling: 'are in the name of a trust',
    owner: 'are people who hold their listed dwellings through a trust, and none in their own name',
    meaning: 'The property record names a trust. Most of these are living trusts that families set up to pass on what they own.',
    example: 'The Reyes Family Trust, whose trustees are the two parents.',
  },
  small_company: {
    label: 'People, through their own small company',
    dwelling: 'are in the name of a company we traced to a few people',
    owner: 'are people whose listed dwellings are all in the name of a company we traced to them',
    meaning: `The property record names a company that belongs to 1 to ${SMALL_COMPANY} people, whom we count together as one owner.`,
    example: 'Two sisters who own a duplex through an LLC with nobody else in it.',
  },
  company: {
    label: 'Other companies',
    dwelling: 'are in the name of any other company',
    owner: 'are companies we could not trace to a few people',
    meaning: 'These are companies that belong to more than a few people or to another company, along with those whose owners we can’t identify.',
    example: 'An LLC that belongs to another company.',
  },
};
const SORT_ORDER: Sort[] = ['person', 'trust', 'small_company', 'company'];
const sortRows = (grain: 'dwelling' | 'owner'): Answer[] => SORT_ORDER.map((key) => ({ key, label: SORT[key].label, says: SORT[key][grain], meaning: SORT[key].meaning, example: SORT[key].example }));

const CompanyInfo = () => (
  <>
    <p>
      <b className="font-semibold">Small companies.</b> Many people own a dwelling through a company they set up for it. We call a company small if its filing with the State names 1 to {SMALL_COMPANY} people and no other organization, and says that at least one of those
      people owns it. A company also counts as small if our records link it to a person who owns property here. All the rest are "other companies", either because another organization owns or runs them, or because their filing
      names no owner or can’t be found.
    </p>
    <p>
      <b className="font-semibold">Trusts and others.</b> We recognize a trust by the words in its name. Because property records cut long names short, a few trusts are counted as people, along with the occasional church or agency.
    </p>
  </>
);

const FLEET_WORDS: Record<Fleet, string> = { '1': 'only one', '2': 'two', '3': 'three', '4': 'four', '5-10': '5 to 10', '11+': '11 or more' };
const FLEET_LABEL: Record<Fleet, string> = { '1': 'Just 1', '2': '2', '3': '3', '4': '4', '5-10': '5 to 10', '11+': '11 or more' };
const fleetRows = (label: (fleet: Fleet) => string, says: (words: string) => string): Answer[] => FLEETS.map((key) => ({ key, label: label(key), says: says(FLEET_WORDS[key]) }));

const FleetInfo = ({ verb }: { verb: string }) => (
  <>
    <p>
      A fleet is every listed <DwellingTip word="dwelling" /> that one {verb === 'own' ? 'owner owns' : 'operator runs'} in the Muni, whether or not it is in the group, so its size is the same in every column. It doesn’t
      include dwellings outside the Muni or any that aren’t on Airbnb, because we can’t see those.
    </p>
    <p>We count dwellings, not listings, so a house listed both whole and by the room doesn’t make a fleet of two.</p>
  </>
);

const largest = LARGE_OPERATOR - 1;
const SMALL_NOTE = `The dwelling is run by someone other than the owner, who runs 1 to ${largest} dwellings in all. That could be a friend, a tenant, a relative with another surname, or a small business.`;
const LARGE_NOTE = `The dwelling is run by someone other than the owner, who runs ${LARGE_OPERATOR} or more dwellings in all. Most of these operators are property management companies, or people who do it for a living.`;
const OPERATED_BY: Record<Exclude<OperatedBy, 'unknown'>, Omit<Answer, 'key'>> = {
  owner: {
    label: 'The owner alone',
    says: 'are run by the owner, or someone close to them, and nobody else',
    meaning: 'The only people named on the listing are the owner or someone close to them, such as a relative or someone at their company.',
    example: 'Maria owns a cabin and hosts it herself, or her son does it for her.',
  },
  owner_small: {
    label: 'The owner and a small operator',
    says: `are run by the owner along with someone else, who runs 1 to ${largest} dwellings`,
    meaning: `The owner and someone else are both named on the listing, and that other person or company runs 1 to ${largest} dwellings in all.`,
    example: 'Maria hosts her cabin, and a neighbor co-hosts it.',
  },
  owner_large: {
    label: 'The owner and a large operator',
    says: `are run by the owner along with someone else, who runs ${LARGE_OPERATOR} or more dwellings`,
    meaning: `The owner and someone else are both named on the listing, and that other person or company runs ${LARGE_OPERATOR} or more dwellings in all.`,
    example: 'Maria hosts her cabin, and a management company co-hosts it and meets the guests.',
  },
  small: { label: 'A small operator, not the owner', says: `are run by someone other than the owner, who runs 1 to ${largest} dwellings`, meaning: SMALL_NOTE, example: 'Robert owns a condo that Kim hosts, and it is the only one Kim runs.' },
  large: { label: 'A large operator, not the owner', says: `are run by someone other than the owner, who runs ${LARGE_OPERATOR} or more dwellings`, meaning: LARGE_NOTE, example: 'A company that looks after 12 condos for 9 different owners.' },
};

const HELP: Record<Help, Omit<Answer, 'key'>> = {
  self: { label: 'They do, alone', says: 'run all of their dwellings in this group themselves, with nobody else', meaning: 'The owner, or someone close to them, runs every one of these dwellings.', example: 'Maria, who hosts both of her cabins.' },
  shared: {
    label: 'They do, with others',
    says: 'run some of their dwellings in this group themselves, and have someone else run or help run some',
    meaning: 'The owner runs at least one of these dwellings, and someone else runs or helps run at least one.',
    example: 'Maria hosts one of her cabins with a co-host she hired.',
  },
  small: { label: 'Only small operators', says: `leave all of their dwellings in this group to others, who each run 1 to ${largest} dwellings`, meaning: `The owner isn’t named on any of the listings, and each person or company who is runs 1 to ${largest} dwellings in all.`, example: 'Robert owns a condo, and his friend Kim hosts it.' },
  large: {
    label: 'Large operators',
    says: `leave all of their dwellings in this group to others, at least one of whom runs ${LARGE_OPERATOR} or more`,
    meaning: `The owner isn’t named on any of the listings, and at least one of the dwellings is run by someone with ${LARGE_OPERATOR} or more in all.`,
    example: 'An owner in Oregon who leaves their condo to a management company.',
  },
};

const RUNS: Record<Runs, Omit<Answer, 'key'>> = {
  own: { label: 'Owners who run only their own', says: 'run only dwellings they own, or whose owner they are close to', meaning: 'They own every dwelling they run, or are close to the person who does.', example: 'Maria, who hosts her own cabin.' },
  both: { label: 'Owners who also run others’', says: 'run dwellings they own and dwellings that belong to someone else', meaning: 'They own some of the dwellings they run, and run others for someone else.', example: 'Maria hosts her own cabin, and co-hosts her neighbor’s.' },
  others: {
    label: 'Those who run only other people’s',
    says: 'run only dwellings that belong to someone else, as far as we can tell',
    meaning: 'We found no tie between them and the owner of any dwelling they run. Some may be an owner or a relative whose name on Airbnb we couldn’t match.',
    example: 'A company that looks after 12 condos and owns none of them.',
  },
  unknown: { label: 'Not known', says: 'run only dwellings whose owner we don’t know', meaning: 'We don’t know who owns any of the dwellings they run.' },
};

const CLIENTS: Record<Clients, Omit<Answer, 'key'>> = {
  '1': { label: '1 owner', says: 'run dwellings for one owner, who may be themselves', meaning: 'Everything they run belongs to one owner, who may be them.', example: 'Someone who hosts the three condos they own.' },
  '2-4': { label: '2 to 4 owners', says: 'run dwellings that belong to 2 to 4 owners', meaning: 'The dwellings they run belong to 2 to 4 owners, and they may be one of those owners.', example: 'Someone who hosts their own condo and a friend’s.' },
  '5+': { label: '5 or more owners', says: 'run dwellings that belong to 5 or more owners', meaning: 'The dwellings they run belong to 5 or more owners. Most of these operators are businesses.', example: 'A company that looks after 12 condos for 9 owners.' },
  unknown: { label: 'Not known', says: 'run only dwellings whose owner we don’t know', meaning: 'We don’t know who owns any of the dwellings they run.' },
};

/** `how` opens the dialog on how we work out who someone is and where they live. */
export const chapters = (how: (words: string) => ReactNode, billed: { companies: number; of: number }): Chapter[] => [
  {
    id: 'dwellings',
    name: '1. Dwellings',
    grain: 'dwelling',
    title: '1. Dwellings',
    questions: [
      {
        id: 'dwelling-place',
        title: 'Where does the owner live?',
        info: (
          <>
            <p>"On the property" means that the owner lives on the same parcel, which is the piece of land the Muni taxes as one. A company doesn’t live anywhere, so we go by where it is based.</p>
            <p>
              No public record says where each owner lives, so we work it out from homeowner tax exemptions, voter records and the address where the tax bill is mailed, and rely on the strongest evidence we have for each owner. {how('How we work it out')}
            </p>
          </>
        ),
        answers: rows(DWELLING_PLACE, ['property', 'muni', 'alaska', 'outside', 'unknown']),
        rare: 'unknown',
        sorted: ofDwellings((d) => d.place),
      },
      {
        id: 'dwelling-sort',
        title: 'What sort of owner is it?',
        info: (
          <>
            <p>The answer comes from the name on each dwelling’s own property record. If someone owns one dwelling in their own name and another through their company, those two dwellings are in different rows.</p>
            <CompanyInfo />
          </>
        ),
        answers: sortRows('dwelling'),
        sorted: ofDwellings((d) => d.sort!),
      },
      {
        id: 'dwelling-fleet',
        title: 'Is it part of a fleet?',
        info: (
          <>
            <FleetInfo verb="own" />
            <Example>Ana owns three listed dwellings, and one of them is in Girdwood. In the Girdwood column, that one is in the row "The owner has 3".</Example>
          </>
        ),
        answers: fleetRows((f) => (f === '1' ? 'No, the owner has just this one' : `The owner has ${FLEET_LABEL[f]}`), (n) => `have an owner with ${n} in the Muni`),
        sorted: (g) => g.owners.flatMap((o) => o.here.map((d) => ({ id: d.id, key: fleetOf(o.owns.length), here: [d] }))),
      },
      {
        id: 'dwelling-operator',
        title: 'Who operates it?',
        info: (
          <>
            <p>
              An operator is a person or company that runs a listing. Airbnb names a host on each listing, and sometimes co-hosts, and we count all of them. We take an operator to be the owner, or someone close to them, if their
              names match, if the owning company’s State filing names them, if they vote where the owner gets mail, or if a reviewer linked the two. {how('How we match them')}
            </p>
            <p>
              We call an operator large if they run {LARGE_OPERATOR} or more dwellings in the Muni, counting their own, other people’s, and any outside the group. When a dwelling has several operators besides the owner, we go by the largest.
            </p>
            <p>We can’t tell whether an operator is paid. A small operator who isn’t the owner may be a friend or a tenant, or may be the owner under a name we couldn’t match.</p>
          </>
        ),
        answers: rows(OPERATED_BY, ['owner', 'owner_small', 'owner_large', 'small', 'large']),
        sorted: ofDwellings((d) => d.operatedBy),
      },
    ],
  },
  {
    id: 'owners',
    name: '2. Owners',
    grain: 'owner',
    title: '2. Owners',
    questions: [
      {
        id: 'owner-sort',
        title: 'What sort of owner are they?',
        info: (
          <>
            <p>Some owners hold their dwellings in more than one way, so we look at all of their listed dwellings in the Muni and use the first row that fits. Someone with one condo in their own name and another in their company’s name is in the first row.</p>
            <CompanyInfo />
            <Example>Fay owns one condo in her own name and another through Fay’s Rentals LLC. The company’s State filing names only her, and both tax bills go to the same address, so we count her as one owner and put her in the first row.</Example>
          </>
        ),
        answers: sortRows('owner'),
        sorted: ofOwners((o) => o.sort),
      },
      {
        id: 'owner-place',
        title: 'Where do they live?',
        info: (
          <>
            <p>
              An owner with several dwellings is in the first row if they live at <b className="font-semibold">any</b> of them. We look only at dwellings in the group, so someone who lives at a listed dwelling outside the group is in
              the second row.
            </p>
            <Example>
              Ben lives in a Spenard duplex, lists its other half, and also lists a condo in Girdwood. In the columns for Spenard and the whole Muni he is in the first row, but in the Girdwood column he is in the second, because he doesn’t live at the condo.
            </Example>
            <p>
              We place a company where it is based, so it is never in the first row. Across the whole Muni, {billed.companies} of the {billed.of} companies are placed only by the city on their tax bill, which may be the address of
              an office or an accountant. {how('How we work it out')}
            </p>
          </>
        ),
        answers: rows(OWNER_PLACE, ['property', 'muni', 'alaska', 'outside', 'unknown']),
        rare: 'unknown',
        sorted: ofOwners((o) => o.place),
      },
      {
        id: 'owner-fleet',
        title: 'How big is their fleet?',
        info: (
          <>
            <FleetInfo verb="own" />
            <p>
              The shares of dwellings and earnings under each bar count only the dwellings in the group. <Estimated>Earnings are estimates</Estimated>.
            </p>
          </>
        ),
        answers: fleetRows((f) => `${FLEET_LABEL[f]} ${f === '1' ? 'dwelling' : 'dwellings'}`, (n) => `own ${n} in the Muni`),
        weighed: true,
        sorted: ofOwners((o) => fleetOf(o.owns.length)),
      },
      {
        id: 'owner-operator',
        title: 'Who operates their dwellings?',
        info: (
          <>
            <p>
              Each owner is in one row, based on all the dwellings they have in the group. "They" includes anyone close to the owner, such as a relative or someone at their company. {how('How we match owners and operators')}
            </p>
            <p>A large operator runs {LARGE_OPERATOR} or more dwellings in the Muni, and a small one runs fewer.</p>
            <Example>Cara owns two condos, and hosts one of them while a company hosts the other, so she is in the row "They do, with others".</Example>
          </>
        ),
        answers: rows(HELP, ['self', 'shared', 'small', 'large']),
        sorted: ofOwners((o) => helpOf(o)),
      },
    ],
  },
  {
    id: 'operators',
    name: '3. Operators',
    grain: 'operator',
    title: '3. Operators',
    questions: [
      {
        id: 'operator-sort',
        title: 'What sort of operator are they?',
        info: (
          <>
            <p>We look at every dwelling an operator runs in the Muni, whether or not it is in the group, but leave out those whose owner we don’t know.</p>
            <p>
              If several Airbnb profiles are linked to the same person or company, we count them as one operator. A co-host who works for two or more owners, always alongside the same larger operator, is counted as part of that
              operator.{' '}
              {how('How we match owners and operators')}
            </p>
          </>
        ),
        answers: rows(RUNS, ['own', 'both', 'others', 'unknown']),
        rare: 'unknown',
        sorted: ofOperators((o) => runsOf(o)),
      },
      {
        id: 'operator-place',
        title: 'Where do they live?',
        info: (
          <p>
            When an operator is also an owner, we use the same place as in the chapter on owners. For anyone else, we use where they vote or have their office, if we know who they are. {how('How we work it out')}
          </p>
        ),
        answers: rows(OPERATOR_PLACE, ['muni', 'alaska', 'outside', 'unknown']),
        sorted: ofOperators((o) => o.place),
      },
      {
        id: 'operator-fleet',
        title: 'How big is their fleet?',
        info: (
          <>
            <FleetInfo verb="run" />
            <p>
              The shares of dwellings and earnings under each bar count only the dwellings in the group. A dwelling with two operators can be in two rows, so these shares can add up to more than 100%. Earnings are what the dwellings
              bring in, not what the operator is paid. <Estimated>They are estimates</Estimated>.
            </p>
          </>
        ),
        answers: fleetRows((f) => `${FLEET_LABEL[f]} ${f === '1' ? 'dwelling' : 'dwellings'}`, (n) => `run ${n} in the Muni`),
        weighed: true,
        sorted: ofOperators((o) => fleetOf(o.runs.length)),
      },
      {
        id: 'operator-owners',
        title: 'How many owners do they work for?',
        info: <p>We count the owners of every dwelling an operator runs in the Muni, as far as we know them. An operator who also runs their own dwelling counts as one of those owners.</p>,
        answers: rows(CLIENTS, ['1', '2-4', '5+', 'unknown']),
        rare: 'unknown',
        sorted: ofOperators((o) => clientsOf(o)),
      },
    ],
  },
];

/** What a row's name says when it is hovered or tapped, if it needs to. */
export const meaningOf = ({ meaning, example }: Answer): Explained | undefined => (meaning ? { text: meaning, example } : undefined);
