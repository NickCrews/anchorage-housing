import type { FC } from 'react';
import { useQuery } from '../records/sql';
import { useRoomStore } from '../store';
import { SOURCES } from './sources';

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/**
 * Every source, what it holds and how often it is read. The dates of the
 * latest reads appear once the database is open; the table never asks for
 * it, so a page showing this can be read without the download.
 */
export const SourceTable: FC = () => {
  const ready = useRoomStore((s) => s.dataInit.status === 'ready');
  const { rows } = useQuery(ready ? `SELECT source, epoch_ms(last_success_date::TIMESTAMP)::DOUBLE AS ms FROM source_freshness` : null, 'database');
  const latest = new Map(rows.map((r) => [r.source as string, r.ms as number | null]));
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[36rem] text-left text-sm">
        <thead>
          <tr className="text-muted-foreground border-b text-xs">
            <th className="px-4 py-2 font-medium">Source</th>
            <th className="px-4 py-2 font-medium">What it holds</th>
            <th className="px-4 py-2 font-medium">Read</th>
            <th className="px-4 py-2 font-medium">Latest</th>
          </tr>
        </thead>
        <tbody>
          {SOURCES.map((s) => {
            const ms = latest.get(s.key);
            return (
              <tr key={s.key} className="border-b align-top last:border-0">
                <td className="px-4 py-2 font-medium whitespace-nowrap">{s.name}</td>
                <td className="text-muted-foreground px-4 py-2">{s.what}</td>
                <td className="text-muted-foreground px-4 py-2 whitespace-nowrap">{s.updated}</td>
                <td className="text-muted-foreground px-4 py-2 whitespace-nowrap tabular-nums">{ms != null ? DATE.format(ms) : latest.size > 0 ? 'Not yet added' : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
