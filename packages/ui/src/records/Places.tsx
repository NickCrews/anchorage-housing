import { Link } from '@tanstack/react-router';
import { Table2 } from 'lucide-react';
import { useMemo, useState, type FC, type ReactNode } from 'react';

import { InfoTip } from '../components/InfoTip';
import { int } from '../format';
import { RecordBadge, TypeIcon } from './Badge';
import { searchOf, type OpenRecord } from './route';
import { sqlString, useQuery, type Row } from './sql';
import { RECORDS, type RecordType } from './types';

/** How many parcels, dwellings or records one level shows before the reader asks for the rest. */
const SHOWN = 10;

/** A row of `records_places`: a record and the dwelling and parcel it is in. */
interface Place {
  type: 'parcel' | 'dwelling' | 'listing' | 'registration';
  id: string;
  label: string;
  dwelling_id: string | null;
  parcel_id: string | null;
  room: string | null;
  host_id: string | null;
  /** Who hosts the listing or made the registration. */
  entity_ids: string[];
  /** The dwellings a listing rents together. */
  covers: string[];
  owner_name: string | null;
  owner_entity_ids: string[] | null;
}

interface DwellingNode {
  id: string;
  label: string;
  records: Place[];
}

interface ParcelNode {
  /** Null for the records on no known parcel. */
  id: string | null;
  label: string;
  owner: Pick<Place, 'owner_name' | 'owner_entity_ids'>;
  dwellings: DwellingNode[];
  /** Listings and registrations tied to no single dwelling. */
  records: Place[];
}

/** One labeled tree of a profile. */
interface Group {
  title: string;
  help: string;
  /** Which rows of `records_places` it holds. */
  where: string;
  /** Fields of the record that hold the same records, to open in the explorer's tables. */
  fields: string[];
  /** Leaves out who hosts each listing, for a tree of one host's listings. */
  hideHost?: boolean;
  /** Leaves out who owns each parcel, for a tree of one owner's parcels. */
  hideOwner?: boolean;
  /** What to say below the tree, or in place of an empty one. Null leaves an empty group out. */
  note?: (places: Place[]) => ReactNode;
}

const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value == null ? [] : [String(value)]);
const isIn = (column: string, ids: string[]) => (ids.length ? `coalesce(${column} IN (${ids.map(sqlString).join(', ')}), false)` : 'false');
const countOf = (places: Place[], type: Place['type']) => places.filter((p) => p.type === type).length;

/** The reason a field gives for being empty, as the table shows it. */
const emptyField = (type: RecordType, key: string, row: Row): ReactNode => {
  const reason = RECORDS[type].columns.find((c) => c.key === key)?.empty;
  return typeof reason === 'function' ? reason(row) : reason;
};

/** The trees of each type's profile. */
function groupsOf(type: RecordType, id: string, row: Row): Group[] {
  switch (type) {
    case 'entity': {
      const owned = list(row.parcel_ids);
      const hosted = list(row.hosted_listing_ids);
      const elsewhere = `NOT ${isIn('parcel_id', owned)}`;
      const hostedDwellings = list(row.hosted_dwelling_ids);
      return [
        {
          title: 'Owns',
          help: "Parcels whose owner of record a reviewer matched to this name, with every dwelling known on them and each dwelling's listings and registrations, whoever runs them.",
          where: isIn('parcel_id', owned),
          fields: ['parcel_ids', 'owned_dwelling_ids', 'owned_listing_ids'],
          hideOwner: true,
          note: (places) => (places.length ? null : emptyField(type, 'parcel_ids', row)),
        },
        {
          title: owned.length ? 'Also hosts' : 'Hosts',
          help: 'Active Airbnb listings run from its Airbnb profiles on parcels it is not known to own, with the registrations of the same dwellings.',
          where: `${elsewhere} AND ((type = 'listing' AND ${isIn('id', hosted)}) OR (type = 'registration' AND ${isIn('dwelling_id', hostedDwellings)}))`,
          fields: ['hosted_dwelling_ids', 'hosted_listing_ids'],
          hideHost: true,
          note: (places) => {
            const own = hosted.length - countOf(places, 'listing');
            if (hosted.length === 0) return emptyField(type, 'hosted_listing_ids', row);
            return own > 0 ? `${own === hosted.length ? 'All' : 'Another'} ${int(own)} of the listings it hosts are at places it owns, above.` : null;
          },
        },
        {
          title: owned.length || hosted.length ? 'Also registered' : 'Registered',
          help: 'Short-term rental registrations made under its name for places it is not known to own or host, with the listings of the same dwellings.',
          where: `${elsewhere} AND NOT ${isIn('dwelling_id', hostedDwellings)} AND (
            (type = 'registration' AND ${isIn('id', list(row.registration_ids))})
            OR (type = 'listing' AND dwelling_id IN (SELECT dwelling_id FROM records_places WHERE type = 'registration' AND ${isIn('id', list(row.registration_ids))})))`,
          fields: ['registration_ids'],
        },
      ];
    }
    case 'host':
      return [
        {
          title: 'Hosts',
          help: "The host's listings in the Muni, active or not, by the parcel and dwelling each is in.",
          where: `type = 'listing' AND ${isIn('id', list(row.listing_ids))}`,
          fields: ['dwelling_ids', 'listing_ids'],
          hideHost: true,
          note: (places) => (places.length ? null : emptyField(type, 'listing_ids', row)),
        },
      ];
    case 'parcel':
      return [
        {
          title: 'On it',
          help: "The dwellings known on the parcel, with each one's Airbnb listings and registrations.",
          where: `parcel_id = ${sqlString(id)}`,
          fields: ['dwelling_ids', 'registration_ids'],
          hideOwner: true,
          note: (places) => (countOf(places, 'dwelling') ? null : emptyField(type, 'dwelling_ids', row)),
        },
      ];
    case 'dwelling':
      return [
        {
          title: 'Place',
          help: "The parcel the dwelling is on, and the dwelling's own Airbnb listings and registrations. A listing that rents it together with other dwellings is beside it.",
          where: `dwelling_id = ${sqlString(id)} OR (type = 'listing' AND ${isIn('id', list(row.covering_listing_ids))})`,
          fields: ['listing_ids', 'registration_ids', 'host_ids'],
          note: (places) => (
            <>
              {countOf(places, 'listing') === 0 && <p>{emptyField(type, 'listing_ids', row)}</p>}
              {countOf(places, 'registration') === 0 && <p>{emptyField(type, 'registration_ids', row)}</p>}
              {row.parcel_id == null && <p>{emptyField(type, 'parcel_id', row)}</p>}
            </>
          ),
        },
      ];
    case 'listing': {
      const dwellings = [...list(row.dwelling_ids), ...list(row.covers_dwelling_ids)];
      return [
        {
          title: 'Place',
          help: 'The parcel and dwelling the listing is in, with the other listings and registrations of the same dwelling. Found mainly through the registration number, so a wrong number gives a wrong place.',
          where: `(type = 'listing' AND id = ${sqlString(id)}) OR ${isIn('dwelling_id', dwellings)}`,
          fields: [],
          note: () => (dwellings.length ? null : emptyField(type, 'dwelling_ids', row)),
        },
      ];
    }
    case 'registration': {
      const dwellings = list(row.dwelling_ids);
      return [
        {
          title: 'Place',
          help: 'The parcel and dwelling at the registered address, with the listings and other registrations of the same dwelling.',
          where: `(type = 'registration' AND id = ${sqlString(id)}) OR ${isIn('dwelling_id', dwellings)}`,
          fields: [],
          note: () => (dwellings.length ? null : emptyField(type, 'dwelling_ids', row)),
        },
      ];
    }
  }
}

const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'en', { numeric: true });

/** Nests places as parcels, their dwellings and the dwellings' records. Those with the most listings and registrations come first. */
function nest(places: Place[]): ParcelNode[] {
  const parcels = new Map<string | null, ParcelNode>();
  const dwellings = new Map<string, DwellingNode>();
  for (const place of places) {
    let parcel = parcels.get(place.parcel_id);
    if (!parcel) {
      parcel = { id: place.parcel_id, label: '', owner: place, dwellings: [], records: [] };
      parcels.set(place.parcel_id, parcel);
    }
    if (place.type === 'parcel') {
      parcel.label = place.label;
      continue;
    }
    let dwelling = place.dwelling_id === null ? null : dwellings.get(place.dwelling_id);
    if (place.dwelling_id !== null && !dwelling) {
      dwelling = { id: place.dwelling_id, label: '', records: [] };
      dwellings.set(place.dwelling_id, dwelling);
      parcel.dwellings.push(dwelling);
    }
    if (place.type === 'dwelling') dwelling!.label = place.label;
    else (dwelling ?? parcel).records.push(place);
  }
  const size = (p: ParcelNode) => p.records.length + p.dwellings.reduce((n, d) => n + d.records.length, 0);
  for (const parcel of parcels.values()) parcel.dwellings.sort((a, b) => b.records.length - a.records.length || byLabel(a, b));
  return [...parcels.values()].sort((a, b) => Number(a.id === null) - Number(b.id === null) || size(b) - size(a) || byLabel(a, b));
}

/** The records linked to a profile's record, nested by the parcel and dwelling they are in. */
export const Places: FC<{ type: RecordType; id: string; row: Row }> = ({ type, id, row }) => {
  const groups = useMemo(() => groupsOf(type, id, row), [type, id, row]);
  return groups.map((group) => <PlaceGroup key={group.title} group={group} self={{ type, id }} row={row} />);
};

const PlaceGroup: FC<{ group: Group; self: OpenRecord; row: Row }> = ({ group, self, row }) => {
  // A parcel or dwelling that holds a chosen record comes with it, for its name.
  const { rows, loading, error } = useQuery(
    `WITH chosen AS (SELECT * FROM records_places WHERE ${group.where}),
     held AS (
       SELECT * FROM chosen
       UNION
       SELECT * FROM records_places WHERE type = 'dwelling' AND id IN (SELECT dwelling_id FROM chosen)
       UNION
       SELECT * FROM records_places WHERE type = 'parcel' AND id IN (SELECT parcel_id FROM chosen)
     )
     SELECT h.*, p.owner_name, p.owner_entity_ids FROM held h LEFT JOIN records_parcels p ON p.id = h.parcel_id
     ORDER BY h.active DESC, h.type, h.label, h.id`,
  );
  const places = rows as unknown as Place[];
  const parcels = useMemo(() => nest(places), [places]);
  if (!loading && !error && places.length === 0 && !group.note) return null;
  const note = loading ? null : group.note?.(places);
  return (
    <>
      <dt className="text-muted-foreground flex items-start gap-1.5 pt-0.5">
        {group.title}
        <span className="mt-0.5 flex">
          <InfoTip label={group.title} text={group.help} />
        </span>
      </dt>
      <dd className="mb-3 min-w-0">
        {error ? (
          <p className="text-destructive text-xs">{error}</p>
        ) : loading ? (
          <p className="text-muted-foreground text-xs">Loading…</p>
        ) : (
          <Level items={parcels} render={(parcel) => <ParcelItem key={parcel.id} parcel={parcel} group={group} self={self} />} top />
        )}
        {note && <div className="text-muted-foreground mt-1 text-xs leading-relaxed">{note}</div>}
        {!loading && <InTables fields={group.fields} self={self} row={row} />}
      </dd>
    </>
  );
};

/** One level of the tree, its items hanging off a line; the first few until the reader asks for the rest. */
function Level<T>({ items, render, top = false }: { items: T[]; render: (item: T) => ReactNode; top?: boolean }): ReactNode {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  return (
    <ul className={top ? 'space-y-2' : 'mt-1 ml-2.5 space-y-1 border-l pl-3'}>
      {(all ? items : items.slice(0, SHOWN)).map(render)}
      {!all && items.length > SHOWN && (
        <li>
          <button type="button" onClick={() => setAll(true)} className="text-muted-foreground hover:text-foreground text-xs underline">
            and {int(items.length - SHOWN)} more
          </button>
        </li>
      )}
    </ul>
  );
}

const ROW = 'flex min-w-0 flex-wrap items-center gap-1';

/** The record's badge, or for the one whose profile this is, words that say so. */
const Node: FC<{ type: RecordType; id: string; self: OpenRecord }> = ({ type, id, self }) =>
  type === self.type && id === self.id ? (
    <span className="bg-muted inline-flex items-center gap-1 rounded border border-transparent px-1.5 py-px text-xs leading-5 font-medium">
      <TypeIcon type={type} />
      This {type}
    </span>
  ) : (
    <RecordBadge type={type} id={id} />
  );

/** "owned by" and the like, before a badge or a name. */
const By: FC<{ children: ReactNode }> = ({ children }) => <span className="text-muted-foreground pl-1 text-xs">{children}</span>;

type ItemProps = { group: Group; self: OpenRecord };

const ParcelItem: FC<{ parcel: ParcelNode } & ItemProps> = ({ parcel, group, self }) => {
  const { id, owner, dwellings, records } = parcel;
  // A house and its lot share a line, since they share an address.
  const only = id !== null && dwellings.length === 1 && records.length === 0 ? dwellings[0]! : null;
  const owners = owner.owner_entity_ids ?? [];
  const rest = (
    <>
      <Level items={records} render={(record) => <RecordItem key={record.id} record={record} group={group} self={self} />} />
      <Level items={dwellings} render={(dwelling) => <DwellingItem key={dwelling.id} dwelling={dwelling} group={group} self={self} />} />
    </>
  );
  return (
    <li>
      <div className={ROW}>
        {id === null ? <span className="text-muted-foreground text-xs">{dwellings.length ? 'No parcel linked' : 'Not traced to a parcel'}</span> : <Node type="parcel" id={id} self={self} />}
        {only && (
          <>
            <span className="text-muted-foreground" aria-hidden>
              ›
            </span>
            <Node type="dwelling" id={only.id} self={self} />
          </>
        )}
        {id !== null && !group.hideOwner && (owners.length > 0 || owner.owner_name) && (
          <>
            <By>owned by</By>
            {owners.length > 0 ? owners.map((e) => <RecordBadge key={e} type="entity" id={e} />) : <span className="text-xs">{owner.owner_name}</span>}
          </>
        )}
      </div>
      {only ? <Level items={only.records} render={(record) => <RecordItem key={record.id} record={record} group={group} self={self} />} /> : rest}
    </li>
  );
};

const DwellingItem: FC<{ dwelling: DwellingNode } & ItemProps> = ({ dwelling, group, self }) => (
  <li>
    <div className={ROW}>
      <Node type="dwelling" id={dwelling.id} self={self} />
    </div>
    <Level items={dwelling.records} render={(record) => <RecordItem key={record.id} record={record} group={group} self={self} />} />
  </li>
);

const RecordItem: FC<{ record: Place } & ItemProps> = ({ record, group, self }) => {
  const { type, id, room, host_id: host, entity_ids: entities, covers } = record;
  const mine = (e: string) => self.type === 'entity' && self.id === e;
  const hidden = type === 'listing' && group.hideHost;
  const showHost = host !== null && !hidden;
  // A host's badge already names the profile's own person or company.
  const named = hidden ? [] : entities.filter((e) => !(type === 'listing' && mine(e)));
  return (
    <li className={ROW}>
      <Node type={type} id={id} self={self} />
      {room && <By>room {room}</By>}
      {covers.length > 0 && <By>rents several dwellings together</By>}
      {(showHost || named.length > 0) && <By>{type === 'listing' ? 'hosted by' : 'registered by'}</By>}
      {showHost && <RecordBadge type="host" id={host} />}
      {named.map((e) =>
        mine(e) ? (
          <span key={e} className="text-muted-foreground text-xs">
            them
          </span>
        ) : (
          <RecordBadge key={e} type="entity" id={e} />
        ),
      )}
    </li>
  );
};

/** Links that open the tree's records in the explorer's tables, one per type. */
const InTables: FC<{ fields: string[]; self: OpenRecord; row: Row }> = ({ fields, self, row }) => {
  const links = fields.flatMap((key) => {
    const column = RECORDS[self.type].columns.find((c) => c.key === key);
    const n = list(row[key]).length;
    return column?.kind === 'links' && n > 0 ? [{ key, to: RECORDS[column.to], label: column.label, n }] : [];
  });
  if (links.length === 0) return null;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-1 text-xs">
      <span className="text-muted-foreground">Open in a table:</span>
      {links.map(({ key, to, label, n }) => (
        <Link
          key={key}
          to="/explore/{-$type}"
          params={{ type: to.plural }}
          search={searchOf({ open: [], from: { ...self, via: key } })}
          className="text-primary hover:bg-muted inline-flex items-center gap-1 rounded border px-1.5 py-px leading-5 whitespace-nowrap"
        >
          <Table2 className="h-3.5 w-3.5" aria-hidden />
          {label} ({int(n)})
        </Link>
      ))}
    </p>
  );
};
