import { sqlLiteral } from '@anchorage-housing/utils/sql';
import { useEffect, useState, type FC, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { int } from '../format';
import { recordName, renderValue, TypeIcon } from '../records/Badge';
import { CardContent } from '../records/Linked';
import { useQuery, type Row } from '../records/sql';
import { ident } from '../queries/filters';
import { RECORD_SOURCES } from './sources';
import { columnOf, type Source } from './view';

/** What the pointer is over on a map. */
export interface Mark {
  source: Source;
  /** Whether it is a community council's total, rather than one of the source's rows. */
  council: boolean;
  id: string;
  name: string;
  /** How many records it stands for. */
  count: number;
  /** Where on the screen the pointer came onto it. */
  at: { x: number; y: number };
}

const WIDTH = 340;
/** Between the card and the pointer, and the card and the window's edge. */
const GAP = 12;
/** How long the pointer rests on a mark before its card is read, so crossing many marks runs no queries. */
const REST_MS = 60;

/** The card beside the pointer, on the sides of it with more room. It is drawn over the whole page, so a small map's edges don't cut it off, and the pointer passes through it. */
export const MapCard: FC<{ mark: Mark }> = ({ mark }) => {
  const [at, setAt] = useState(mark.at);
  useEffect(() => {
    const follow = (e: PointerEvent) => setAt({ x: e.clientX, y: e.clientY });
    window.addEventListener('pointermove', follow);
    return () => window.removeEventListener('pointermove', follow);
  }, []);
  const { innerWidth, innerHeight } = window;
  const width = Math.min(WIDTH, innerWidth - 2 * GAP);
  const left = at.x > innerWidth / 2 ? at.x - width - GAP : at.x + GAP;
  const above = at.y > innerHeight / 2;
  // Keeps the card off the pointer's line, and gives way when the card needs the height.
  const spacer = <div style={{ height: above ? innerHeight - at.y : at.y }} />;
  return createPortal(
    <div
      className="pointer-events-none fixed z-[70] flex flex-col"
      style={{ width, top: GAP, bottom: GAP, left: Math.max(GAP, Math.min(left, innerWidth - width - GAP)), justifyContent: above ? 'end' : 'start' }}
    >
      {!above && spacer}
      <div
        role="tooltip"
        data-map-card
        // Its buttons are for a card in a profile. Clicking the mark opens the record.
        inert
        className="bg-popover text-popover-foreground shrink-0 rounded-md border p-3 text-sm shadow-md"
      >
        {mark.council ? <CouncilContent mark={mark} /> : <RowContent key={`${mark.source.noun}:${mark.id}`} mark={mark} />}
      </div>
      {above && spacer}
    </div>,
    document.body,
  );
};

const Name: FC<{ icon?: ReactNode; children: ReactNode }> = ({ icon, children }) => (
  <div className="flex items-start gap-2">
    {icon && <span className="flex h-5 shrink-0 items-center">{icon}</span>}
    <p className="min-w-0 flex-1 leading-5 font-semibold break-words">{children}</p>
  </div>
);

const Foot: FC<{ children: ReactNode }> = ({ children }) => <p className="text-muted-foreground mt-2.5 border-t pt-2 text-xs">{children}</p>;

const CouncilContent: FC<{ mark: Mark }> = ({ mark: { source, name, count } }) => (
  <>
    <Name>{name}</Name>
    <p className="text-muted-foreground text-xs leading-5">
      {int(count)} {source.noun}
    </p>
    <Foot>Click to filter</Foot>
  </>
);

/** One row's card. Its name shows at once, and the rest when it has been read. */
const RowContent: FC<{ mark: Mark }> = ({ mark: { source, id, name, count } }) => {
  const [rested, setRested] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setRested(true), REST_MS);
    return () => clearTimeout(timer);
  }, []);
  const { type } = source;
  // Another table of a type's records, such as a report's, may lack columns that the type's card shows.
  const [table, idKey, needs] = type ? [RECORD_SOURCES[type].table, 'id', 'records' as const] : [source.table, source.idKey, source.needs];
  const { rows } = useQuery(rested ? `SELECT * FROM ${table} WHERE ${ident(idKey)} = ${sqlLiteral(id)}` : null, needs);
  const row = rows[0];
  return (
    <>
      {row && type ? (
        <CardContent type={type} row={row} />
      ) : (
        <>
          <Name icon={type && <TypeIcon type={type} className="h-4 w-4" />}>{type ? recordName(type, name) : name}</Name>
          {row && <SourceFacts source={source} row={row} />}
        </>
      )}
      {count > 1 && <Foot>{int(count)} parcels share this lot</Foot>}
    </>
  );
};

/** What the card of a source without a record type says under the name, laid out as a record's card is. */
const SourceFacts: FC<{ source: Source; row: Row }> = ({ source, row }) => {
  const known = (keys: readonly string[] = []) =>
    keys.flatMap((key) => {
      const column = columnOf(source, key);
      return column && row[key] != null ? [column] : [];
    });
  const [tags, stats] = [known(source.card?.tags), known(source.card?.stats)];
  return (
    <>
      {tags.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1">{tags.map((c) => <span key={c.key}>{renderValue(c, row[c.key])}</span>)}</div>}
      {stats.length > 0 && (
        <dl className="mt-2.5 grid grid-cols-3 gap-x-3 gap-y-2 border-t pt-2 text-xs">
          {stats.map((c) => (
            <div key={c.key} className="min-w-0">
              <dt className="text-muted-foreground">{c.label}</dt>
              <dd className="leading-5">{renderValue(c, row[c.key])}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
};
