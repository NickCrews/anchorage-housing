import { Fragment, useEffect, useMemo, useState, type FC } from 'react';
import { int } from '../format';
import type { Bounds } from '../queries/filters';
import { isIn } from '../queries/profile';
import { LayerMap } from '../workspace/LayerMap';
import type { MapLayer } from '../workspace/layerStyle';
import { TYPE_COLOR } from '../workspace/palette';
import { RECORD_SOURCES, type LayerType } from '../workspace/sources';
import { fixedView } from '../workspace/view';
import { queryRows, type Row } from './sql';
import { isPersonOrOrg, RECORDS, type RecordType } from './types';

/** What a person or company is to the records on their map. The color of a mark is its type, and its fill is this. */
const ROLES = [
  { role: 'Owns', fill: 'solid' },
  { role: 'Owns and hosts', fill: 'ringed' },
  { role: 'Hosts', fill: 'hollow' },
  { role: 'Registered', fill: 'solid' },
] as const;
type Role = (typeof ROLES)[number]['role'];

/** The records of one type on the map, and for a person or company, what they are to them. */
interface Group {
  type: LayerType;
  ids: string[];
  role?: Role;
}

/** The fields whose records give a type its place on the map, bottom to top. */
const SHOWN: Partial<Record<RecordType, { type: LayerType; key: string }[]>> = {
  parcel: [{ type: 'parcel', key: 'id' }],
  dwelling: [{ type: 'parcel', key: 'parcel_id' }, { type: 'dwelling', key: 'id' }],
  registration: [{ type: 'parcel', key: 'parcel_id' }, { type: 'registration', key: 'id' }],
  listing: [{ type: 'listing', key: 'id' }],
  host: [{ type: 'listing', key: 'listing_ids' }, { type: 'listing', key: 'cohosted_listing_ids' }],
  filing: [{ type: 'parcel', key: 'parcel_ids' }],
};

/** What `row`'s map shows, bottom to top. */
function groupsOf(type: RecordType, row: Row): Group[] {
  const ids = (key: string) => [...new Set([(row[key] ?? []) as string | string[]].flat().map(String))];
  if (!isPersonOrOrg(type)) return (SHOWN[type] ?? []).map((s) => ({ type: s.type, ids: ids(s.key) })).filter((g) => g.ids.length > 0);
  const byRole = (of: LayerType, owned: string[], hosted: string[]): Group[] => [
    { type: of, role: 'Hosts', ids: hosted.filter((id) => !owned.includes(id)) },
    { type: of, role: 'Owns', ids: owned.filter((id) => !hosted.includes(id)) },
    { type: of, role: 'Owns and hosts', ids: owned.filter((id) => hosted.includes(id)) },
  ];
  const groups: Group[] = [
    { type: 'parcel', role: 'Owns', ids: ids('parcel_ids') },
    ...byRole('dwelling', ids('owned_dwelling_ids'), ids('hosted_dwelling_ids')),
    { type: 'registration', role: 'Registered', ids: ids('registration_ids') },
    ...byRole('listing', ids('owned_listing_ids'), ids('hosted_listing_ids')),
  ];
  return groups.filter((g) => g.ids.length > 0);
}

/** On a person's or company's map, a listing fits inside its dwelling's mark, so both show from afar. */
const SIZE: Record<LayerType, number> = { parcel: 4, dwelling: 9, registration: 6, listing: 4 };

const nameOf = (g: Group) => `${RECORD_SOURCES[g.type].noun} ${g.role ?? ''}`;

/** The layers that draw a group. */
function layersOf(group: Group): MapLayer[] {
  const { type, ids, role } = group;
  const outline = type === 'parcel';
  const chosen = isIn('id', ids);
  // A map tells its layers apart by their nouns.
  const source = { ...RECORD_SOURCES[type], noun: nameOf(group) };
  const color = TYPE_COLOR[type];
  const fill = ROLES.find((r) => r.role === role)?.fill;
  const marks: MapLayer = {
    view: fixedView(source, type === 'listing' ? `${chosen} AND NOT location_is_approximate` : chosen),
    style: { shape: outline ? 'outlines' : 'points', colorBy: null, color, size: role ? SIZE[type] : outline ? 4 : 7, opacity: outline ? 0.4 : 0.9, fill },
  };
  if (type !== 'listing') return [marks];
  const areas: MapLayer = {
    view: fixedView({ ...source, noun: `approximate ${source.noun}` }, `${chosen} AND location_is_approximate`),
    style: { shape: 'points', colorBy: null, color, size: HIDDEN_WITHIN_METERS, inMeters: true, opacity: role ? 0.12 : 0.25 },
  };
  return [areas, marks];
}

/** A group's mark, as the map draws it. */
const Mark: FC<{ group: Group }> = ({ group: { type, role } }) => {
  const color = `rgb(${TYPE_COLOR[type].join(' ')})`;
  const fill = ROLES.find((r) => r.role === role)?.fill;
  return (
    <span
      className={type === 'parcel' ? 'size-3 rounded-[2px] opacity-60' : 'size-3 rounded-full'}
      style={{ background: fill === 'hollow' ? 'white' : color, border: `2.5px solid ${fill === 'ringed' ? 'rgb(15 23 42)' : color}` }}
    />
  );
};

/** What a person's or company's map shows, by what they are to it. Each group can be hidden. */
const RoleKey: FC<{ groups: Group[]; hidden: ReadonlySet<string>; onToggle: (name: string) => void }> = ({ groups, hidden, onToggle }) => (
  <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 text-xs">
    {ROLES.map(({ role }) => {
      const of = groups.filter((g) => g.role === role);
      if (of.length === 0) return null;
      return (
        <Fragment key={role}>
          <span className="font-medium">{role}</span>
          <span className="flex flex-wrap gap-1">
            {of.map((g) => {
              const name = nameOf(g);
              const { noun } = RECORD_SOURCES[g.type];
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={!hidden.has(name)}
                  title={hidden.has(name) ? 'Show on the map' : 'Hide from the map'}
                  className={`hover:bg-muted flex cursor-pointer items-center gap-1.5 rounded border px-1.5 py-0.5 ${hidden.has(name) ? 'line-through opacity-50' : ''}`}
                  onClick={() => onToggle(name)}
                >
                  <Mark group={g} />
                  {int(g.ids.length)} {g.ids.length === 1 ? noun.replace(/s$/, '') : noun}
                </button>
              );
            })}
          </span>
        </Fragment>
      );
    })}
  </div>
);

/** About how far Airbnb moves the pin of a listing whose spot it hides, at most. */
const HIDDEN_WITHIN_METERS = 135;
const METERS_PER_DEGREE = 111_320;

/** What part of the map holds every one of `layers`' records, and all of an area drawn around one; null when none has a place. */
async function boundsOfAll(layers: MapLayer[]): Promise<Bounds | null> {
  const places = layers
    .map(({ view, style }) => `SELECT lng, lat, ${style.inMeters ? style.size / METERS_PER_DEGREE : 0} AS around FROM ${view.source.table} WHERE ${view.predicate}`)
    .join(' UNION ALL ');
  // A degree of longitude is shorter than one of latitude.
  const across = 'around / cos(radians(lat))';
  const [row] = await queryRows(`SELECT min(lng - ${across})::DOUBLE AS west, min(lat - around)::DOUBLE AS south, max(lng + ${across})::DOUBLE AS east, max(lat + around)::DOUBLE AS north FROM (${places})`);
  return row?.west == null ? null : (row as unknown as Bounds);
}

/**
 * Where a record is: its own place, or for a host, person or company, the
 * places of what they have. A listing whose exact spot is unknown is a circle
 * it is somewhere inside.
 */
export const RecordMap: FC<{ type: RecordType; row: Row }> = ({ type, row }) => {
  const groups = useMemo(() => groupsOf(type, row), [type, row]);
  const layers = useMemo(() => groups.flatMap(layersOf), [groups]);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const shown = useMemo(
    () => groups.flatMap((g) => layersOf(g).map((layer) => ({ ...layer, visible: !hidden.has(nameOf(g)) }))),
    [groups, hidden],
  );
  const toggle = (name: string) => setHidden((now) => new Set(now.has(name) ? [...now].filter((n) => n !== name) : [...now, name]));
  const [fit, setFit] = useState<Bounds | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    (layers.length ? boundsOfAll(layers) : Promise.resolve(null)).then(
      (bounds) => live && setFit(bounds),
      () => live && setFit(null),
    );
    return () => {
      live = false;
    };
  }, [layers]);

  if (!SHOWN[type] && !isPersonOrOrg(type)) return null;
  if (fit === null) return <p className="text-muted-foreground mb-4 text-xs">This {RECORDS[type].singular.toLowerCase()} has no known location.</p>;
  return (
    <div className="mb-5">
      <div className={`bg-muted relative overflow-hidden rounded-md border ${isPersonOrOrg(type) ? 'h-80' : 'h-64'}`}>{fit && <LayerMap layers={shown} fit={fit} legend={false} />}</div>
      {isPersonOrOrg(type) && <RoleKey groups={groups} hidden={hidden} onToggle={toggle} />}
      {type === 'listing' && row.location_is_approximate === true && (
        <p className="text-muted-foreground mt-1 text-xs">Somewhere in this circle. Airbnb hides the exact spot, and the listing leads to no registered address.</p>
      )}
    </div>
  );
};
