import { SpinnerPane } from '@sqlrooms/ui';
import type { FC } from 'react';

import { DataStatusGate } from '../components/DataStatusGate';
import { int, pct1 } from '../format';
import { TYPE_STYLE } from './Badge';
import { Grid } from './Grid';
import { goToPage, useRoute } from './route';
import { useQuery, useRecordsReady } from './sql';
import { BY_PLURAL, RECORDS } from './types';

/**
 * The records pages, at `#/records/<plural>`: one grid per record type. A
 * row or a linked badge opens the record's dialog over the page.
 */
export const Records: FC = () => (
  <DataStatusGate>
    <RecordsPage />
  </DataStatusGate>
);

const RecordsPage: FC = () => {
  const { page } = useRoute();
  const info = BY_PLURAL.get(page.split('/')[2] ?? '') ?? RECORDS.dwelling;
  const { ready, error } = useRecordsReady();
  return (
    <main className="bg-background flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2">
        <h1 className="font-semibold">Records</h1>
        <nav className="flex flex-wrap gap-1">
          {Object.values(RECORDS).map((r) => (
            <button
              key={r.type}
              type="button"
              onClick={() => goToPage(`/records/${r.plural}`)}
              className={`rounded border px-2.5 py-1 text-sm ${r.type === info.type ? TYPE_STYLE[r.type].badge + ' font-semibold' : 'hover:bg-muted border-transparent'}`}
            >
              {r.title}
            </button>
          ))}
        </nav>
        <p className="text-muted-foreground min-w-0 flex-1 text-xs">{info.about}</p>
      </header>
      {error ? (
        <pre className="text-destructive p-6 text-xs whitespace-pre-wrap">{error}</pre>
      ) : !ready ? (
        <div className="flex h-full flex-col items-center justify-center gap-2">
          <SpinnerPane className="h-24" />
          <p className="text-muted-foreground text-sm">Building the record tables: dwellings, entities and their links. This takes a little while.</p>
        </div>
      ) : (
        <>
          {info.type === 'dwelling' && <DwellingSummary />}
          <div className="min-h-0 flex-1">
            <Grid info={info} />
          </div>
        </>
      )}
    </main>
  );
};

/** The whole Municipality's homes at a glance. */
const DwellingSummary: FC = () => {
  const { rows } = useQuery(`SELECT
      sum(living_units)::INTEGER AS living_units,
      sum(listed_whole)::INTEGER AS listed_whole,
      sum(listed_rooms)::INTEGER AS listed_rooms,
      sum(registered_only)::INTEGER AS registered_only,
      (SELECT count(*)::INTEGER FROM dwellings) AS dwellings,
      (SELECT count(DISTINCT dwelling_id)::INTEGER FROM dwelling_conflicts) AS to_review
    FROM council_housing`);
  const r = rows[0];
  if (!r) return null;
  const n = (k: string) => Number(r[k]);
  return (
    <div className="text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 border-b px-4 py-2 text-xs">
      <span>
        <b className="text-foreground">{int(n('living_units'))}</b> living units on parcels
      </span>
      <span>
        <b className="text-foreground">{int(n('dwellings'))}</b> dwellings identified
      </span>
      <span>
        <b className="text-foreground">{int(n('listed_whole'))}</b> listed whole ({pct1(n('listed_whole') / n('living_units'))} of living units)
      </span>
      <span>
        <b className="text-foreground">{int(n('listed_rooms'))}</b> listed by the room
      </span>
      <span>
        <b className="text-foreground">{int(n('registered_only'))}</b> registered, not listed
      </span>
      <span>
        <b className="text-foreground">{int(n('to_review'))}</b> to review
      </span>
    </div>
  );
};
