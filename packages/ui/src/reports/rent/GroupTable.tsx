import type { FC } from 'react';

import { int, mediumDate } from '../../format';
import type { GroupRead } from '../../queries/offers';

/** The names of areas that are not the scraper's words with a space between them. */
const AREAS: Record<string, string> = { mat_su: 'Mat-Su', alaska_statewide: 'Statewide' };
const day = (ms: number | null) => (ms === null ? '—' : mediumDate(ms));

const HEADS = [
  { name: 'Group', number: false },
  { name: 'Area', number: false },
  { name: 'Read back to', number: false },
  { name: 'First post', number: false },
  { name: 'Latest post', number: false },
  { name: 'Posts', number: true },
  { name: 'Places for rent', number: true },
];

/** Every Facebook group with a post we read, and how much of it, with Marketplace at the end. */
export const GroupTable: FC<{ groups: GroupRead[] }> = ({ groups }) => (
  <div role="region" aria-label="The Facebook groups we read" tabIndex={0} className="max-h-[28rem] overflow-auto rounded-lg border">
    <table className="w-full min-w-[46rem] text-left text-sm">
      <thead className="bg-background sticky top-0 z-20 shadow-[0_1px_0_var(--color-border)]">
        <tr className="text-muted-foreground text-xs">
          {HEADS.map(({ name, number }) => (
            <th key={name} className={`px-3 py-2 font-medium first:sticky first:left-0 first:bg-background ${number ? 'text-right' : ''}`}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => (
          <tr key={g.url ?? 'marketplace'} className="border-b align-top last:border-0">
            <td className="bg-background sticky left-0 z-10 min-w-40 px-3 py-2 sm:min-w-48">
              {g.url ? (
                <a href={g.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  {g.name}
                </a>
              ) : (
                (g.name ?? 'Facebook Marketplace')
              )}
            </td>
            <td className="text-muted-foreground px-3 py-2 capitalize">{g.area ? (AREAS[g.area] ?? g.area.replaceAll('_', ' ')) : '—'}</td>
            {[g.since, g.first, g.latest].map((ms, i) => (
              <td key={i} className="text-muted-foreground px-3 py-2 whitespace-nowrap tabular-nums">
                {day(ms)}
              </td>
            ))}
            <td className="px-3 py-2 text-right tabular-nums">{int(g.posts)}</td>
            <td className="px-3 py-2 text-right tabular-nums">{int(g.offered)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
