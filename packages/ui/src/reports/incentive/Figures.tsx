import type { FC, ReactNode } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { InfoTip } from '../../components/InfoTip';
import { int, money } from '../../format';
import { axisProps, tooltipProps } from '../../components/ui';
import { calculus, coveredShare, median, benefitOf, PROFILE, PROFILES, type Dwelling, type Profile } from './model';
import type { Settings } from './settings';

/** One color per kind of owner, and gray where we don't know. */
const PROFILE_COLOR: Record<Profile, string> = { home: '#f2a600', spare: '#00b894', getaway: '#f47230', single: '#257de0', fleet: '#6a4ce2', unknown: '#b9bdc4' };
const SHORT = '#257de0';
const LONG = '#f47230';
const BENEFIT = '#00b894';

const Key: FC<{ color: string; children: ReactNode }> = ({ color, children }) => (
  <span className="inline-flex items-center gap-1.5">
    <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} aria-hidden />
    {children}
  </span>
);

export interface Area {
  name: string;
  dwellings: Dwelling[];
}

/** Groups smaller than this are not counted out or averaged, since they could point to one owner. */
const FEWEST = 10;
const fewOr = (n: number) => (n > 0 && n < FEWEST ? `under ${FEWEST}` : int(n));

/** To the nearest hundred: the figures are no closer than that. */
const hundreds = (n: number) => money(100 * Math.round(n / 100));

const share = (part: number, all: number) => (all ? (100 * part) / all : 0);
/** Below this width a part's percentage doesn't fit in it. */
const LABEL_FROM = 7;

/** Who owns the dwellings in each area, as parts of a whole, with a table of the same counts. */
export const ProfileBars: FC<{ areas: Area[] }> = ({ areas }) => (
  <div>
    <div className="space-y-3">
      {areas.map(({ name, dwellings }) => (
        <div key={name}>
          <p className="mb-1 text-sm">
            <span className="font-medium">{name}</span> <span className="text-muted-foreground">{int(dwellings.length)} dwellings</span>
          </p>
          <div className="flex h-8 gap-0.5">
            {PROFILES.map((profile) => {
              const n = dwellings.filter((d) => d.profile === profile).length;
              const percent = share(n, dwellings.length);
              return n === 0 ? null : (
                <div key={profile} style={{ width: `${percent}%`, background: PROFILE_COLOR[profile] }} title={`${PROFILE[profile].name}: ${n < FEWEST ? `under ${FEWEST} dwellings` : `${int(n)} dwellings, ${Math.round(percent)}%`}`} className="flex min-w-0 items-center justify-center rounded-sm text-xs font-semibold text-neutral-950">
                  {percent >= LABEL_FROM && n >= FEWEST && <span className="rounded bg-white/85 px-1 tabular-nums">{Math.round(percent)}%</span>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
    <div className="mt-5 overflow-x-auto">
      <table className="w-full min-w-[30rem] text-sm">
        <thead className="text-muted-foreground text-left text-xs">
          <tr className="border-b">
            <th className="py-1.5 pr-3 font-medium">What the dwelling is to its owner</th>
            {areas.map((a) => (
              <th key={a.name} className="py-1.5 pl-3 text-right font-medium">
                {a.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PROFILES.map((profile) => (
            <tr key={profile} className="border-b">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                <span className="flex items-center gap-1.5">
                  <Key color={PROFILE_COLOR[profile]}>{PROFILE[profile].name}</Key>
                  <InfoTip label={PROFILE[profile].name} text={PROFILE[profile].about} />
                </span>
              </th>
              {areas.map((a) => (
                <td key={a.name} className="py-1.5 pl-3 text-right tabular-nums">
                  {fewOr(a.dwellings.filter((d) => d.profile === profile).length)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
);

/** A typical year for each kind of owner in one area: what they keep now, and what they would keep with a tenant. */
export const YearBars: FC<{ dwellings: Dwelling[]; settings: Settings }> = ({ dwellings, settings }) => {
  const rows = PROFILES.filter((p) => p !== 'home' && p !== 'unknown').flatMap((profile) => {
    const of = dwellings.filter((d) => d.profile === profile);
    const years = of.flatMap((d) => calculus(d, settings) ?? []);
    if (years.length < FEWEST) return [];
    return [{
      profile,
      n: of.length,
      short: median(years.map((y) => y.short))!,
      long: median(years.map((y) => y.long))!,
      ownUse: years[0]!.ownUse,
      benefit: median(of.map((d) => benefitOf(d, settings)))!,
    }];
  });
  const widest = Math.max(...rows.map((r) => Math.max(r.short + r.ownUse, r.long + r.benefit)), 1);
  const width = (n: number) => `${(100 * Math.max(0, n)) / widest}%`;
  return (
    <div>
      <div className="text-muted-foreground mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <Key color={SHORT}>Short-term, after costs</Key>
        <Key color="#a8cbf3">Worth of their own stays</Key>
        <Key color={LONG}>Long-term, after costs</Key>
        <Key color={BENEFIT}>The benefit</Key>
      </div>
      <div className="space-y-4">
        {rows.map((r) => {
          const ahead = r.long + r.benefit - r.short - r.ownUse;
          return (
            <div key={r.profile}>
              <div className="mb-1 flex flex-wrap justify-between gap-x-4 text-sm">
                <span>
                  <span className="font-medium">{PROFILE[r.profile].name}</span> <span className="text-muted-foreground">{int(r.n)} dwellings</span>
                </span>
                <span className="text-muted-foreground tabular-nums">
                  Changing {ahead >= 0 ? 'gains' : 'costs'} about <b className="text-foreground font-semibold">{hundreds(Math.abs(ahead))}</b> a year
                </span>
              </div>
              <Bar parts={[{ value: r.short, color: SHORT }, { value: r.ownUse, color: '#a8cbf3' }]} label={`${hundreds(r.short)}${r.ownUse ? ` + ${hundreds(r.ownUse)}` : ''}`} width={width} />
              <Bar parts={[{ value: r.long, color: LONG }, { value: r.benefit, color: BENEFIT }]} label={`${hundreds(r.long)} + ${hundreds(r.benefit)}`} width={width} />
            </div>
          );
        })}
      </div>
    </div>
  );
};

const Bar: FC<{ parts: { value: number; color: string }[]; label: string; width: (n: number) => string }> = ({ parts, label, width }) => (
  <div className="mt-0.5 flex items-center gap-2" title={label}>
    <div className="flex h-4 min-w-0 flex-1 gap-0.5">
      {parts.map((p) => (p.value > 0 ? <div key={p.color} className="h-full last:rounded-r" style={{ width: width(p.value), background: p.color }} /> : null))}
    </div>
    <span className="w-32 shrink-0 text-xs tabular-nums">{label}</span>
  </div>
);

const STEP = 1000;
const HIGHEST = 30_000;

/** Percent of dwellings for which each size of benefit covers what the owner gives up. */
export const CoveredChart: FC<{ girdwood: Dwelling[]; elsewhere: Dwelling[]; settings: Settings; typical: number | null }> = ({ girdwood, elsewhere, settings, typical }) => {
  const gaps = (dwellings: Dwelling[]) => dwellings.filter((d) => d.profile !== 'home').flatMap((d) => calculus(d, settings)?.gap ?? []);
  const [here, there] = [gaps(girdwood), gaps(elsewhere)];
  const data = Array.from({ length: HIGHEST / STEP + 1 }, (_, i) => ({ benefit: i * STEP, girdwood: coveredShare(here, i * STEP), elsewhere: coveredShare(there, i * STEP) }));
  return (
    <div>
      <div className="text-muted-foreground mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <Key color={SHORT}>Girdwood</Key>
        <Key color={LONG}>Outside Girdwood</Key>
      </div>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 18, right: 12, bottom: 18, left: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="benefit" type="number" domain={[0, HIGHEST]} ticks={[0, 5000, 10000, 15000, 20000, 25000, 30000]} tickFormatter={(n: number) => (n ? `$${n / 1000}k` : '$0')} {...axisProps} label={{ value: 'Benefit a year', position: 'insideBottom', offset: -12, fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(n: number) => `${n}%`} width={40} {...axisProps} />
            <Tooltip {...tooltipProps} cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeWidth: 1 }} formatter={(value: number, name: string) => [`${Math.round(value)}%`, name]} labelFormatter={(n: number) => `${money(n)} a year covers`} />
            {typical !== null && typical <= HIGHEST && (
              <ReferenceLine x={typical} stroke="hsl(var(--foreground))" strokeDasharray="4 3" label={{ value: `This policy: ${hundreds(typical)}`, position: typical > HIGHEST / 2 ? 'insideTopRight' : 'insideTopLeft', fontSize: 11, fill: 'hsl(var(--foreground))' }} />
            )}
            <Line name="Girdwood" dataKey="girdwood" stroke={SHORT} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line name="Outside Girdwood" dataKey="elsewhere" stroke={LONG} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
