import { useState, type FC } from 'react';

import { InfoTip } from '../components/InfoTip';
import { int, mediumDate } from '../format';
import { RecordBadge } from './Badge';
import { cutAtFilings, evidenceText } from './notes';
import { useLabel } from './labels';
import { STATE_SEARCH } from './stateSearch';
import { sqlString, useQuery, type Row } from './sql';
import type { RecordType } from './types';

/** A State filing's number, as a badge that opens the filing if the site has it: the State's downloads leave out dissolved companies. */
const FilingRef: FC<{ number: string }> = ({ number }) => (useLabel('filing', number) ? <RecordBadge type="filing" id={number} /> : number);

/** What a link rests on, as its note says. */
export const EvidenceText: FC<{ note: string }> = ({ note }) =>
  cutAtFilings(evidenceText(note)).map((part, i) => (part.filing ? <FilingRef key={i} number={part.filing} /> : <span key={i}>{part.text}</span>));

/** Each source a name can be from, and the record type its keys open. */
const SOURCE: Record<string, { name: string; type?: RecordType }> = {
  property_parcels: { name: "The Muni's parcel records", type: 'parcel' },
  registrations: { name: 'Short-term rental registrations', type: 'registration' },
  licenses: { name: "The Muni's business licenses" },
  hosts: { name: 'Airbnb profiles', type: 'host' },
  state_business_licenses: { name: "The State's business licenses" },
  state_voters: { name: "The State's voter list" },
};
const RECORDS_SHOWN = 6;

/** Each name in the sources that is taken for this person or company, the records with it, and why. */
export const NamesMatched: FC<{ id: string }> = ({ id }) => {
  const { rows, error } = useQuery(
    `SELECT source, name, coalesce(note, '') AS note, decided_by, max(decided_on) AS decided_on, list(DISTINCT record_key ORDER BY record_key) AS keys
     FROM records_evidence WHERE entity_id = ${sqlString(id)} GROUP BY ALL ORDER BY source, name`,
  );
  if (rows.length === 0 && !error) return null;
  return (
    <section className="mt-6">
      <h3 className="mb-2 flex items-center gap-1.5 border-b pb-1 font-semibold">
        How we know
        <InfoTip label="How we know" text="Every name in the sources that was taken for this person or company, the records it is on, and the reason. Street addresses are left out." />
      </h3>
      {error && <p className="text-destructive text-xs">{error}</p>}
      <ul className="space-y-3 text-xs">
        {rows.map((row) => (
          <NameMatched key={`${String(row.source)}:${String(row.name)}:${String(row.note)}`} row={row} />
        ))}
      </ul>
    </section>
  );
};

const NameMatched: FC<{ row: Row }> = ({ row }) => {
  const [open, setOpen] = useState(false);
  const { name, type } = SOURCE[String(row.source)] ?? { name: String(row.source) };
  const keys = row.keys as string[];
  const shown = open ? keys : keys.slice(0, RECORDS_SHOWN);
  return (
    <li className="leading-6">
      <p>
        <span className="text-muted-foreground">{name}: </span>
        <span className="font-medium">{String(row.name)}</span>
      </p>
      <p className="flex flex-wrap items-center gap-1">
        {type ? shown.map((key) => <RecordBadge key={key} type={type} id={key} />) : row.source === 'state_voters' ? `The list of ${keys.join(', ')}` : <Licenses numbers={shown} source={String(row.source)} />}
        {shown.length < keys.length && (
          <button type="button" onClick={() => setOpen(true)} className="text-muted-foreground hover:text-foreground underline">
            +{int(keys.length - shown.length)} more
          </button>
        )}
      </p>
      <p>
        <EvidenceText note={String(row.note) || 'The name is the same.'} />{' '}
        <span className="text-muted-foreground">
          Matched by {row.decided_by === 'claude' ? 'Claude, an AI' : String(row.decided_by)}
          {typeof row.decided_on === 'number' && `, ${mediumDate(row.decided_on)}`}.
        </span>
      </p>
    </li>
  );
};

const Licenses: FC<{ numbers: string[]; source: string }> = ({ numbers, source }) => (
  <span>
    License {numbers.join(', ')}
    {source === 'state_business_licenses' && (
      <>
        {' '}
        <a href={STATE_SEARCH.licenses} target="_blank" rel="noreferrer" className="text-primary underline">
          Look it up with the State
        </a>
      </>
    )}
  </span>
);

/** Why the records of one source are linked to a person or company, for that one's card on their profile. */
export const MatchedBecause: FC<{ source: string; record: string; entity: string }> = ({ source, record, entity }) => {
  const { rows } = useQuery(`SELECT name, coalesce(note, '') AS note FROM records_evidence WHERE source = ${sqlString(source)} AND record_key = ${sqlString(record)} AND entity_id = ${sqlString(entity)} LIMIT 1`);
  const row = rows[0];
  if (!row) return null;
  return (
    <>
      <span>&ldquo;{String(row.name)}&rdquo;. </span>
      <EvidenceText note={String(row.note) || 'The name is the same.'} />
    </>
  );
};
