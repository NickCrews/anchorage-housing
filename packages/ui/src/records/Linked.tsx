import { Link } from '@tanstack/react-router';
import { Table2 } from 'lucide-react';
import { Fragment, useMemo, useState, type FC, type ReactNode } from 'react';

import { InfoTip } from '../components/InfoTip';
import { Estimated } from '../estimates/Estimated';
import { int, mediumDate } from '../format';
import { shortAddress, titleCaseAddress } from './address';
import { NamesMatched } from './Evidence';
import { othersOf, RecordBadge, recordName, renderValue, Tag, TypeIcon } from './Badge';
import { Proof } from './Proof';
import { openRecord, searchOf, type OpenRecord } from './route';
import { cardCountsSql, isIn, nearby, PARCELS, placedWhere, recordsTable } from '../queries/profile';
import { useQuery, type Row } from './sql';
import { isPersonOrOrg, RECORDS, typesOf, type Column, type RecordType } from './types';

/** How many cards a section shows at first, and how many more each time the reader asks. */
const SHOWN = 6;
const MORE = 24;

/** Cards of one type of record. */
interface Cards {
  type: RecordType;
  /** Which rows of the type's table they are. */
  where: string;
  /** The profile's fields that link to them, to open in the explorer's tables. */
  via?: string[];
  /** What the profile's record is to each: `Owned` for an id in `owned_listing_ids`. */
  roles?: { name: string; ids: string[] }[];
  /** What the profile's record says of each, beside its categories. */
  says?: ReactNode;
}

/** One group of a profile's linked records, under a heading. */
interface Section {
  title: string;
  help: string;
  cards: Cards[];
  /** Names the source gives beside the linked records, matched to none. */
  unmatched?: string[];
  /** Why it has no records; a section without a reason is left out when empty. */
  empty?: ReactNode;
  /** What the cards leave out. */
  rest?: ReactNode;
}

/** What a card says under the record's name. */
interface Card {
  /** Where or what the record is, in a line under its name. */
  subtitle: (row: Row) => string | null;
  /** Categories that need no label, as tags. */
  tags: readonly string[];
  /** Who is behind the record and where they are: labeled lines, each left out when empty. */
  about: readonly string[];
  /** Figures and dates, along the bottom. */
  stats: readonly string[];
}

const text = (value: unknown) => (value == null ? null : String(value));
const address = (value: unknown) => (value == null ? 'Address not known' : titleCaseAddress(String(value)));

const line = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ') || null;
const bedrooms = (n: unknown) => (n == null ? null : Number(n) === 0 ? 'Studio' : `${Number(n)} bedroom${Number(n) === 1 ? '' : 's'}`);
const EARNED = ['occupancy', 'nightly_price', 'revenue'];
const count = (n: unknown, one: string) => `${int(Number(n))} ${one}${Number(n) === 1 ? '' : 's'}`;
const on = (word: string, date: unknown) => (typeof date === 'number' ? `${word} ${mediumDate(date)}` : null);

const CARDS: Record<RecordType, Card> = {
  parcel: {
    subtitle: (row) => line(text(row.community_council), text(row.land_use), 'Parcel ' + String(row.id)),
    tags: ['owner_lives_there'],
    about: ['owned_by', 'owner_city'],
    stats: ['appraised_total_value', 'living_units', 'zoning_district'],
  },
  dwelling: {
    subtitle: (row) => line(row.address == null ? 'Address not known' : row.unit_unknown ? 'Unit not known' : null, text(row.dwelling_type), bedrooms(row.bedrooms), text(row.community_council)),
    tags: ['owner_lives_there', 'str_status'],
    about: ['owned_by'],
    // What its listings earn is theirs, and is set apart (`FromListings`).
    stats: [],
  },
  listing: {
    subtitle: (row) => line(row.address == null && row.community_council != null ? null : address(row.address), text(row.community_council)),
    tags: ['listing_kind', 'bedrooms', 'registration'],
    about: ['host_id'],
    stats: EARNED,
  },
  registration: {
    subtitle: (row) => line(row.label === row.id ? 'Address not known' : shortAddress(String(row.label)), text(row.community_council), on('Issued', row.issued_date), on('Expires', row.expires_date)),
    tags: ['status'],
    about: ['registered_by', 'listing_ids'],
    stats: [],
  },
  host: {
    subtitle: (row) => line(count(row.active_listings, 'active listing'), row.hosting_started_year == null ? null : `Hosting since ${String(row.hosting_started_year)}`),
    tags: [],
    about: ['hosted_by'],
    stats: [],
  },
  person: {
    subtitle: () => null,
    tags: [],
    about: ['owner_of_ids', 'trustee_of_ids', 'manager_of_ids', 'primary_residence_in', 'votes_in', 'voter_mail_in', 'owner_mail_in', 'office_in', 'license_mail_in'],
    stats: ['dwellings'],
  },
  company: {
    subtitle: () => null,
    tags: [],
    about: ['owner_ids', 'trustee_ids', 'manager_ids', 'owner_of_ids', 'manager_of_ids', 'primary_residence_in', 'owner_mail_in', 'office_in', 'license_mail_in'],
    stats: ['dwellings'],
  },
  filing: {
    subtitle: (row) => line(text(row.entity_type), `State filing ${String(row.id)}`, on('Formed', row.formed_date)),
    tags: ['status'],
    about: ['physical_address', 'mailing_address'],
    stats: [],
  },
  voter: { subtitle: (row) => `Ascension number ${String(row.id)}`, tags: [], about: ['votes_in', 'voter_mail_in'], stats: [] },
};

/** Places as one text, where 'Girdwood', the council, is 'Girdwood, AK', the city of a post office box. */
const placed = (places: string[]) => places.map((p) => p.replace(/, AK$/, '')).join('; ');

/** Places a card leaves out when they are the same as another it shows. */
const SAME_AS: Record<string, string> = { voter_mail_in: 'votes_in', license_mail_in: 'office_in', mailing_address: 'physical_address' };

/** Links a card names when there are none, since that is an answer too. */
const NONE: Partial<Record<RecordType, Record<string, string>>> = {
  registration: { listing_ids: 'No Airbnb listing' },
  host: { hosted_by: 'Not matched yet' },
};

/** Tags whose value may need a reader's attention, by field, and those values. */
const NOTABLE: Record<string, readonly string[]> = {
  registration: ['Lapsed', 'Id not on file', 'Claims exempt', 'None shown', 'Registered, not shown'],
  status: ['Non-Compliant', 'Expired'],
};
/** Tags that only describe. */
const PLAIN = new Set(['listing_kind', 'bedrooms']);

const CardTag: FC<{ column: Column; value: string }> = ({ column, value }) => {
  const tone = PLAIN.has(column.key) || value === 'Owner may live elsewhere' ? 'bg-muted' : NOTABLE[column.key]?.includes(value) ? 'bg-amber-100 text-amber-950' : null;
  if (!tone) return <Tag column={column} value={value} />;
  return <span className={`truncate rounded-full px-2 py-px text-xs leading-5 ${tone}`}>{column.names?.[value] ?? value}</span>;
};

/** A value on a card. Its color is kept for the tags on top, so other categories are words. */
function cardValue(column: Column, row: Row): ReactNode {
  const values = list(row[column.key]);
  const none = values.length === 0 && Object.values(NONE).find((of) => column.key in of)?.[column.key];
  if (none && !(column.unlinked && row[column.unlinked.name])) return <span className="text-muted-foreground">{none}</span>;
  if ((column.kind !== 'tag' && column.kind !== 'tags') || values.length === 0) return renderValue(column, row[column.key], row, true);
  return values.map((v) => column.names?.[v] ?? v).join(' · ');
}

/** What matters most about a record, as its card gives it: a line of facts, then tags. */
export const KeyFacts: FC<{ type: RecordType; row: Row }> = ({ type, row }) => (
  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
    <span>{CARDS[type].subtitle(row)}</span>
    {CARDS[type].tags.map((key) => row[key] != null && <CardTag key={key} column={columnOf(type, key)!} value={String(row[key])} />)}
  </div>
);

/** What `owner_lives_there` says, for beside the owner's own name. */
const LIVES: Record<string, string> = {
  'Owner lives there': 'Lives here',
  'Owner lives here': 'Lives here',
  'Owner lives on the parcel': 'Lives on the parcel',
  'Owner votes elsewhere': 'Votes elsewhere',
  'Owner may live elsewhere': 'May live elsewhere',
};

/** Whether an owner lives on a parcel or in a dwelling, for that owner's card or name; nothing where the parcel's record does not say. */
const LivesHere: FC<{ type: 'parcel' | 'dwelling'; row: Row }> = ({ type, row }) => {
  const [column, value] = [columnOf(type, 'owner_lives_there')!, String(row.owner_lives_there)];
  if (!(value in LIVES)) return null;
  return (
    <span className="flex items-center gap-1">
      <CardTag column={{ ...column, names: LIVES }} value={value} />
      <InfoTip
        label="How we know"
        text={
          value === 'Owner votes elsewhere'
            ? "Every owner we know of is registered to vote at another address, and none claims the Muni's property tax exemption for a primary residence here. A registration can be out of date."
            : value !== 'Owner may live elsewhere'
            ? "An owner is registered to vote here, or claims the Muni's property tax exemption for a primary residence. Both are the owner's word, and with several owners it can be one owner's."
            : "No owner claims the Muni's property tax exemption for a primary residence here. Someone who lives here may never have applied."
        }
      />
    </span>
  );
};

/** Most relevant first: what is on Airbnb or registered now, then by name. */
const ORDER: Record<RecordType, string> = {
  parcel: 'living_units DESC NULLS LAST, label, id',
  dwelling: `str_status = 'none', label, id`,
  listing: 'is_active DESC, revenue DESC NULLS LAST, label, id',
  registration: 'is_active DESC, id DESC',
  host: 'active_listings DESC, label, id',
  person: 'label, id',
  company: 'label, id',
  voter: 'label, id',
  filing: 'label, id',
};

const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value == null ? [] : [String(value)]);
const columnOf = (type: RecordType, key: string): Column | undefined => [...RECORDS[type].columns, ...RECORDS[type].details].find((c) => c.key === key);

/** The reason a field gives for being empty, as the table shows it. */
const emptyField = (type: RecordType, key: string, row: Row): string | undefined => {
  const reason = columnOf(type, key)?.empty;
  return typeof reason === 'function' ? reason(row) : reason;
};

/** The sections of each type's profile. */
function sectionsOf(type: RecordType, id: string, row: Row): Section[] {
  /** The records one field links to, titled and explained as the field is. */
  const field = (key: string, { optional = false }: { optional?: boolean } = {}): Section => {
    const column = columnOf(type, key);
    if (column?.kind !== 'link' && column?.kind !== 'links') throw new Error(`${type}.${key} links to no records`);
    return {
      title: column.label,
      help: column.help,
      cards: typesOf(column.to).map((to) => ({ type: to, where: isIn('id', list(row[key])), via: [key] })),
      empty: optional ? undefined : emptyField(type, key, row),
    };
  };
  /** An owner or registrant: the record a reviewer matched, or else the name the source gives. */
  const matched = (key: string): Section => {
    const section = field(key);
    const says = (type === 'parcel' || type === 'dwelling') && <LivesHere type={type} row={row} />;
    const column = columnOf(type, key)!;
    const name = column.unlinked && row[column.unlinked.name];
    return {
      ...section,
      cards: section.cards.map((c) => ({ ...c, says })),
      unmatched: othersOf(column, row),
      empty: name ? (
        <>
          <span className="mb-1.5 flex flex-wrap items-center gap-2 text-sm">
            {renderValue(column, [], row, true)}
            {says}
          </span>
          {section.empty}
        </>
      ) : (
        section.empty
      ),
    };
  };
  /** What one person or company is to others. */
  const role = (key: string): Section => field(key, { optional: true });
  /** The dwellings the Muni counts on a parcel that have no record here. */
  const unidentified = (): ReactNode => {
    const n = Number(row.dwellings_unidentified);
    if (!n) return undefined;
    return (
      <p>
        {n === 1 ? '1 more dwelling' : `${int(n)} more dwellings`} on this parcel {n === 1 ? 'has' : 'have'} no record here. The Muni counts {n === 1 ? 'it' : 'them'}, but no short-term rental registration or listing says which {n === 1 ? 'unit it is' : 'units they are'}.
      </p>
    );
  };
  /** The records a person or company owns, hosts or both, once each. */
  const ownedOrHosted = (to: RecordType, title: string, help: string, owned: string, hosted: string): Section => ({
    title,
    help,
    cards: [
      {
        type: to,
        where: isIn('id', [...list(row[owned]), ...list(row[hosted])]),
        via: [owned, hosted],
        roles: [
          { name: 'Owned', ids: list(row[owned]) },
          { name: 'Hosted', ids: list(row[hosted]) },
        ],
      },
    ],
    empty: `${emptyField(type, owned, row)} ${emptyField(type, hosted, row)}`,
  });
  /** What else is in `dwellings`, then what else is on `parcels`, a query of parcel ids. `linked` are the record's own links, which other sections show. */
  const neighbors = (dwellings: string[], parcels: string, linked: Partial<Record<RecordType, string[]>>): Section[] => {
    const others = (to: 'dwelling' | 'listing' | 'registration', where: string): Cards => {
      const shown = [...(linked[to] ?? []), ...(to === type ? [id] : [])];
      return { type: to, where: `${placedWhere(to, where)} AND NOT ${isIn('id', shown)}` };
    };
    const { sameDwelling, sameParcel } = nearby(dwellings, parcels);
    return [
      {
        title: 'Also at this dwelling',
        help: 'Other Airbnb listings and registrations of the same dwelling, such as one for each bedroom.',
        cards: [others('listing', sameDwelling), others('registration', sameDwelling)],
      },
      {
        title: 'Also at this parcel',
        help: 'Other dwellings known on the same parcel, and the listings and registrations there that are not of this dwelling.',
        cards: [others('dwelling', sameParcel), others('listing', sameParcel), others('registration', sameParcel)],
      },
    ];
  };

  switch (type) {
    case 'listing': {
      const dwellings = list(row.dwelling_ids);
      const registration = list(row.registration_id);
      const match = list(row.matched_registration_id);
      const registrations = [...registration, ...match];
      // A decision can place a listing somewhere other than its registration, so that is only a fallback.
      const parcels = dwellings.length ? PARCELS.of('dwelling', dwellings) : PARCELS.of('registration', registrations);
      return [
        {
          ...field('registration_id'),
          empty: registration.length ? `The listing shows ${registration[0]}, which is not on file with the Muni. It may be a typo or a new registration.` : emptyField(type, 'registration_id', row),
        },
        ...(match.length ? [field('matched_registration_id')] : []),
        field('dwelling_ids'),
        {
          title: 'Parcel',
          help: 'The parcel the listing’s dwellings are on, or the one its registration names if it was traced to no dwelling.',
          cards: [{ type: 'parcel', where: `id IN (${parcels})` }],
          empty: 'The parcel comes from the dwelling or the registration, and neither leads to one.',
        },
        field('host_id'),
        field('cohosted_by', { optional: true }),
        ...neighbors(dwellings, parcels, { dwelling: dwellings, registration: registrations }),
      ];
    }
    case 'registration': {
      const dwellings = list(row.dwelling_ids);
      const parcels = PARCELS.of('registration', [id]);
      return [
        field('listing_ids'),
        field('dwelling_ids'),
        {
          title: 'Parcel',
          help: 'The parcel the license names, and the one its dwelling is on if that differs.',
          cards: [{ type: 'parcel', where: `(id IN (${parcels}) OR ${isIn('id', list(row.parcel_id))})` }],
          empty: emptyField(type, 'parcel_id', row),
        },
        matched('registered_by'),
        ...neighbors(dwellings, parcels, { dwelling: dwellings, listing: list(row.listing_ids) }),
      ];
    }
    case 'dwelling': {
      const linked = { listing: list(row.listing_ids), registration: list(row.registration_ids) };
      const others = neighbors([id], PARCELS.one(text(row.parcel_id)), linked);
      return [
        matched('owned_by'),
        field('listing_ids'),
        field('registration_ids'),
        field('host_ids', { optional: true }),
        field('parcel_id'),
        ...others,
      ];
    }
    case 'parcel': {
      const here = (to: RecordType) => placedWhere(to, isIn('parcel_id', [id]));
      return [
        matched('owned_by'),
        field('filing_ids', { optional: true }),
        { ...field('dwelling_ids'), rest: list(row.dwelling_ids).length ? unidentified() : undefined },
        {
          title: 'Listings',
          help: 'Active Airbnb listings that rent out a dwelling on the parcel, a room in one, or several together.',
          cards: [{ type: 'listing', where: here('listing') }],
          empty: 'No active Airbnb listing was traced to a dwelling here.',
        },
        {
          title: 'Registrations',
          help: 'Short-term rental registrations, active or not, that name this parcel or are at a dwelling on it.',
          cards: [{ type: 'registration', where: `(${here('registration')} OR ${isIn('id', list(row.registration_ids))})` }],
          empty: emptyField(type, 'registration_ids', row),
        },
      ];
    }
    case 'host':
      return [field('hosted_by'), field('listing_ids'), field('cohosted_listing_ids', { optional: true }), field('dwelling_ids')];
    case 'person':
    case 'company':
      return [
        ...(type === 'person' ? ['owner_of_ids', 'trustee_of_ids', 'manager_of_ids'] : ['owner_ids', 'trustee_ids', 'manager_ids', 'owner_of_ids', 'manager_of_ids']).map(role),
        type === 'person' ? field('voter_ids') : field('filing_ids', { optional: row.kind !== 'company' }),
        field('host_ids'),
        field('parcel_ids'),
        ownedOrHosted('dwelling', 'Dwellings', 'Dwellings on parcels they own, and dwellings with an active Airbnb listing whose host or co-host is matched to them.', 'owned_dwelling_ids', 'hosted_dwelling_ids'),
        ownedOrHosted('listing', 'Listings', 'Active Airbnb listings of dwellings they own, whoever runs them, and those whose host or co-host is matched to them, whoever owns the dwelling.', 'owned_listing_ids', 'hosted_listing_ids'),
        field('registration_ids'),
        role('connected_ids'),
      ];
    case 'voter':
      return [field('linked_ids')];
    case 'filing':
      return [field('linked_ids'), field('official_ids'), field('parcel_ids')];
  }
}

/** The records linked to a profile's record, and those that share its dwelling or parcel, as cards grouped by how they are linked. */
export const Linked: FC<{ type: RecordType; id: string; row: Row }> = ({ type, id, row }) => {
  const sections = useMemo(() => sectionsOf(type, id, row), [type, id, row]);
  return (
    <>
      {type === 'filing' && <NamedOn row={row} />}
      {sections.map((section) => (
        <LinkedSection key={section.title} section={section} self={{ type, id }} row={row} />
      ))}
      {isPersonOrOrg(type) && <NamesMatched id={id} />}
    </>
  );
};

const LinkedSection: FC<{ section: Section; self: OpenRecord; row: Row }> = ({ section, self, row }) => {
  const { title, help, cards, unmatched = [], empty, rest } = section;
  const { rows, loading, error } = useQuery(cardCountsSql(cards));
  const found = cards.flatMap((c) => {
    const n = Number(rows.find((r) => r.type === c.type)?.n ?? 0);
    return n > 0 ? [{ ...c, n }] : [];
  });
  if (!error && found.length === 0 && (loading || !empty)) return null;
  const total = found.reduce((sum, c) => sum + c.n, unmatched.length);
  return (
    <section className="mt-6">
      <h3 className="mb-2 flex items-center gap-1.5 border-b pb-1 font-semibold">
        {title}
        {total > 1 && <span className="text-muted-foreground font-normal tabular-nums">{int(total)}</span>}
        <InfoTip label={title} text={help} />
        <InTables cards={cards.filter((c) => !isPersonOrOrg(c.type) || found.some((f) => f.type === c.type))} self={self} row={row} />
      </h3>
      {error ? (
        <p className="text-destructive text-xs">{error}</p>
      ) : found.length === 0 ? (
        <div className="text-muted-foreground text-xs leading-relaxed">{empty}</div>
      ) : (
        <div className="space-y-3">
          {found.map((c, i) => (
            <CardGrid key={c.type} cards={c} count={c.n} unmatched={i === found.length - 1 ? unmatched : []} self={self} hosts={isPersonOrOrg(self.type) ? list(row.host_ids) : []} titled={found.length > 1 || (cards.length > 1 && !isPersonOrOrg(c.type))} />
          ))}
        </div>
      )}
      {rest && <div className="text-muted-foreground mt-2 text-xs leading-relaxed">{rest}</div>}
    </section>
  );
};

/** Everyone a State filing names, with their titles as filed. */
const NamedOn: FC<{ row: Row }> = ({ row }) => {
  const [names, titles] = [list(row.officials), list(row.official_titles)];
  const [shown, setShown] = useState(MORE);
  return (
    <section className="mt-6">
      <h3 className="mb-2 flex items-center gap-1.5 border-b pb-1 font-semibold">
        Names on the filing
        <InfoTip label="Names on the filing" text="As the State's download gives them. A member, shareholder, partner or owner has a share of the company. A manager, officer or director runs it. A registered agent only receives its legal mail." />
      </h3>
      {names.length === 0 && <p className="text-muted-foreground text-xs">The filing names nobody.</p>}
      <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1">
        {names.slice(0, shown).map((name, i) => (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd className="text-muted-foreground">{titles[i]}</dd>
          </Fragment>
        ))}
      </dl>
      {names.length > shown && (
        <button type="button" onClick={() => setShown(shown + MORE)} className="text-muted-foreground hover:text-foreground mt-1.5 text-xs underline">
          Show {int(Math.min(MORE, names.length - shown))} more
        </button>
      )}
    </section>
  );
};

const CardGrid: FC<{
  cards: Cards;
  count: number;
  /** Names to show after the cards, matched to no record. */
  unmatched: string[];
  self: OpenRecord;
  /** The hosts matched to the person or company whose profile it is. */
  hosts: string[];
  /** Names the type, in a section of several. */
  titled: boolean;
}> = ({ cards, count, unmatched, self, hosts, titled }) => {
  const { type, where, roles = [], says } = cards;
  const [shown, setShown] = useState(SHOWN);
  // `previous` keeps the cards on screen while a longer list loads.
  const { previous, error } = useQuery(`SELECT * FROM ${recordsTable(type)} WHERE ${where} ORDER BY ${ORDER[type]} LIMIT ${shown}`);
  const more = Math.min(MORE, count - shown);
  return (
    <div>
      {titled && (
        <h4 className="text-muted-foreground mb-1 text-xs font-medium">
          {RECORDS[type].title} <span className="tabular-nums">({int(count)})</span>
        </h4>
      )}
      {error && <p className="text-destructive text-xs">{error}</p>}
      <ul className={`grid gap-2 ${count + unmatched.length > 1 ? 'sm:grid-cols-2' : ''}`}>
        {previous.map((row) => (
          <RecordCard key={String(row.id)} type={type} row={row} self={self} hosts={hosts} says={says} roles={roles.filter((r) => r.ids.includes(String(row.id))).map((r) => r.name)} />
        ))}
        {unmatched.map((name, i) => (
          <li key={`${i}:${name}`} className="min-w-0 rounded-md border border-dashed border-slate-400 p-3">
            <p className="leading-5 break-words">{name}</p>
            <p className="text-muted-foreground text-xs leading-5">As the Muni's records spell it. Not matched to a person, company or trust yet.</p>
          </li>
        ))}
      </ul>
      {more > 0 && (
        <button type="button" onClick={() => setShown(shown + MORE)} className="text-muted-foreground hover:text-foreground mt-1.5 text-xs underline">
          Show {int(more)} more of {int(count)}
        </button>
      )}
    </div>
  );
};

/** Occupancy, price and earnings, or in words why there are none. `listing` is the one the estimates' explainer works through. */
const Earned: FC<{ type: 'listing' | 'dwelling'; row: Row; listing: string | null }> = ({ type, row, listing }) => {
  const columns = EARNED.map((key) => columnOf(type, key)!);
  if (columns.every((c) => row[c.key] == null)) {
    const off = type === 'listing' && row.is_active === false && on('Last on Airbnb', row.last_seen_date);
    return <p className="text-muted-foreground text-xs">{off ? `${off}.` : emptyField(type, EARNED[0]!, row)}</p>;
  }
  const closed = row.nights_offered === 0;
  return (
      <dl className="grid grid-cols-3 gap-x-3 gap-y-2 text-xs">
        {columns
          .filter((c) => !closed || !c.estimated)
          .map((c) => (
            <div key={c.key} className="flex min-w-0 flex-col justify-between">
              <dt className="text-muted-foreground">{c.estimated ? <Estimated listing={listing}>{c.label}</Estimated> : c.label}</dt>
              <dd className="leading-5">{cardValue(c, row)}</dd>
            </div>
          ))}
        {closed && <p className="text-muted-foreground col-span-2">The host closed all of last month.</p>}
      </dl>
  );
};

/** What a dwelling's card takes from the Airbnb listings of it alone: which they are, who hosts them and what they earn, set apart from what is known of the dwelling itself. */
const FromListings: FC<{ dwelling: Row; hosts: Column[] }> = ({ dwelling, hosts }) => {
  const listings = list(dwelling.listing_ids).slice(0, Number(dwelling.listings_of_it_alone));
  if (listings.length === 0) return null;
  const source = text(dwelling.estimate_listing_id);
  const byRoom = dwelling.str_status === 'listed_rooms';
  return (
    <div className="bg-muted/60 mt-2.5 rounded-md p-2 text-xs">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 leading-5">
        <span className="text-muted-foreground">
          {listings.length === 1 ? 'From its Airbnb listing' : byRoom ? `From its ${listings.length} room listings, added up` : `From the top earner of its ${listings.length} Airbnb listings`}
        </span>
        {(listings.length === 1 || !byRoom) && <RecordBadge type="listing" id={source ?? listings[0]!} />}
      </div>
      {hosts.map((c) => (
        <div key={c.key} className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 leading-5">
          <span className="text-muted-foreground">{list(dwelling.host_ids).length === 1 ? 'Host' : 'Hosts'}</span>
          {cardValue(c, dwelling)}
        </div>
      ))}
      <div className="mt-1.5">
        <Earned type="dwelling" row={dwelling} listing={source} />
      </div>
    </div>
  );
};

interface RecordCardProps {
  type: RecordType;
  row: Row;
  /** The record whose profile the card is in; none on a map. */
  self?: OpenRecord;
  /** The hosts matched to `self`. */
  hosts?: string[];
  says?: ReactNode;
  roles?: string[];
}

/** A linked record's card. Clicking it opens its profile. */
const RecordCard: FC<RecordCardProps> = (props) => (
  <li onClick={() => openRecord(props.type, String(props.row.id))} className="hover:border-primary/60 hover:bg-muted/40 min-w-0 cursor-pointer rounded-md border p-3">
    <CardContent {...props} />
  </li>
);

/** What a record's card says: its name, where or what it is, its categories, who is behind it, then its figures. */
export const CardContent: FC<RecordCardProps> = ({ type, row, self, hosts = [], says, roles = [] }) => {
  const id = String(row.id);
  const name = type === 'registration' ? id : recordName(type, String(row.label));
  const notes = [...roles, ...(row.room ? [`Room ${String(row.room)}`] : []), ...(row.is_active === false ? ['Not active now'] : [])];
  const card = CARDS[type];
  const subtitle = card.subtitle(row);
  const tags = card.tags.flatMap((key) => {
    const column = columnOf(type, key);
    // A license can be 'Active' and still have expired.
    if (type === 'registration' && row.is_active === false) return [];
    return column && row[key] != null && row[key] !== 'Owner not known' ? [column] : [];
  });
  const shown = (keys: readonly string[]) =>
    keys.flatMap((key) => {
      const column = columnOf(type, key);
      if (!column || !(column.appliesTo?.(row) ?? true)) return [];
      // A link back to the profile's own record says nothing new.
      const known = !('to' in column) ? [] : self && typesOf(column.to).includes(self.type) ? [self.id] : column.to === 'host' ? hosts : [];
      const values = list(row[key]);
      if (values.length > 0 && values.every((x) => known.includes(x)) && othersOf(column, row).length === 0) return [];
      const same = SAME_AS[key];
      return same && placed(values) === placed(list(row[same])) ? [] : [column];
    });
  const about = shown(card.about).filter((c) => list(row[c.key]).length > 0 || (c.unlinked && row[c.unlinked.name]) || NONE[type]?.[c.key]);
  // A person with no dwelling of their own may still own a company that has some, which the card names.
  const stats = shown(card.stats).filter((c) => !isPersonOrOrg(type) || Number(row[c.key]) > 0);
  return (
    <>
      <div className="flex items-start gap-2">
        <span className="flex h-5 shrink-0 items-center gap-1.5">
          <TypeIcon type={type} kind={isPersonOrOrg(type) ? String(row.kind) : null} className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openRecord(type, id);
            }}
            className="block max-w-full text-left leading-5 font-semibold break-words hover:underline"
          >
            {name}
          </button>
          {subtitle && <p className="text-muted-foreground text-xs leading-5 break-words">{subtitle}</p>}
        </div>
        <span className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs leading-5">
          {notes.join(' · ')}
          {self && <Proof from={self} to={{ type, id }} name={name} />}
        </span>
      </div>
      {(tags.length > 0 || says) && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {says}
          {tags.map((c) => (
            <span key={c.key} title={c.label} className="flex min-w-0">
              <CardTag column={c} value={String(row[c.key])} />
            </span>
          ))}
        </div>
      )}
      {about.length > 0 && (
        <dl className="mt-2 space-y-1 text-xs">
          {about.map((c) => (
            <div key={c.key} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 leading-5">
              <dt className="text-muted-foreground shrink-0">{c.key === 'listing_ids' ? 'Shown on' : c.label}</dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-1 break-words">{cardValue(c, row)}</dd>
            </div>
          ))}
        </dl>
      )}
      {type === 'dwelling' && <FromListings dwelling={row} hosts={shown(['host_ids'])} />}
      {type === 'listing' ? (
        <div className="mt-2.5 border-t pt-2">
          <Earned type={type} row={row} listing={id} />
        </div>
      ) : stats.length > 0 && (
        <dl className="mt-2.5 grid grid-cols-3 gap-x-3 gap-y-2 border-t pt-2 text-xs">
          {stats.map((c) => (
            <div key={c.key} className="flex min-w-0 flex-col justify-between">
              <dt className="text-muted-foreground">{c.label}</dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-1 leading-5 break-words">{cardValue(c, row)}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
};

/** Links that open a section's records in the explorer's table and map, one per field that holds them. */
const InTables: FC<{ cards: Cards[]; self: OpenRecord; row: Row }> = ({ cards, self, row }) => {
  const links = cards.flatMap(({ type, via = [] }) =>
    via.flatMap((key) => {
      const column = columnOf(self.type, key);
      const n = list(row[key]).length;
      // The explorer narrows by fields that hold a list.
      return column?.kind === 'links' && n > 0 ? [{ key, plural: RECORDS[type].plural, label: via.length > 1 ? column.label : cards.length > 1 ? `${RECORDS[type].title} in table` : 'Open in table', n }] : [];
    }),
  );
  if (links.length === 0) return null;
  return (
    <span className="ml-auto flex flex-wrap justify-end gap-x-3 text-xs font-normal">
      {links.map(({ key, plural, label, n }) => (
        <Link
          key={`${plural}:${key}`}
          to="/explore/{-$type}"
          params={{ type: plural }}
          search={searchOf({ open: [], from: { ...self, via: key } })}
          title={`Show ${n === 1 ? 'it' : `all ${int(n)}`} in the explorer's table and on the map`}
          className="text-primary inline-flex items-center gap-1 whitespace-nowrap hover:underline"
        >
          <Table2 className="h-3.5 w-3.5" aria-hidden />
          {label}
        </Link>
      ))}
    </span>
  );
};
