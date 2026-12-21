import { SpinnerPane } from '@sqlrooms/ui';
import { isValidElement, useEffect, type FC, type ReactNode } from 'react';

import { RecordBadge, renderValue, TYPE_STYLE } from './Badge';
import { closeRecord, replaceTopRecord, useRoute, type OpenRecord } from './route';
import { sqlString, useQuery, useRecordsReady, type Row } from './sql';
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
  const { ready, error: prepareError } = useRecordsReady();
  const { rows, loading, error } = useQuery(`SELECT * FROM ${table(type)} WHERE id = ${sqlString(id)}`);
  const { rows: redirects } = useQuery(
    type === 'dwelling' && !loading && rows.length === 0 ? `SELECT redirect_to, reason FROM dwelling_redirects WHERE dwelling_id = ${sqlString(id)}` : null,
  );
  const redirect = redirects[0];
  useEffect(() => {
    if (top && redirect?.redirect_to) replaceTopRecord('dwelling', String(redirect.redirect_to));
  }, [top, redirect]);
  const row = rows[0];

  return (
    <>
      <header className="flex items-start gap-3 border-b px-5 py-3">
        <span className={`mt-0.5 rounded border px-1.5 text-xs font-semibold ${TYPE_STYLE[type].badge}`}>{type}</span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold">{row ? String(row.label) : id}</h2>
          <p className="text-muted-foreground text-xs">
            <code className="select-all">{id}</code> · <a href={`#/records/${info.plural}?open=${type}:${encodeURIComponent(id)}`}>permalink</a>
          </p>
        </div>
        <button type="button" onClick={() => closeRecord(depth)} className="text-muted-foreground hover:text-foreground px-2 text-xl leading-none" title="Close (Esc)">
          ×
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm">
        {prepareError || error ? (
          <pre className="text-destructive text-xs whitespace-pre-wrap">{prepareError ?? error}</pre>
        ) : !ready || loading ? (
          <div className="h-40">
            <SpinnerPane className="h-full" />
          </div>
        ) : !row ? (
          <p className="text-muted-foreground">
            {redirect
              ? redirect.redirect_to
                ? 'This dwelling has moved; opening where its records are now.'
                : 'This dwelling no longer has any records.'
              : `No ${type} ${id} in this database.`}
          </p>
        ) : (
          <>
            <Fields type={type} row={row} />
            <Sections type={type} id={id} row={row} />
          </>
        )}
      </div>
    </>
  );
};

const EXTRA_KIND: Column = { key: '', label: '', kind: 'text' };

/** Every column: the grid's first, then the rest the record table has. */
const Fields: FC<{ type: RecordType; row: Row }> = ({ type, row }) => {
  const columns = RECORDS[type].columns.filter((c) => c.key !== 'label' && c.key !== 'id');
  const known = new Set(['id', 'label', ...columns.map((c) => c.key)]);
  const extra = Object.keys(row).filter((k) => !known.has(k));
  return (
    <dl className="grid grid-cols-[minmax(9rem,auto)_1fr] gap-x-4 gap-y-1.5">
      {[...columns, ...extra.map((key) => ({ ...EXTRA_KIND, key, label: key.replaceAll('_', ' ') }))].map((c) => (
        <Field key={c.key} label={c.label} help={c.help}>
          {renderValue(c, row[c.key])}
        </Field>
      ))}
    </dl>
  );
};

const Field: FC<{ label: string; help?: string; children: ReactNode }> = ({ label, help, children }) => (
  <>
    <dt className="text-muted-foreground pt-0.5" title={help}>
      {label}
    </dt>
    <dd className="flex min-w-0 flex-wrap items-center gap-1 break-words">{children}</dd>
  </>
);

const Section: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="mt-5">
    <h3 className="mb-1.5 font-semibold">{title}</h3>
    {children}
  </section>
);

/** A small table of `rows`, the cells rendered as `columns` say; a cell holding an element is shown as it is. */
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
                <div className="flex flex-wrap gap-1">{isValidElement(row[c.key]) ? (row[c.key] as ReactNode) : renderValue(c, row[c.key])}</div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );

const Sections: FC<{ type: RecordType; id: string; row: Row }> = ({ type, id }) => {
  if (type === 'dwelling') return <DwellingSections id={id} />;
  return null;
};

const MEMBER_COLUMNS: Column[] = [
  { key: 'record', label: 'Record', kind: 'text' },
  { key: 'relation', label: 'Relation', kind: 'tag' },
  { key: 'room', label: 'Room', kind: 'text' },
  { key: 'rule', label: 'Placed by', kind: 'tag' },
  { key: 'since', label: 'Since', kind: 'date' },
];

const DwellingSections: FC<{ id: string }> = ({ id }) => {
  const { rows: members } = useQuery(
    `SELECT source, source_id, relation, room, rule, since FROM dwelling_members WHERE dwelling_id = ${sqlString(id)} ORDER BY source, source_id`,
  );
  const { rows: conflicts } = useQuery(`SELECT kind, detail FROM dwelling_conflicts WHERE dwelling_id = ${sqlString(id)} ORDER BY kind`);
  const { rows: history } = useQuery(
    `SELECT on_date, event, actor, detail, recorded_dwelling_id FROM dwelling_history WHERE dwelling_id = ${sqlString(id)} ORDER BY on_date DESC, event`,
  );
  const memberRows = members.map((m) => ({
    ...m,
    record: <RecordBadge type={m.source as RecordType} id={String(m.source_id)} />,
  }));
  return (
    <>
      {conflicts.length > 0 && (
        <Section title="To review">
          <ul className="list-disc pl-5">
            {conflicts.map((c, i) => (
              <li key={i}>
                <span className="font-medium">{String(c.kind).replaceAll('_', ' ')}</span>: {String(c.detail)}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Records in this dwelling">
        <MiniTable columns={MEMBER_COLUMNS} rows={memberRows} empty="None." />
      </Section>
      <Section title="History">
        <MiniTable
          columns={[
            { key: 'on_date', label: 'Date', kind: 'date' },
            { key: 'event', label: 'Event', kind: 'tag' },
            { key: 'actor', label: 'By', kind: 'text' },
            { key: 'detail', label: 'Detail', kind: 'text' },
          ]}
          rows={history}
          empty="No events."
        />
      </Section>
      <Section title="Correcting it">
        <p className="text-muted-foreground mb-1">
          Decisions go in <code>dwellings/</code> and load on the next push to main. For example:
        </p>
        <pre className="bg-muted overflow-x-auto rounded p-2 text-xs">{`pnpm dwellings decide listing LISTING_ID --dwelling ${id} --by you --note "why"
pnpm dwellings decide registration STR_ID --new --street "400 TURPIN ST" --unit 8 --by you
pnpm dwellings correct ${id} bedrooms 3 --by you
pnpm dwellings merge OTHER_ID ${id} --by you`}</pre>
      </Section>
    </>
  );
};

