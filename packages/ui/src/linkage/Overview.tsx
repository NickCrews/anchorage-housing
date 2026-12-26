import { CircleAlert, CircleCheck, CircleHelp } from 'lucide-react';
import { useState, type FC, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { anchorAt, ChartTip, TipRow, type TipAnchor } from '../components/ChartTip';
import { int, mediumDate, pct1, shortDate } from '../format';
import { useRow, useRows } from '../lib/query';
import { axisProps, ChartBox, tooltipProps } from '../story/ui';
import { Section } from './Section';

/** Each kind of link in `linkage_history`, in the order shown. */
const LINKS: { key: string; label: string; to: string; help: string }[] = [
  { key: 'listing_dwelling', label: 'Listing', to: 'dwelling', help: 'A listing whose dwelling is on a known parcel. A hotel’s is left out. Doubtful dwellings are in pnpm dwellings conflicts.' },
  { key: 'listing_registration', label: 'Listing', to: 'registration', help: 'By rule: the id it shows is on file. By a reviewer: one it does not show. The rest show none, or one that is not theirs.' },
  { key: 'registration_dwelling', label: 'Registration', to: 'dwelling', help: 'A registration whose dwelling is on a known parcel.' },
  { key: 'owner_name', label: 'Parcel owner', to: 'person or org', help: 'The owner of record’s name.' },
  { key: 'registrant_name', label: 'Registrant', to: 'person or org', help: 'The business name on the registration, which has no mailing address to go by.' },
  { key: 'host_name', label: 'Host', to: 'person or org', help: 'An Airbnb account. No rule can tell: most give a first name only.' },
  { key: 'cohost_name', label: 'Co-host', to: 'person or org', help: 'Someone a listing names as helping run it, known by a first name. One who is also a host is linked with that account.' },
  { key: 'person_voter', label: 'Person', to: 'voter', help: 'People linked above. Some live elsewhere or are not registered, so this never reaches 100%.' },
  { key: 'company_filing', label: 'Company', to: 'State filing', help: 'Companies linked above.' },
  { key: 'org_people', label: 'Company or trust', to: 'person behind it', help: 'Those with a person recorded as a member, trustee or manager. The State’s filings name officials for many of the rest.' },
];

type Coverage = { day: number; link: string; reviewed: number; by_rule: number; conflict: number; unlinked: number; not_applicable: number };
type Scope = 'str' | 'all';

const PARTS = [
  { key: 'reviewed', label: 'Linked by a reviewer', color: '#257de0' },
  { key: 'by_rule', label: 'Linked by a rule', color: '#00b894' },
  { key: 'conflict', label: 'In conflict', color: '#ec4647' },
  { key: 'unlinked', label: 'Not linked', color: 'hsl(var(--border))' },
] as const;

const total = (r: Coverage) => PARTS.reduce((sum, p) => sum + r[p.key], 0);
const linkedShare = (r: Coverage) => (total(r) ? (r.reviewed + r.by_rule) / total(r) : NaN);

/** How the linking is doing, from what each run records: it needs none of the name views, so it shows at once. */
export const Overview: FC = () => {
  const [scope, setScope] = useState<Scope>('str');
  const { rows, isLoading, error } = useRows<Coverage>(`SELECT * EXCLUDE (scope) FROM str.linkage_history WHERE scope = '${scope}' ORDER BY day`);
  const latest = rows.at(-1)?.day;
  return (
    <>
      <Health />
      <Section
        title="How much is linked"
        note={latest === undefined ? undefined : `As counted on ${mediumDate(latest)}, by the last run to change it.`}
        aside={
          <div className="flex gap-1" role="group" aria-label="What to count">
            {([['str', 'Behind active rentals'], ['all', 'Everything']] as const).map(([value, label]) => (
              <button
                key={value}
                aria-pressed={scope === value}
                className={`rounded-md border px-2 py-1 text-xs ${scope === value ? 'bg-foreground text-background' : 'hover:bg-muted'}`}
                onClick={() => setScope(value)}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        {error ? <p className="text-destructive">{error.message}</p> : isLoading && !rows.length ? <p className="text-muted-foreground">Loading…</p> : <CoverageBars rows={rows.filter((r) => r.day === latest)} />}
      </Section>
      <Progress rows={rows} isLoading={isLoading} error={error} />
      <Reviewing />
    </>
  );
};

const CoverageBars: FC<{ rows: Coverage[] }> = ({ rows }) => {
  const [tip, setTip] = useState<{ row: Coverage; at: TipAnchor } | null>(null);
  const tipLink = LINKS.find((l) => l.key === tip?.row.link);
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {PARTS.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
            {p.label}
          </li>
        ))}
      </ul>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-xs">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-normal">Link</th>
              <th className="w-2/5" />
              <th className="px-2 text-right font-normal">Linked</th>
              {PARTS.map((p) => (
                <th key={p.key} className="px-2 text-right font-normal">
                  {{ reviewed: 'Reviewer', by_rule: 'Rule', conflict: 'Conflict', unlinked: 'Not linked' }[p.key]}
                </th>
              ))}
              <th className="pl-2 text-right font-normal">Not applicable</th>
            </tr>
          </thead>
          <tbody>
            {LINKS.map((link) => {
              const row = rows.find((r) => r.link === link.key);
              if (!row) return null;
              return (
                <tr
                  key={link.key}
                  className="hover:bg-muted/60 border-t"
                  onPointerMove={(e) => setTip({ row, at: anchorAt(e.currentTarget, e.clientX) })}
                  onPointerLeave={() => setTip(null)}
                >
                  <th scope="row" className="py-2 pr-3 text-left font-medium whitespace-nowrap">
                    {link.label} <span className="text-muted-foreground font-normal">→ {link.to}</span>
                  </th>
                  <td>
                    <div className="flex h-4 gap-0.5 overflow-hidden rounded-sm">
                      {PARTS.filter((p) => row[p.key] > 0).map((p) => (
                        <div key={p.key} style={{ background: p.color, flex: `${row[p.key]} 0 2px` }} />
                      ))}
                    </div>
                  </td>
                  <td className="px-2 text-right font-semibold tabular-nums">{pct1(linkedShare(row))}</td>
                  {PARTS.map((p) => (
                    <td key={p.key} className="px-2 text-right tabular-nums">
                      {int(row[p.key])}
                    </td>
                  ))}
                  <td className="text-muted-foreground pl-2 text-right tabular-nums">{int(row.not_applicable)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {tip && tipLink && (
        <ChartTip at={tip.at} title={`${tipLink.label} → ${tipLink.to}`} hint={tipLink.help}>
          {PARTS.map((p) => (
            <TipRow key={p.key} color={p.color} name={p.label} count={int(tip.row[p.key])} share={pct1(tip.row[p.key] / total(tip.row))} />
          ))}
        </ChartTip>
      )}
    </div>
  );
};

/** One small chart per kind of link: the share linked on each day counted. */
const Progress: FC<{ rows: Coverage[]; isLoading: boolean; error: Error | null }> = ({ rows, isLoading, error }) => {
  const days = new Set(rows.map((r) => r.day));
  return (
    <Section title="Progress" note="Share linked, by a reviewer or a rule, on each day a run counted it.">
      {!isLoading && !error && days.size < 2 ? (
        <p className="text-muted-foreground">
          {days.size ? 'Only one day is counted so far. The next daily run adds a second.' : 'No run has counted it yet.'}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {LINKS.map((link) => (
            <figure key={link.key} className="rounded-md border p-3">
              <figcaption className="mb-1 text-xs font-medium">
                {link.label} <span className="text-muted-foreground font-normal">→ {link.to}</span>
              </figcaption>
              <div className="relative h-28">
                <ChartBox isLoading={isLoading} error={error}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={rows.filter((r) => r.link === link.key).map((r) => ({ day: r.day, share: linkedShare(r) }))} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="day" type="number" domain={['dataMin', 'dataMax']} scale="time" {...axisProps} tickFormatter={shortDate} minTickGap={32} />
                      <YAxis {...axisProps} width={40} domain={[0, 1]} ticks={[0, 0.5, 1]} tickFormatter={pct1} />
                      <Tooltip {...tooltipProps} labelFormatter={(v) => shortDate(v as number)} formatter={(v) => `${(100 * Number(v)).toFixed(1)}%`} />
                      <Line dataKey="share" name="Linked" stroke="#257de0" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </ChartBox>
              </div>
            </figure>
          ))}
        </div>
      )}
    </Section>
  );
};

const DAY_MS = 86_400_000;

/** What reviewers have recorded, by the day they last changed it. */
const Reviewing: FC = () => {
  const from = (tables: string[]) => tables.map((t) => `SELECT decided_on FROM str.${t}`).join(' UNION ALL ');
  const { rows, isLoading, error } = useRows<{ day: number; names: number; dwellings: number }>(`
    SELECT decided_on AS day, count(*) FILTER (kind = 'names')::INT AS names, count(*) FILTER (kind = 'dwellings')::INT AS dwellings
    FROM (
      SELECT 'names' AS kind, decided_on FROM (${from(['curated_people', 'curated_orgs', 'curated_host_links', 'curated_cohost_links', 'curated_name_links', 'curated_ignored_names', 'curated_org_relations', 'curated_mail_drops'])})
      UNION ALL
      SELECT 'dwellings', decided_on FROM (${from(['curated_dwellings', 'curated_listing_dwellings', 'curated_registration_dwellings', 'curated_listing_registrations', 'curated_lodging_decisions'])})
    ) WHERE decided_on IS NOT NULL GROUP BY 1 ORDER BY 1`);
  // Days nobody reviewed are gaps, not left out.
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const days = rows.length ? Array.from({ length: (rows.at(-1)!.day - rows[0]!.day) / DAY_MS + 1 }, (_, i) => rows[0]!.day + i * DAY_MS) : [];
  return (
    <Section title="Reviewing" note="Facts in the curated files, by the day a reviewer last changed each.">
      <div className="relative h-44">
        <ChartBox isLoading={isLoading} error={error}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={days.map((day) => ({ names: 0, dwellings: 0, ...byDay.get(day), label: shortDate(day) }))} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" {...axisProps} minTickGap={16} />
              <YAxis {...axisProps} width={44} tickFormatter={int} />
              <Tooltip {...tooltipProps} formatter={(v) => int(Number(v))} />
              <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="names" name="People, companies and names" stackId="a" fill="#257de0" stroke="hsl(var(--background))" maxBarSize={28} isAnimationActive={false} />
              <Bar dataKey="dwellings" name="Dwellings and registrations" stackId="a" fill="#f47230" stroke="hsl(var(--background))" maxBarSize={28} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </ChartBox>
      </div>
    </Section>
  );
};

/** Days after which a run that works each day has plainly stopped. */
const STALE_DAYS = 3;

const ICONS = {
  good: <CircleCheck className="h-4 w-4 text-emerald-600" aria-label="Good" />,
  bad: <CircleAlert className="text-destructive h-4 w-4" aria-label="Needs fixing" />,
  look: <CircleHelp className="h-4 w-4 text-amber-600" aria-label="Worth a look" />,
};

const Check: FC<{ status: keyof typeof ICONS; label: string; children: ReactNode }> = ({ status, label, children }) => (
  <li className="flex gap-2 rounded-md border p-3">
    <span className="mt-0.5 shrink-0">{ICONS[status]}</span>
    <div>
      <p className="font-medium">{label}</p>
      <p className="text-muted-foreground text-xs">{children}</p>
    </div>
  </li>
);

const ago = (days: number) => (days < 1 ? 'today' : days < 2 ? 'yesterday' : `${Math.floor(days)} days ago`);

const Health: FC = () => {
  const { row, error } = useRow<{
    names_days: number | null;
    names_facts: number | null;
    dwellings_days: number | null;
    dwellings_error: string | null;
    dwellings: number | null;
    conflicts: number;
    private_linked: number;
    missing: number;
    unresolved: number;
  }>(`
    WITH known AS (SELECT person_id AS id FROM str.curated_people UNION SELECT org_id FROM str.curated_orgs
      UNION SELECT linked_id FROM str.curated_name_links WHERE verdict <> 'is_not' UNION SELECT linked_id FROM str.curated_host_links WHERE verdict <> 'is_not'
      UNION SELECT linked_id FROM str.curated_cohost_links WHERE verdict <> 'is_not')
    SELECT
      (SELECT date_diff('hour', max(loaded_at), now()::TIMESTAMP) / 24 FROM str.curated_name_load_runs) AS names_days,
      (SELECT arg_max(facts, loaded_at) FROM str.curated_name_load_runs) AS names_facts,
      (SELECT date_diff('hour', max(run_finished_at) FILTER (error_summary IS NULL), now()::TIMESTAMP) / 24 FROM str.dwelling_resolve_runs) AS dwellings_days,
      (SELECT arg_max(coalesce(error_summary, ''), run_finished_at) FROM str.dwelling_resolve_runs) AS dwellings_error,
      (SELECT count(DISTINCT dwelling_id) FROM str.dwelling_links)::INT AS dwellings,
      (SELECT coalesce(sum(conflict), 0) FROM str.linkage_history WHERE scope = 'all' AND day = (SELECT max(day) FROM str.linkage_history))::INT AS conflicts,
      (SELECT count(*) FROM str.derived_name_links l JOIN str.state_voters v ON l.linked_id = 'psnvoter' || v.voter_id WHERE upper(v.residence_address) = 'PRIVATE')::INT AS private_linked,
      (SELECT count(*) FROM known WHERE (starts_with(id, 'psnvoter')
          AND id[9:] NOT IN (SELECT voter_id FROM str.state_voters UNION ALL SELECT voter_id FROM str.former_state_voters))
        OR (starts_with(id, 'orgstate')
          AND id[9:] NOT IN (SELECT entity_number FROM str.state_entities UNION ALL SELECT entity_number FROM str.former_state_entities)))::INT AS missing,
      (SELECT count(*) FROM str.curated_former_ids f WHERE f.linked_id NOT IN (SELECT linked_id FROM str.linked_names))::INT AS unresolved`);
  if (error) return <Section title="Health"><p className="text-destructive">{error.message}</p></Section>;
  if (!row) return <Section title="Health"><p className="text-muted-foreground">Checking…</p></Section>;
  const fresh = (days: number | null) => (days !== null && days <= STALE_DAYS ? 'good' : 'bad');
  return (
    <Section title="Health">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Check status={fresh(row.names_days)} label="Names linked">
          {row.names_days === null ? 'Never.' : `Last linked ${ago(row.names_days)}, from ${int(row.names_facts)} reviewed facts.`}
        </Check>
        <Check status={row.dwellings_error ? 'bad' : fresh(row.dwellings_days)} label="Dwellings identified">
          {row.dwellings_error
            ? `The last run failed: ${row.dwellings_error}`
            : row.dwellings_days === null
              ? 'Never.'
              : `Last worked out ${ago(row.dwellings_days)}: ${int(row.dwellings)} dwellings.`}
        </Check>
        <Check status={row.conflicts ? 'look' : 'good'} label="Conflicts between reviewers’ links">
          {row.conflicts ? `${int(row.conflicts)} names are linked to several at once. See Conflicts below.` : 'None.'}
        </Check>
        <Check status={row.private_linked ? 'bad' : 'good'} label="Confidential voters">
          {row.private_linked ? `${int(row.private_linked)} links by rule name one. None should.` : 'No rule links one.'}
        </Check>
        <Check status={row.missing ? 'bad' : 'good'} label="Ids the State has">
          {row.missing ? `${int(row.missing)} people or companies in the files are not in the State’s, current or former.` : 'Every voter and company in the files is in the State’s.'}
        </Check>
        <Check status={row.unresolved ? 'bad' : 'good'} label="Old links to the site">
          {row.unresolved ? `${int(row.unresolved)} former ids lead to nobody the site shows.` : 'Every former id leads to a person or organization on the site.'}
        </Check>
      </ul>
    </Section>
  );
};
