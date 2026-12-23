import { Link } from '@tanstack/react-router';
import { Table2 } from 'lucide-react';
import { Fragment, useMemo, useState, type FC, type ReactNode } from 'react';

import { InfoTip } from '../components/InfoTip';
import { Estimated } from '../estimates/Estimated';
import { int } from '../format';
import { titleCaseAddress } from './address';
import { MatchedBecause, EvidenceText, NamesMatched } from './Evidence';
import { recordName, renderValue, Tag, TypeIcon } from './Badge';
import { openRecord, searchOf, type OpenRecord } from './route';
import { sqlString, useQuery, type Row } from './sql';
import { RECORDS, type Column, type RecordType } from './types';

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
  /** How the link to each is known, under its card. */
  evidence?: (id: string) => ReactNode;
}

/** One group of a profile's linked records, under a heading. */
interface Section {
  title: string;
  help: string;
  cards: Cards[];
  /** Why it has no records; a section without a reason is left out when empty. */
  empty?: ReactNode;
}

/** What a card says under the record's name. */
interface Card {
  /** Where or what the record is, in a line under its name. */
  subtitle: (row: Row) => string | null;
  /** Categories that need no label, as tags. */
  tags: (row: Row) => readonly string[];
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

const CARDS: Record<RecordType, Card> = {
  parcel: {
    subtitle: (row) => line('Parcel ' + String(row.id), text(row.land_use)),
    tags: () => ['parcel_type'],
    about: ['owner_entity_ids'],
    stats: ['has_homeowner_exemption', 'living_units', 'appraised_total_value', 'zoning_district', 'owner_city'],
  },
  dwelling: {
    subtitle: (row) => line(text(row.community_council), bedrooms(row.bedrooms)),
    tags: () => ['str_status'],
    about: ['host_ids'],
    stats: EARNED,
  },
  listing: {
    subtitle: (row) => line(address(row.address), text(row.community_council)),
    tags: () => ['listing_kind', 'bedrooms', 'registration'],
    about: ['host_id'],
    stats: EARNED,
  },
  registration: { subtitle: (row) => address(row.label === row.id ? null : row.label), tags: () => ['status'], about: ['registrant_entity_ids'], stats: ['issued_date', 'expires_date'] },
  host: { subtitle: (row) => (row.hosting_started_year == null ? null : `Hosting since ${String(row.hosting_started_year)}`), tags: () => [], about: ['host_entity_ids'], stats: ['active_listings'] },
  entity: {
    subtitle: () => null,
    // A person's icon and places say what they are.
    tags: (row) => (row.kind === 'person' ? [] : ['kind']),
    about: ['owner_ids', 'trustee_ids', 'manager_ids', 'votes_in', 'voter_mail_in', 'owner_mail_in', 'office_in', 'license_mail_in'],
    stats: ['dwellings', 'living_units'],
  },
  filing: { subtitle: (row) => `Entity number ${String(row.id)}`, tags: () => ['status', 'entity_type'], about: ['physical_address', 'mailing_address'], stats: ['formed_date'] },
};

/** Most relevant first: what is on Airbnb or registered now, then by name. */
const ORDER: Record<RecordType, string> = {
  parcel: 'living_units DESC NULLS LAST, label, id',
  dwelling: `str_status = 'none', label, id`,
  listing: 'is_active DESC, label, id',
  registration: 'is_active DESC, id DESC',
  host: 'active_listings DESC, label, id',
  entity: 'label, id',
  filing: 'label, id',
};

const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value == null ? [] : [String(value)]);
const isIn = (column: string, ids: string[]) => (ids.length ? `coalesce(${column} IN (${ids.map(sqlString).join(', ')}), false)` : 'false');
const columnOf = (type: RecordType, key: string): Column | undefined => [...RECORDS[type].columns, ...RECORDS[type].details].find((c) => c.key === key);

/** The reason a field gives for being empty, as the table shows it. */
const emptyField = (type: RecordType, key: string, row: Row): string | undefined => {
  const reason = columnOf(type, key)?.empty;
  return typeof reason === 'function' ? reason(row) : reason;
};

/** The sections of each type's profile. */
function sectionsOf(type: RecordType, id: string, row: Row): Section[] {
  /** The records one field links to, titled and explained as the field is. */
  const field = (key: string, { optional = false, evidence }: { optional?: boolean; evidence?: Cards['evidence'] } = {}): Section => {
    const column = columnOf(type, key);
    if (column?.kind !== 'link' && column?.kind !== 'links') throw new Error(`${type}.${key} links to no records`);
    return {
      title: column.label,
      help: column.help,
      cards: [{ type: column.to, where: isIn('id', list(row[key])), via: [key], evidence }],
      empty: optional ? undefined : emptyField(type, key, row),
    };
  };
  /** Links to people and companies, each with why its name in `source` is taken for them. */
  const because = (source: string): Cards['evidence'] => (entity) => <MatchedBecause source={source} record={id} entity={entity} />;
  /** An owner or registrant: the record a reviewer matched, or else the name the source gives. */
  const matched = (key: string, source: string): Section => {
    const section = field(key, { evidence: because(source) });
    const column = columnOf(type, key)!;
    const name = column.unlinked && row[column.unlinked.name];
    if (!name) return section;
    return {
      ...section,
      empty: (
        <>
          <span className="mb-1.5 flex text-sm">{renderValue(column, [], row, true)}</span>
          {section.empty}
        </>
      ),
    };
  };
  /** What one person or company is to others, each with what the link rests on. */
  const role = (key: string): Section => {
    const notes = columnOf(type, key)?.notes ?? '';
    return field(key, { optional: true, evidence: (other) => <EvidenceText note={list(row[notes])[list(row[key]).indexOf(other)] ?? ''} /> });
  };
  /** The records an entity owns, hosts or both, once each. */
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
      return { type: to, where: `id IN (SELECT id FROM records_places WHERE type = '${to}' AND ${where}) AND NOT ${isIn('id', shown)}` };
    };
    const here = isIn('dwelling_id', dwellings);
    const elsewhere = `parcel_id IN (${parcels}) AND NOT ${here}`;
    return [
      {
        title: 'Also at this dwelling',
        help: 'Other Airbnb listings and registrations of the same dwelling, such as one for each bedroom.',
        cards: [others('listing', here), others('registration', here)],
      },
      {
        title: 'Also at this parcel',
        help: 'Other dwellings known on the same parcel, and the listings and registrations there that are not of this dwelling.',
        cards: [others('dwelling', elsewhere), others('listing', elsewhere), others('registration', elsewhere)],
      },
    ];
  };

  switch (type) {
    case 'listing': {
      const dwellings = [...list(row.dwelling_ids), ...list(row.covers_dwelling_ids)];
      const registration = list(row.registration_id);
      // A decision can place a listing somewhere other than its registration, so that is only a fallback.
      const parcels = `SELECT parcel_id FROM records_places WHERE ${dwellings.length ? `type = 'dwelling' AND ${isIn('id', dwellings)}` : `type = 'registration' AND ${isIn('id', registration)}`}`;
      return [
        {
          ...field('registration_id'),
          empty: registration.length ? `The listing shows ${registration[0]}, which is not on file with the Muni. It may be a typo or a new registration.` : emptyField(type, 'registration_id', row),
        },
        field('dwelling_ids'),
        field('covers_dwelling_ids', { optional: true }),
        {
          title: 'Parcel',
          help: 'The parcel the listing’s dwelling is on, or the one its registration names if it was traced to no dwelling.',
          cards: [{ type: 'parcel', where: `id IN (${parcels})` }],
          empty: 'The parcel comes from the dwelling or the registration, and neither leads to one.',
        },
        field('host_id'),
        ...neighbors(dwellings, parcels, { dwelling: dwellings, registration }),
      ];
    }
    case 'registration': {
      const dwellings = list(row.dwelling_ids);
      const parcels = `SELECT parcel_id FROM records_places WHERE type = 'registration' AND id = ${sqlString(id)}`;
      return [
        field('listing_ids'),
        field('dwelling_ids'),
        {
          title: 'Parcel',
          help: 'The parcel the license names, and the one its dwelling is on if that differs.',
          cards: [{ type: 'parcel', where: `(id IN (${parcels}) OR ${isIn('id', list(row.parcel_id))})` }],
          empty: emptyField(type, 'parcel_id', row),
        },
        matched('registrant_entity_ids', 'registrations'),
        ...neighbors(dwellings, parcels, { dwelling: dwellings, listing: list(row.listing_ids) }),
      ];
    }
    case 'dwelling': {
      const linked = { listing: [...list(row.listing_ids), ...list(row.covering_listing_ids)], registration: list(row.registration_ids) };
      const others = neighbors([id], row.parcel_id == null ? 'NULL' : sqlString(String(row.parcel_id)), linked);
      return [
        field('listing_ids'),
        field('covering_listing_ids', { optional: true }),
        field('registration_ids'),
        field('host_ids', { optional: true }),
        field('parcel_id'),
        ...others,
      ];
    }
    case 'parcel': {
      const here = (to: RecordType) => `id IN (SELECT id FROM records_places WHERE type = '${to}' AND parcel_id = ${sqlString(id)})`;
      return [
        matched('owner_entity_ids', 'property_parcels'),
        field('filing_ids', { optional: true }),
        field('dwelling_ids'),
        {
          title: 'Listings',
          help: 'Active Airbnb listings of the dwellings on the parcel.',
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
      return [field('host_entity_ids', { evidence: because('hosts') }), field('listing_ids'), field('dwelling_ids')];
    case 'entity':
      return [
        ...['owner_ids', 'trustee_ids', 'manager_ids', 'owner_of_ids', 'trustee_of_ids', 'manager_of_ids'].map(role),
        field('filing_ids', { optional: row.kind !== 'company' }),
        field('host_ids'),
        field('parcel_ids'),
        ownedOrHosted('dwelling', 'Dwellings', 'Dwellings on parcels it owns, and dwellings with an active Airbnb listing run from one of its Airbnb profiles.', 'owned_dwelling_ids', 'hosted_dwelling_ids'),
        ownedOrHosted('listing', 'Listings', 'Active Airbnb listings of dwellings it owns, whoever runs them, and those run from its Airbnb profiles, whoever owns the dwelling.', 'owned_listing_ids', 'hosted_listing_ids'),
        field('registration_ids'),
        role('connected_ids'),
      ];
    case 'filing':
      return [field('entity_ids'), field('official_ids'), field('parcel_ids')];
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
      {type === 'entity' && <NamesMatched id={id} />}
    </>
  );
};

const LinkedSection: FC<{ section: Section; self: OpenRecord; row: Row }> = ({ section, self, row }) => {
  const { title, help, cards, empty } = section;
  const { rows, loading, error } = useQuery(
    cards.map(({ type, where }) => `SELECT '${type}' AS type, count(*)::INTEGER AS n FROM records_${RECORDS[type].plural} WHERE ${where}`).join(' UNION ALL '),
  );
  const found = cards.flatMap((c) => {
    const n = Number(rows.find((r) => r.type === c.type)?.n ?? 0);
    return n > 0 ? [{ ...c, n }] : [];
  });
  if (!error && found.length === 0 && (loading || !empty)) return null;
  const total = found.reduce((sum, c) => sum + c.n, 0);
  return (
    <section className="mt-6">
      <h3 className="mb-2 flex items-center gap-1.5 border-b pb-1 font-semibold">
        {title}
        {total > 1 && <span className="text-muted-foreground font-normal tabular-nums">{int(total)}</span>}
        <InfoTip label={title} text={help} />
        <InTables cards={cards} self={self} row={row} />
      </h3>
      {error ? (
        <p className="text-destructive text-xs">{error}</p>
      ) : found.length === 0 ? (
        <div className="text-muted-foreground text-xs leading-relaxed">{empty}</div>
      ) : (
        <div className="space-y-3">
          {found.map((c) => (
            <CardGrid key={c.type} cards={c} count={c.n} self={self} titled={cards.length > 1} />
          ))}
        </div>
      )}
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

const CardGrid: FC<{ cards: Cards; count: number; self: OpenRecord; /** Names the type, in a section of several. */ titled: boolean }> = ({ cards, count, self, titled }) => {
  const { type, where, roles = [], evidence } = cards;
  const [shown, setShown] = useState(SHOWN);
  // `previous` keeps the cards on screen while a longer list loads.
  const { previous, error } = useQuery(`SELECT * FROM records_${RECORDS[type].plural} WHERE ${where} ORDER BY ${ORDER[type]} LIMIT ${shown}`);
  const more = Math.min(MORE, count - shown);
  return (
    <div>
      {titled && (
        <h4 className="text-muted-foreground mb-1 text-xs font-medium">
          {RECORDS[type].title} <span className="tabular-nums">({int(count)})</span>
        </h4>
      )}
      {error && <p className="text-destructive text-xs">{error}</p>}
      <ul className={`grid gap-2 ${count > 1 ? 'sm:grid-cols-2' : ''}`}>
        {previous.map((row) => (
          <RecordCard key={String(row.id)} type={type} row={row} self={self} roles={roles.filter((r) => r.ids.includes(String(row.id))).map((r) => r.name)} evidence={evidence?.(String(row.id))} />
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

/** A linked record: its name, where or what it is, its categories, who is behind it, then its figures. Clicking it opens its profile. */
const RecordCard: FC<{ type: RecordType; row: Row; self: OpenRecord; roles: string[]; evidence: ReactNode }> = ({ type, row, self, roles, evidence }) => {
  const id = String(row.id);
  const name = type === 'registration' ? id : recordName(type, String(row.label));
  const notes = [...roles, ...(row.room ? [`Room ${String(row.room)}`] : []), ...(row.is_active === false ? ['Not active now'] : [])];
  const card = CARDS[type];
  const subtitle = card.subtitle(row);
  const tags = card.tags(row).flatMap((key) => {
    const column = columnOf(type, key);
    return column && row[key] != null ? [column] : [];
  });
  const shown = (keys: readonly string[]) =>
    keys.flatMap((key) => {
      const column = columnOf(type, key);
      if (!column || !(column.appliesTo?.(row) ?? true)) return [];
      // A link back to the profile's own record says nothing new.
      const links = 'to' in column && column.to === self.type ? list(row[key]) : [];
      return links.length > 0 && links.every((x) => x === self.id) ? [] : [column];
    });
  const about = shown(card.about).filter((c) => list(row[c.key]).length > 0 || (c.unlinked && row[c.unlinked.name]));
  const stats = shown(card.stats);
  // A dwelling's figures are those of one of its listings.
  const estimateOf = type === 'listing' ? id : text(row.estimate_listing_id);
  const open = () => openRecord(type, id);
  return (
    <li onClick={open} className="hover:border-primary/60 hover:bg-muted/40 min-w-0 cursor-pointer rounded-md border p-3">
      <div className="flex items-start gap-2">
        <TypeIcon type={type} kind={type === 'entity' ? String(row.kind) : null} className="mt-0.5 h-4 w-4" />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              open();
            }}
            className="block max-w-full text-left leading-5 font-semibold break-words hover:underline"
          >
            {name}
          </button>
          {subtitle && <p className="text-muted-foreground text-xs leading-5 break-words">{subtitle}</p>}
        </div>
        {notes.length > 0 && <span className="text-muted-foreground shrink-0 text-xs leading-5">{notes.join(' · ')}</span>}
      </div>
      {tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {tags.map((c) => (
            <span key={c.key} title={c.label} className="flex min-w-0">
              <Tag column={c} value={String(row[c.key])} />
            </span>
          ))}
        </div>
      )}
      {about.length > 0 && (
        <dl className="mt-2 space-y-1 text-xs">
          {about.map((c) => (
            <div key={c.key} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 leading-5">
              <dt className="text-muted-foreground shrink-0">{c.label}</dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-1 break-words">{renderValue(c, row[c.key], row, true)}</dd>
            </div>
          ))}
        </dl>
      )}
      {stats.length > 0 && (
        <dl className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-x-3 gap-y-2 border-t pt-2 text-xs">
          {stats.map((c) => (
            <div key={c.key} className="min-w-0">
              <dt className="text-muted-foreground">{c.estimated ? <Estimated listing={estimateOf}>{c.label}</Estimated> : c.label}</dt>
              <dd className="flex min-w-0 flex-wrap items-center gap-1 leading-5 break-words">{renderValue(c, row[c.key], row, true)}</dd>
            </div>
          ))}
        </dl>
      )}
      {evidence && (
        <p className="mt-2 border-t pt-2 text-xs leading-6 break-words">
          <span className="text-muted-foreground">How we know: </span>
          {evidence}
        </p>
      )}
    </li>
  );
};

/** Links that open a section's records in the explorer's table and map, one per field that holds them. */
const InTables: FC<{ cards: Cards[]; self: OpenRecord; row: Row }> = ({ cards, self, row }) => {
  const links = cards.flatMap(({ type, via = [] }) =>
    via.flatMap((key) => {
      const column = columnOf(self.type, key);
      const n = list(row[key]).length;
      // The explorer narrows by fields that hold a list.
      return column?.kind === 'links' && n > 0 ? [{ key, plural: RECORDS[type].plural, label: via.length > 1 ? column.label : 'Open in table', n }] : [];
    }),
  );
  if (links.length === 0) return null;
  return (
    <span className="ml-auto flex flex-wrap justify-end gap-x-3 text-xs font-normal">
      {links.map(({ key, plural, label, n }) => (
        <Link
          key={key}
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
