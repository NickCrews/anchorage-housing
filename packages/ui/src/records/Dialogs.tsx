import { Link } from '@tanstack/react-router';
import { ExternalLink, Link as LinkIcon, Table2 } from 'lucide-react';
import { useEffect, useState, type FC, type ReactNode } from 'react';

import { Loading } from '../components/Loading';
import { ListingEarnings } from './ListingEarnings';
import { int } from '../format';
import { ColumnTip } from './ColumnTip';
import { RecordBadge, recordName, renderValue, TypeIcon } from './Badge';
import { Places } from './Places';
import { RecordMap } from './RecordMap';
import { closeRecord, hrefOf, replaceTopRecord, searchOf, useRoute, type OpenRecord } from './route';
import { sqlString, useQuery, type Row } from './sql';
import { TypeTip } from './TypeTip';
import { RECORDS, type Column, type RecordType } from './types';

/**
 * The record dialogs the URL lists, stacked over whatever page is open. Esc,
 * the close button or a click outside closes the top one; the page under
 * them keeps its state.
 */
export const RecordDialogs: FC = () => {
  const { open } = useRoute();
  useEffect(() => {
    if (open.length === 0) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRecord();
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
    type === 'dwelling' && !loading && rows.length === 0 ? `SELECT redirect_to, reason FROM dwelling_redirects WHERE dwelling_id = ${sqlString(id)}` : null,
  );
  const redirect = redirects[0];
  useEffect(() => {
    if (top && redirect?.redirect_to) replaceTopRecord('dwelling', String(redirect.redirect_to));
  }, [top, redirect]);
  const row = rows[0];
  const external = row && info.external?.(id, row);

  return (
    <>
      <header className="flex items-start gap-3 border-b px-5 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <TypeIcon type={type} kind={type === 'entity' ? (row?.kind as string | undefined) : undefined} />
            {info.singular}
            <TypeTip type={type} />
          </p>
          <h2 className="truncate text-lg font-semibold">{row ? recordName(type, String(row.label)) : loading ? '…' : id}</h2>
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
                : 'This dwelling no longer has any records.'
              : `The database has no ${info.singular.toLowerCase()} ${id}.`}
          </p>
        ) : (
          <>
            {/* One map at a time: a browser allows a page only so many. */}
            {top ? <RecordMap type={type} row={row} /> : <div className="bg-muted mb-5 h-64 rounded-md border" />}
            <Fields type={type} id={id} row={row} />
            {type === 'dwelling' && <History id={id} />}
            {type === 'listing' && (
              <Section title="Estimated earnings by month">
                <ListingEarnings id={id} />
              </Section>
            )}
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

/** How many linked records a field shows before the reader asks for the rest. */
const BADGES = 12;

/** The record's place in the tree of parcels and dwellings, then its other fields, the table's columns first. */
const Fields: FC<{ type: RecordType; id: string; row: Row }> = ({ type, id, row }) => {
  const { columns, details } = RECORDS[type];
  const fields = [...columns.filter((c) => c.key !== 'label' && !c.tableOnly), ...details];
  const show = (shown: Column[]) =>
    shown.map((c) => (
      <Field key={c.key} type={type} column={c}>
        {c.kind === 'links' ? <LinkedRecords column={c} from={{ type, id }} ids={(row[c.key] as string[] | null) ?? []} row={row} /> : renderValue(c, row[c.key], row, true)}
      </Field>
    ));
  const ofParcel = fields.filter((c) => c.ofParcel);
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(8rem,auto)_minmax(0,1fr)]">
      <Places type={type} id={id} row={row} />
      {show(fields.filter((c) => !c.ofParcel))}
      {ofParcel.length > 0 && row.parcel_id !== null && (
        <>
          <div className="mt-3 font-semibold sm:col-span-2">About its parcel</div>
          {show(ofParcel)}
        </>
      )}
    </dl>
  );
};

const Field: FC<{ type: RecordType; column: Column; children: ReactNode }> = ({ type, column, children }) => (
  <>
    <dt className="text-muted-foreground flex items-start gap-1.5 pt-0.5">
      {column.label}
      <span className="mt-0.5 flex">
        <ColumnTip column={column} from={{ table: table(type), noun: RECORDS[type].title.toLowerCase() }} />
      </span>
    </dt>
    <dd className="mb-1.5 flex min-w-0 flex-wrap items-center gap-1 break-words sm:mb-0">{children}</dd>
  </>
);

/** The linked records as badges, and a link that shows them all in the explorer's table and map. */
const LinkedRecords: FC<{ column: Column & { kind: 'links' }; from: OpenRecord; ids: string[]; row: Row }> = ({ column, from, ids, row }) => {
  const [all, setAll] = useState(false);
  if (ids.length === 0) return renderValue(column, null, row, true);
  const { plural, title } = RECORDS[column.to];
  return (
    <>
      {(all ? ids : ids.slice(0, BADGES)).map((id) => (
        <RecordBadge key={id} type={column.to} id={id} />
      ))}
      {!all && ids.length > BADGES && (
        <button type="button" onClick={() => setAll(true)} className="text-muted-foreground hover:text-foreground px-1 text-xs underline">
          and {int(ids.length - BADGES)} more
        </button>
      )}
      <Link
        to="/explore/{-$type}"
        params={{ type: plural }}
        search={searchOf({ open: [], from: { ...from, via: column.key } })}
        title={`Show ${ids.length === 1 ? 'it' : `all ${int(ids.length)}`} in the ${title.toLowerCase()} table and on the map`}
        className="text-primary hover:bg-muted inline-flex items-center gap-1 rounded border px-1.5 py-px text-xs leading-5 whitespace-nowrap"
      >
        <Table2 className="h-3.5 w-3.5" aria-hidden />
        {ids.length === 1 ? 'Open in table' : `Open all ${int(ids.length)}`}
      </Link>
    </>
  );
};

const Section: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="mt-5">
    <h3 className="mb-1.5 font-semibold">{title}</h3>
    {children}
  </section>
);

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
