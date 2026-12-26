import { Link } from '@tanstack/react-router';
import { ExternalLink, Link as LinkIcon } from 'lucide-react';
import { useEffect, useState, type FC, type ReactNode } from 'react';

import { Loading } from '../components/Loading';
import { Estimated, YourAssumptions } from '../estimates/Estimated';
import { mediumDate } from '../format';
import { SOURCES } from '../site/sources';
import { Timeline } from '../estimates/Timeline';
import { ESTIMATES_PAGE } from '../reports/paths';
import { ListingEarnings } from './ListingEarnings';
import { titleCaseAddress } from './address';
import { ColumnTip } from './ColumnTip';
import { RecordBadge, recordName, renderValue, TypeIcon } from './Badge';
import { KeyFacts, Linked } from './Linked';
import { RecordMap } from './RecordMap';
import { closeRecord, hrefOf, replaceTopRecord, useRoute, type OpenRecord } from './route';
import { sqlString, useQuery, type Row } from './sql';
import { TypeTip } from './TypeTip';
import { ENTITY_KIND } from './values';
import { isEntity, RECORDS, typeOfKind, type Column, type RecordType } from './types';

/**
 * The record dialogs the URL lists, stacked over whatever page is open. Esc,
 * the close button or a click outside closes the top one; the page under
 * them keeps its state.
 */
export const RecordDialogs: FC = () => {
  const { open } = useRoute();
  useEffect(() => {
    if (open.length === 0) return;
    // A menu or dialog over the record closes itself first and marks the key as used.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && closeRecord();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open.length]);
  if (open.length === 0) return null;
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={() => closeRecord()} />
      {open.map((record, i) => (
        <div
          key={`${i}:${record.type}:${record.id}`}
          className="pointer-events-none absolute inset-0 flex items-start justify-center"
          style={{ paddingTop: `${2 + i * 1.25}rem`, paddingLeft: `${i * 1.25}rem` }}
        >
          <div
            className={`bg-background pointer-events-auto flex max-h-[calc(100vh-4rem)] w-[min(56rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border shadow-2xl ${i < open.length - 1 ? 'brightness-95' : ''}`}
            onClick={i < open.length - 1 ? () => closeRecord(i + 1) : undefined}
          >
            <RecordDetail record={record} top={i === open.length - 1} depth={i} />
          </div>
        </div>
      ))}
    </div>
  );
};

const table = (type: RecordType) => `records_${RECORDS[type].plural}`;

const RecordDetail: FC<{ record: OpenRecord; top: boolean; depth: number }> = ({ record, top, depth }) => {
  const { type, id } = record;
  const info = RECORDS[type];
  const { rows, loading, error } = useQuery(`SELECT * FROM ${table(type)} WHERE id = ${sqlString(id)}`);
  const { rows: redirects } = useQuery(
    type === 'dwelling' && !loading && rows.length === 0 ? `SELECT redirect_to, reason, parcel_id FROM dwelling_redirects WHERE dwelling_id = ${sqlString(id)}` : null,
  );
  const redirect = redirects[0];
  // A link that calls a person a company, or the reverse, leads to the one it is.
  const { rows: entities } = useQuery(isEntity(type) && !loading && rows.length === 0 ? `SELECT kind FROM records_entities WHERE id = ${sqlString(id)}` : null);
  const kind = entities[0]?.kind as string | undefined;
  useEffect(() => {
    if (top && kind && typeOfKind(kind) !== type) replaceTopRecord(typeOfKind(kind), id);
  }, [top, kind, type, id]);
  useEffect(() => {
    if (top && redirect?.redirect_to) replaceTopRecord('dwelling', String(redirect.redirect_to));
  }, [top, redirect]);
  const row = rows[0];
  const external = row && info.external?.(id, row);
  /** The listing whose estimates the record shows: itself, or the one a dwelling takes them from. */
  const estimateOf = !row ? null : type === 'listing' ? id : (row.estimate_listing_id as string | null | undefined);

  return (
    <>
      <header className="flex items-start gap-3 border-b px-5 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <TypeIcon type={type} kind={row?.kind as string | undefined} />
            {row && isEntity(type) ? ENTITY_KIND.names![String(row.kind)] : info.singular}
            <TypeTip type={type} />
          </p>
          <h2 className="truncate text-lg font-semibold">{row ? recordName(type, String(row.label)) : loading ? '…' : id}</h2>
          {type === 'dwelling' && row && <KeyFacts type={type} row={row} />}
          {type === 'listing' && row && <p className="text-muted-foreground text-sm">{row.address ? titleCaseAddress(String(row.address)) : 'Address not known'}</p>}
        </div>
        {external && (
          <a
            href={external.href}
            target="_blank"
            rel="noreferrer"
            aria-label={external.label}
            className="text-primary hover:bg-muted flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-xs whitespace-nowrap"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">{external.label}</span>
          </a>
        )}
        <CopyLink record={record} />
        <button type="button" onClick={() => closeRecord(depth)} className="text-muted-foreground hover:text-foreground px-2 text-xl leading-none" title="Close (Esc)">
          ×
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm">
        {error ? (
          <pre className="text-destructive text-xs whitespace-pre-wrap">{error}</pre>
        ) : loading ? (
          <div className="h-40">
            <Loading message="Linking the records" />
          </div>
        ) : !row ? (
          <p className="text-muted-foreground">
            {redirect
              ? redirect.redirect_to
                ? 'This dwelling has moved; opening where its records are now.'
                : redirect.reason === 'retired'
                  ? <>This dwelling was retired. It stood for a living unit on <RecordBadge type="parcel" id={String(redirect.parcel_id)} /> that the Muni no longer counts.</>
                  : 'This dwelling no longer has any records.'
              : `The database has no ${info.singular.toLowerCase()} ${id}.`}
          </p>
        ) : (
          <>
            {/* One map at a time: a browser allows a page only so many. */}
            {top ? <RecordMap type={type} row={row} /> : <div className="bg-muted mb-5 h-64 rounded-md border" />}
            <Fields type={type} row={row} />
            {isEntity(type) && (
              <section className="mt-6">
                <h3 className="mb-2 border-b pb-1 font-semibold">Locations</h3>
                <Fields type={type} row={row} group="locations" />
              </section>
            )}
            <Linked type={type} id={id} row={row} />
            {estimateOf && (
              <section className="mt-6">
                <h3 className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-b pb-1 font-semibold">
                  {type === 'dwelling' ? 'From its Airbnb listings: bookings and earnings' : 'Bookings and earnings'}
                  <YourAssumptions />
                  <span className="text-muted-foreground ml-auto text-xs font-normal">
                    <Estimated listing={estimateOf}>How these are estimated</Estimated>
                  </span>
                </h3>
                <Fields type={type} row={row} group="earnings" listing={estimateOf} />
                {type === 'listing' && (
                  <>
                    <h4 className="text-muted-foreground mt-3 mb-1 text-xs font-medium">By month</h4>
                    <ListingEarnings id={id} />
                  </>
                )}
              </section>
            )}
            {type === 'listing' && (
              <section className="mt-6">
                <h3 className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-b pb-1 font-semibold">
                  Booking timeline
                  <span className="text-muted-foreground ml-auto text-xs font-normal">
                    <Link to={ESTIMATES_PAGE} className="hover:text-foreground underline">How we tell guests from hosts</Link>
                  </span>
                </h3>
                <p className="text-muted-foreground mb-3 text-xs">
                  Airbnb never says whether a closed night was booked. This is what we saw each day we looked, and what we make of it.
                </p>
                <Timeline key={id} id={id} />
              </section>
            )}
            {type === 'dwelling' && <History id={id} />}
            <Freshness type={type} row={row} />
          </>
        )}
      </div>
    </>
  );
};

const CopyLink: FC<{ record: OpenRecord }> = ({ record }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const url = `${window.location.origin}${hrefOf({ page: `/explore/${RECORDS[record.type].plural}`, open: [record], from: null })}`;
  return (
    <button
      type="button"
      onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => {})}
      className="text-muted-foreground hover:text-foreground mt-1 flex items-center gap-1 text-xs whitespace-nowrap"
    >
      <LinkIcon className="h-3.5 w-3.5" aria-hidden />
      {copied ? 'Copied' : 'Copy link'}
    </button>
  );
};

/**
 * The record's own fields, the table's columns first, in two columns where
 * they fit: those in `group`, or those in none. The records it links to
 * follow as cards (`Linked.tsx`).
 */
const Fields: FC<{ type: RecordType; row: Row; group?: Column['group']; listing?: string }> = ({ type, row, group, listing }) => {
  const { columns, details } = RECORDS[type];
  const own = columns.filter((c) => c.key !== 'label' && !c.tableOnly && c.kind !== 'link' && c.kind !== 'links');
  return (
    <dl className="grid gap-x-8 gap-y-1.5 md:grid-cols-2">
      {[...own, ...details]
        .filter((c) => c.group === group && (c.appliesTo?.(row) ?? true))
        .map((c) => (
          <Field key={c.key} type={type} column={c} listing={listing}>
            {renderValue(c, row[c.key], row, true)}
          </Field>
        ))}
    </dl>
  );
};

const FIELD = 'grid min-w-0 grid-cols-[10.5rem_minmax(0,1fr)] gap-x-3';

const Field: FC<{ type: RecordType; column: Column; listing?: string; children: ReactNode }> = ({ type, column, listing, children }) => (
  <div className={FIELD}>
    <dt className="text-muted-foreground flex items-start gap-1.5 pt-0.5">
      {column.label}
      <span className="mt-0.5 flex">
        <ColumnTip column={column} listing={listing} from={{ table: table(type), noun: RECORDS[type].title.toLowerCase() }} />
      </span>
    </dt>
    <dd className="flex min-w-0 flex-wrap items-center gap-1 break-words">{children}</dd>
  </div>
);

/** The sources each type's fields come from, by their keys in `SOURCES`. */
const READ_FROM: Record<RecordType, readonly string[]> = {
  parcel: ['property_parcels'],
  dwelling: ['property_parcels', 'muni_licenses', 'airbnb'],
  listing: ['airbnb', 'muni_licenses', 'property_parcels'],
  registration: ['muni_licenses'],
  host: ['airbnb'],
  person: ['property_parcels', 'muni_licenses', 'airbnb', 'state_business', 'state_voters'],
  company: ['property_parcels', 'muni_licenses', 'airbnb', 'state_business'],
  voter: ['state_voters'],
  filing: ['state_business'],
};

/** How current the record is: when it was seen, and when the sources behind it were last read. Closed until a reader asks. */
const Freshness: FC<{ type: RecordType; row: Row }> = ({ type, row }) => {
  const [open, setOpen] = useState(false);
  const { rows } = useQuery(open ? 'SELECT source, last_success_date FROM source_freshness' : null);
  return (
    <details className="text-muted-foreground mt-6 border-t pt-2 text-xs" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="hover:text-foreground cursor-pointer">Data freshness</summary>
      <div className="mt-2 space-y-1.5">
        <Fields type={type} row={row} group="freshness" />
        <dl className="grid gap-x-8 gap-y-1.5 md:grid-cols-2">
          {SOURCES.filter((s) => READ_FROM[type].includes(s.key)).map((s) => {
            const read = rows.find((r) => r.source === s.key)?.last_success_date;
            return (
              <div key={s.key} className={FIELD}>
                <dt>{s.name}</dt>
                <dd>{typeof read === 'number' ? `Last read ${mediumDate(read)}` : rows.length > 0 ? 'Not read yet' : '…'}</dd>
              </div>
            );
          })}
        </dl>
      </div>
    </details>
  );
};

/** A small table of `rows`, the cells rendered as `columns` say. */
const MiniTable: FC<{ columns: Column[]; rows: Row[]; empty: string }> = ({ columns, rows, empty }) =>
  rows.length === 0 ? (
    <p className="text-muted-foreground">{empty}</p>
  ) : (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-muted-foreground border-b text-left">
          {columns.map((c) => (
            <th key={c.key} className="py-1 pr-3 font-medium">
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} className="border-b last:border-0">
            {columns.map((c) => (
              <td key={c.key} className="py-1 pr-3 align-top">
                <div className="flex flex-wrap gap-1">{renderValue(c, row[c.key])}</div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );

const HISTORY_COLUMNS: Column[] = [
  { key: 'on_date', label: 'Date', kind: 'date', help: 'When the database recorded it.' },
  { key: 'event', label: 'Event', kind: 'text', help: 'What happened to the record of this dwelling.' },
  { key: 'detail', label: 'Detail', kind: 'text', help: 'The record or value involved.' },
];

/** What the database has recorded about the dwelling over time, read when a reader opens it. */
const History: FC<{ id: string }> = ({ id }) => {
  const [open, setOpen] = useState(false);
  const { rows, loading } = useQuery(
    open
      ? `SELECT on_date, upper(event[1]) || replace(event[2:], '_', ' ') AS event, detail FROM dwelling_history WHERE dwelling_id = ${sqlString(id)} ORDER BY on_date DESC, event`
      : null,
  );
  return (
    <details className="mt-5" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="mb-1.5 cursor-pointer font-semibold">History</summary>
      {loading ? <p className="text-muted-foreground">Loading…</p> : <MiniTable columns={HISTORY_COLUMNS} rows={rows} empty="No events." />}
    </details>
  );
};
