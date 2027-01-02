import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@sqlrooms/ui';
import { useNavigate } from '@tanstack/react-router';
import { createContext, useCallback, useContext, useMemo, useState, type CSSProperties, type FC, type ReactNode } from 'react';

import { InfoTip } from '../components/InfoTip';
import { Loading } from '../components/Loading';
import { Estimated } from '../estimates/Estimated';
import { int, pct1 } from '../format';
import { SERIES_COLORS } from '../reports/colors';
import { OpenList } from '../reports/lists';
import type { OWNERS_REPORT_PAGE, RULES_REPORT_PAGE } from '../reports/paths';
import { SiteHeader } from '../site/SiteHeader';
import * as explain from './explain';
import { ALL, type Data, type Dwelling, FEWEST, formatPick, type Group, groupFor, KINDS, LARGE_AREAS, neighborhoods, parsePick, type Pick } from './figures';
import { useOwners } from './useOwners';
import { InfoDialog } from '../components/InfoDialog';
import { MethodDialog } from './Method';
import { type List, RecordList } from './RecordList';
import { SectionBar } from '../components/SectionBar';
import { DwellingTip, PeopleTip } from './Tips';

/**
 * What the pages that compare groups of dwellings are made of. Each group has a
 * color, and a column with its controls at the top. Under them a measure is either a
 * row of figures, one in each group's column, or a chart with a bar for each group. Every figure is counted from the
 * `who_*` tables (`queries/owners.ts`), and a click opens the records it counts
 * (`RecordList.tsx`).
 */

/** The groups in the URL, as `area` or `area~kind`, with commas between. */
export interface GroupsSearch {
  groups?: string;
}
export const validateGroupsSearch = (search: Record<string, unknown>): GroupsSearch => (typeof search.groups === 'string' ? { groups: search.groups } : {});

export const pick = (area: string, kind = ALL): Pick => ({ area, kind });
const START = [pick(ALL), pick('Downtown'), pick('Girdwood')];
/** What a new column shows: the first of these with no column yet. */
const NEXT = [pick(ALL), pick('Downtown'), pick('Girdwood'), pick('Spenard'), pick('South Addition')];

/** Comparisons to pick in one step, in place of the columns there are. */
const PRESETS: { name: string; picks: Pick[] }[] = [
  { name: 'Neighborhoods', picks: START },
  { name: 'Booked often or occasionally', picks: [pick(ALL, 'often'), pick(ALL, 'occasional')] },
  { name: 'Top and bottom half of earners', picks: [pick(ALL, 'top-half'), pick(ALL, 'bottom-half')] },
  { name: 'Listed whole or by the room', picks: [pick(ALL, 'whole'), pick(ALL, 'rooms')] },
];

const toSearch = (picks: Pick[]): GroupsSearch => ({ groups: picks.map(formatPick).join(',') });

export const share = (n: number, of: number) => (of ? pct1(n / of) : '—');

/** Too few to show anything of. */
export const isSmall = (group: Group) => group.known.length < FEWEST;

export const Groups = createContext<Group[]>([]);

const gridClass = 'grid grid-cols-[repeat(var(--groups),minmax(0,1fr))] gap-x-2 sm:grid-cols-[12rem_repeat(var(--groups),minmax(0,1fr))] sm:gap-x-4';
const gridStyle = (groups: number) => ({ '--groups': groups }) as CSSProperties;
const tint = (column: number): CSSProperties => ({ background: `color-mix(in srgb, ${SERIES_COLORS[column]} 7%, transparent)` });

/** What a number counts. Every number on the page names its unit. */
type Unit = explain.Grain | 'listing' | 'person';
export const counted = (n: number, unit: Unit) => `${int(n)} ${unitName(n, unit)}`;
const unitName = (n: number, unit: Unit) => (n === 1 ? (unit === 'person' ? 'person or company' : unit) : unit === 'person' ? 'people and companies' : `${unit}s`);

/** The records behind a figure. */
type Listed = Omit<List, 'title' | 'text' | 'of'> & { of: Unit & List['of'] };
export const dwellingList = (dwellings: Dwelling[]): Listed => ({ of: 'dwelling', ids: dwellings.map((d) => d.id) });
export const personList = (ids: string[]): Listed => ({ of: 'person', ids });

/** A figure's records as a list with a title, and what the button that opens it says. */
export function recordsOf(listed: Listed | undefined, label: string, text: string): { label: string; list: List } | undefined {
  if (!listed || listed.ids.length === 0) return undefined;
  const count = counted(listed.ids.length, listed.of);
  return { label: `See the ${count}`, list: { ...listed, title: `${label}: ${count}`, text } };
}

/** The button that opens a figure's list, for its tip. */
function useListAction(list: Listed | undefined, label: string, text: string) {
  const open = useContext(OpenList);
  const records = recordsOf(list, label, text);
  return records && { label: records.label, onClick: () => open(records.list) };
}

/** What a block's shares are of: a name for the row, and for each group how many of them, whose they are, and who is not among them. */
interface Whole {
  label: string;
  count: (group: Group) => string;
  says: (group: Group) => explain.Explained;
  /** What to open the list of. */
  list?: (group: Group) => Listed;
}
export const WHOLE: Record<explain.Grain, Whole> = {
  dwelling: { label: 'Share of dwellings with a known owner', count: (g) => `${int(g.known.length)} ${explain.those(g)}`, says: (g) => explain.whole(g, 'dwelling'), list: (g) => dwellingList(g.known) },
  // Says that the place is the dwelling's, which is easily read as where the owner lives.
  owner: { label: 'Share of owners', count: (g) => `${counted(g.owners.length, 'owner')} of ${explain.those(g)}`, says: (g) => explain.whole(g, 'owner'), list: (g) => personList(g.owners.map((o) => o.id)) },
  operator: { label: 'Share of operators', count: (g) => `${counted(g.operators.length, 'operator')} of ${explain.those(g)}`, says: (g) => explain.whole(g, 'operator'), list: (g) => personList(g.operators.map((o) => o.id)) },
};

/**
 * Rows of measures, lined up under the groups' controls. On a phone a row's name goes above its figures.
 * `whole` heads the rows with what their shares are of, and how many of those each group has.
 */
export const Rows: FC<{ name: string; whole?: Whole; children: ReactNode }> = ({ name, whole, children }) => (
  <div role="table" aria-label={name} className={gridClass} style={gridStyle(useContext(Groups).length)}>
    <div role="row" className={whole ? 'contents' : 'sr-only'}>
      <span role="columnheader" className={whole && 'text-muted-foreground col-span-full pb-1 text-xs font-medium sm:col-span-1 sm:border-b sm:py-2'}>
        {whole?.label ?? 'Measure'}
      </span>
      {useContext(Groups).map((g, i) => (
        <span key={i} role="columnheader" className={whole && 'text-muted-foreground min-w-0 border-b px-2 py-2 text-xs font-medium tabular-nums sm:px-3'} style={whole && tint(i)}>
          <span className="sr-only">{g.label} </span>
          {whole &&
            (isSmall(g) ? (
              '—'
            ) : (
              <WholeTip whole={whole} group={g} word={`of ${whole.count(g)}`} />
            ))}
        </span>
      ))}
    </div>
    {children}
  </div>
);

/** What a group's shares are of, which explains itself and opens the list of them. */
export const WholeTip: FC<{ whole: Whole; group: Group; word: string }> = ({ whole, group, word }) => (
  <InfoTip label={group.label} word={word} action={useListAction(whole.list?.(group), group.label, whole.says(group).text)}>
    <TipText {...whole.says(group)} />
  </InfoTip>
);

const TipText: FC<explain.Explained> = ({ text, example }) => (
  <>
    <p>{text}</p>
    {example && (
      <p className="mt-1.5">
        <b className="font-medium">Example:</b> {example}
      </p>
    )}
  </>
);

/** A row's name, which explains itself on hover, focus or a tap when it `says` something. */
export const Name: FC<{ word: string; says?: explain.Explained }> = ({ word, says }) =>
  says ? (
    <InfoTip label={word} word={word}>
      <TipText {...says} />
    </InfoTip>
  ) : (
    word
  );

/** One measure, across the groups. */
export const Row: FC<{ name: ReactNode; cell: (group: Group, column: number) => ReactNode }> = ({ name, cell }) => (
  <div role="row" className="contents">
    <div role="rowheader" className="col-span-full pt-3 pb-1 text-sm sm:col-span-1 sm:border-b sm:py-2.5">
      {name}
    </div>
    {useContext(Groups).map((g, i) => (
      <div key={i} role="cell" className="min-w-0 border-b px-2 py-2 sm:px-3 sm:py-2.5" style={tint(i)}>
        {isSmall(g) ? <span className="text-muted-foreground text-sm">—</span> : cell(g, i)}
      </div>
    ))}
  </div>
);

/** A figure that says what it counts, with an example, on hover, focus or a tap. A click, or the button in the tip, opens the records it counts. */
const Told: FC<{ says: explain.Explained; column: number; list?: Listed; children: ReactNode }> = ({ says, column, list, children }) => {
  const { label } = useContext(Groups)[column]!;
  return (
    <InfoTip label={label} figure={children} action={useListAction(list, label, says.text)}>
      <TipText {...says} />
    </InfoTip>
  );
};

/** A share as a bar on a scale from none to all, with its count, and a note under it. */
export const Share: FC<{ column: number; n: number; of: number; unit: Unit; says: explain.Explained; list: Listed; note?: ReactNode }> = ({ column, n, of, unit, says, list, note }) => (
  <Told says={says} column={column} list={list}>
    <span className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
      <span className="font-semibold">{share(n, of)}</span>
      <span className="text-muted-foreground text-xs">{counted(n, unit)}</span>
    </span>
    <span className="bg-foreground/10 mt-1 block h-2 rounded-r">
      <span className="block h-full rounded-r" style={{ width: `${of ? (100 * n) / of : 0}%`, background: SERIES_COLORS[column] }} />
    </span>
    {note && <span className="text-muted-foreground mt-1 block text-xs tabular-nums">{note}</span>}
  </Told>
);

/** A plain count of the records in its list. */
export const Count: FC<{ column: number; unit: Unit; says: explain.Explained; list: Listed }> = ({ column, unit, says, list }) => (
  <Told says={says} column={column} list={list}>
    <span className="font-semibold tabular-nums">{int(list.ids.length)}</span> <span className="text-muted-foreground text-xs">{unitName(list.ids.length, unit)}</span>
  </Told>
);

export const Big: FC<{ column: number; n: number; unit: Unit; says: explain.Explained; list: Listed; children?: ReactNode }> = ({ column, n, unit, says, list, children }) => (
  <Told says={says} column={column} list={list}>
    <span className="flex flex-wrap items-baseline gap-x-1.5 font-semibold">
      <span className="text-xl tabular-nums sm:text-3xl">{int(n)}</span>
      <span className="text-sm">{unitName(n, unit)}</span>
    </span>
    <span className="text-muted-foreground block text-xs sm:text-sm">{children}</span>
  </Told>
);

export const Section: FC<{ id: string; title: string; children: ReactNode }> = ({ id, title, children }) => (
  <section id={id} className="mt-14 space-y-3">
    <h2 className="text-3xl font-semibold tracking-tight">{title}</h2>
    {children}
  </section>
);

/** Names the groups that are too small for figures. */
export const SmallGroups: FC = () => {
  const small = useContext(Groups).filter(isSmall);
  return small.length ? (
    <p className="text-muted-foreground mt-3 max-w-3xl text-sm">
      {small.map((g) => g.label).join(' and ')}: fewer than {FEWEST} listed dwellings with a known owner, too few to show.
    </p>
  ) : null;
};

const selectClass = 'bg-background h-8 w-full min-w-0 rounded-md border px-1 text-xs sm:px-2 sm:text-sm';

/** The top of a column: the two choices that make its group, where and which dwellings there. */
const ColumnControls: FC<{ column: number; value: Pick; places: string[]; onPick: (pick: Pick) => void; onRemove?: () => void }> = ({ column, value, places, onPick, onRemove }) => (
  <fieldset className="min-w-0 space-y-1 rounded-t-md border-t-4 p-1.5 sm:p-2" style={{ ...tint(column), borderColor: SERIES_COLORS[column] }}>
    <legend className="sr-only">Group {column + 1}</legend>
    <div className="flex flex-col-reverse items-end sm:flex-row sm:items-center sm:gap-1">
      <select aria-label={`Group ${column + 1}: where`} className={`${selectClass} font-medium`} value={value.area} onChange={(e) => onPick({ ...value, area: e.target.value })}>
        {LARGE_AREAS.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
        <optgroup label="Neighborhoods (community councils)">
          {/* One from the URL that has too few dwellings to be offered. */}
          {!places.includes(value.area) && !LARGE_AREAS.some((a) => a.id === value.area) && <option>{value.area}</option>}
          {places.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </optgroup>
      </select>
      {onRemove && (
        <button type="button" aria-label={`Remove group ${column + 1}`} title="Remove this group" onClick={onRemove} className="text-muted-foreground hover:text-foreground h-5 shrink-0 px-2 text-lg leading-none sm:h-8 sm:px-1">
          ×
        </button>
      )}
    </div>
    <select aria-label={`Group ${column + 1}: which dwellings`} className={selectClass} value={value.kind} onChange={(e) => onPick({ ...value, kind: e.target.value })}>
      {KINDS.map(({ group, kinds }) => {
        const options = kinds.map((k) => (
          <option key={k.id} value={k.id}>
            {k.label}
          </option>
        ));
        return group ? (
          <optgroup key={group} label={group}>
            {options}
          </optgroup>
        ) : (
          options
        );
      })}
    </select>
  </fieldset>
);

/** How a group's dwellings are chosen, and the people who come with them. */
const GroupsMade: FC = () => (
  <ul className="list-disc space-y-1.5 pl-5">
    <li>
      A group is a set of dwellings, together with the <PeopleTip word="people" /> who own or run them. Anyone who owns or runs at least one dwelling in the group is counted in it.
    </li>
    <li>The neighborhoods are the Muni's community councils. A council with fewer than {FEWEST} listed dwellings with a known owner can't be chosen by itself, but its dwellings still count in the larger areas.</li>
    <li>
      <Estimated>Nights booked and earnings are estimates</Estimated> for the finished months since we started collecting data in September 2026. They don't yet cover a summer, when a dwelling may be booked and earn very
      differently.
    </li>
    <li>The top and bottom halves rank <DwellingTip />, not people, across the whole Muni, so in one neighborhood the two halves can differ in size. Someone with a dwelling in each half is in both groups.</li>
    <li>When a group is chosen by how many dwellings an owner has, we count all of their listed dwellings in the Muni, wherever they are.</li>
    <li>Dwellings with fewer than 30 nights on record are left out of the groups based on bookings or earnings, because that is too little to judge by.</li>
  </ul>
);

/** The controls that stay on top, and the figures under them. */
const Columns: FC<{ page: GroupsPage; data: Data; picks: Pick[]; sections?: SectionName[]; children: ReactNode }> = ({ page, data, picks, sections, children }) => {
  const navigate = useNavigate();
  const places = useMemo(() => neighborhoods(data), [data]);
  const key = picks.map(formatPick).join(',');
  const groups = useMemo(() => key.split(',').map((text) => groupFor(data, parsePick(text)!)), [data, key]);
  const go = (next: Pick[]) => void navigate({ to: page, search: toSearch(next), replace: true, resetScroll: false });
  const next = NEXT.find((n) => !picks.some((p) => formatPick(p) === formatPick(n))) ?? NEXT[0]!;
  return (
    <Groups value={groups}>
      <div className="bg-background sticky top-0 z-30 mt-8 border-b pt-2 shadow-[0_4px_6px_-6px_rgb(0_0_0/0.3)]">
        {sections && <SectionBar sections={sections} />}
        <div className={gridClass} style={gridStyle(picks.length)}>
          <div className="col-span-full flex items-center gap-2 pb-1.5 sm:col-span-1 sm:flex-col sm:items-start sm:justify-center sm:gap-1 sm:pb-0">
            <div className="flex items-center gap-1">
              {picks.length < SERIES_COLORS.length && (
                <button type="button" onClick={() => go([...picks, next])} className="hover:bg-muted h-8 rounded-md border px-3 text-sm font-medium">
                  + Add group
                </button>
              )}
              <InfoDialog title="How the groups are made">
                <GroupsMade />
              </InfoDialog>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger className="hover:bg-muted h-8 rounded-md border px-3 text-sm font-medium">Presets ▾</DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {PRESETS.map((preset) => (
                  <DropdownMenuItem key={preset.name} onSelect={() => go(preset.picks)}>
                    {preset.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {picks.map((value, i) => (
            <ColumnControls
              key={i}
              column={i}
              value={value}
              places={places}
              onPick={(p) => go(picks.with(i, p))}
              onRemove={picks.length > 1 ? () => go(picks.toSpliced(i, 1)) : undefined}
            />
          ))}
        </div>
      </div>
      {children}
    </Groups>
  );
};

type GroupsPage = typeof OWNERS_REPORT_PAGE | typeof RULES_REPORT_PAGE;
type SectionName = { id: string; name: string };

/** Makes words that open the Methodology dialog. */
export type How = (words: string) => ReactNode;

/** A page that compares groups of dwellings. `sections` are the parts its bar at the top jumps to, in order. */
export const GroupsReport: FC<{
  page: GroupsPage;
  search: GroupsSearch;
  title: string;
  /** What the whole page's figures count, behind an "i" by the title. */
  info?: ReactNode;
  intro: (how: How) => ReactNode;
  sections?: SectionName[];
  children: (data: Data, how: How) => ReactNode;
}> = ({ page, search, title, info, intro, sections, children }) => {
  const { data, error } = useOwners();
  const [method, setMethod] = useState(false);
  const [list, setList] = useState<List | null>(null);
  const closeList = useCallback(() => setList(null), []);
  const how: How = (words) => (
    <button type="button" onClick={() => setMethod(true)} className="text-foreground underline decoration-dotted underline-offset-2">
      {words}
    </button>
  );
  const picks = (search.groups ?? '').split(',').flatMap((text) => parsePick(text) ?? []).slice(0, SERIES_COLORS.length);
  return (
    // `relative` keeps the `sr-only` table headers inside this scroll area, where they cannot stretch the document.
    <main className="bg-background relative h-full w-full overflow-y-auto">
      <SiteHeader />
      <div className="mx-auto max-w-6xl px-4 py-12 lg:px-8">
        {/* Inline, so that the "i" follows the last word of a title that wraps. */}
        <div className="max-w-3xl text-4xl font-semibold tracking-tight text-balance">
          <h1 className="inline">{title}</h1> {info}
        </div>
        <p className="text-muted-foreground mt-5 max-w-3xl text-lg leading-relaxed">{intro(how)}</p>
        {data ? (
          <OpenList value={setList}>
            <Columns page={page} data={data} picks={picks.length ? picks : START} sections={sections}>
              {children(data, how)}
            </Columns>
          </OpenList>
        ) : error ? (
          <pre className="text-destructive mt-8 text-sm whitespace-pre-wrap">{error}</pre>
        ) : (
          <div className="mt-8 h-48">
            <Loading message="Matching owners, operators and voters" />
          </div>
        )}
      </div>
      {list && <RecordList list={list} onClose={closeList} />}
      <MethodDialog data={data} open={method} onClose={() => setMethod(false)} />
    </main>
  );
};
