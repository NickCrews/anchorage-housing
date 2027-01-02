import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@sqlrooms/ui';
import { useNavigate } from '@tanstack/react-router';
import { createContext, useCallback, useContext, useMemo, useState, type CSSProperties, type FC, type ReactNode } from 'react';

import { InfoTip } from '../components/InfoTip';
import { Loading } from '../components/Loading';
import { Estimated } from '../estimates/Estimated';
import { int } from '../format';
import { share } from '../reports/cells';
import { Bars } from '../reports/charts';
import { SERIES_COLORS } from '../reports/colors';
import type { OWNERS_REPORT_PAGE, RULES_REPORT_PAGE } from '../reports/paths';
import { SiteHeader } from '../site/SiteHeader';
import * as explain from './explain';
import { ALL, type Data, type Dwelling, FEWEST, formatPick, type Group, groupFor, KINDS, LARGE_AREAS, neighborhoods, parsePick, type Pick } from './figures';
import { useOwners } from './useOwners';
import { InfoDialog } from '../components/InfoDialog';
import { Covered } from '../reports/Covered';
import { type List, RecordList } from './RecordList';
import { SectionBar } from '../components/SectionBar';
import { DwellingTip, PeopleTip } from './Tips';

/**
 * What the pages that compare groups of dwellings are made of. Each group has a
 * column of controls at the top, with its counts lined up under them, and a bar
 * of its color in every chart. Every figure is counted from the `who_*` tables
 * (`queries/owners.ts`), and opens the records it counts (`RecordList.tsx`).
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

/** Too few to show anything of. */
const isSmall = (group: Group) => group.known.length < FEWEST;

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

/** Opens a list. */
const OpenList = createContext<(list: List) => void>(() => {});

/** What opens a figure's list, for the button in its tip. */
function useListAction() {
  const open = useContext(OpenList);
  return (list: Listed, label: string, text: string) => {
    if (list.ids.length === 0) return undefined;
    const count = counted(list.ids.length, list.of);
    return { label: `See the ${count}`, onClick: () => open({ ...list, title: `${label}: ${count}`, text }) };
  };
}

/** Rows of counts, lined up under the groups' controls. On a phone a row's name goes above its figures. */
export const Rows: FC<{ name: string; children: ReactNode }> = ({ name, children }) => (
  <div role="table" aria-label={name} className={gridClass} style={gridStyle(useContext(Groups).length)}>
    <div role="row" className="sr-only">
      <span role="columnheader">Measure</span>
      {useContext(Groups).map((g, i) => (
        <span key={i} role="columnheader">
          {g.label}
        </span>
      ))}
    </div>
    {children}
  </div>
);

/** What a chapter's shares are of: how many of them each group has, and who they are. */
const WHOLE: Record<explain.Grain, { name: string; list: (group: Group) => Listed }> = {
  dwelling: { name: 'Dwellings with a known owner', list: (g) => dwellingList(g.known) },
  owner: { name: 'Owners', list: (g) => personList(g.owners.map((o) => o.id)) },
  operator: { name: 'Operators', list: (g) => personList(g.operators.map((o) => o.id)) },
};
export const Whole: FC<{ grain: explain.Grain }> = ({ grain }) => {
  const { name, list } = WHOLE[grain];
  return (
    <Rows name={name}>
      <Row
        name={<b className="font-semibold">{name}</b>}
        cell={(g, i) => (
          <Big column={i} unit={grain} n={list(g).ids.length} says={explain.whole(g, grain)} list={list(g)}>
            {grain === 'dwelling' ? `of ${int(g.dwellings.length)} listed` : `of ${explain.those(g)}`}
          </Big>
        )}
      />
    </Rows>
  );
};

export const TipText: FC<Partial<explain.Explained>> = ({ text, example }) => (
  <>
    {text && <p>{text}</p>}
    {example && (
      <p className="mt-1.5">
        <b className="font-medium">Example:</b> {example}
      </p>
    )}
  </>
);

/** A row's name, which explains itself on hover, focus or a tap. */
export const Name: FC<{ word: string; says: explain.Explained }> = ({ word, says }) => (
  <InfoTip label={word} word={word}>
    <TipText {...says} />
  </InfoTip>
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
const Told: FC<{ says: explain.Explained; column: number; list: Listed; children: ReactNode }> = ({ says, column, list, children }) => {
  const { label } = useContext(Groups)[column]!;
  return (
    <InfoTip label={label} figure={children} action={useListAction()(list, label, says.text)}>
      <TipText {...says} />
    </InfoTip>
  );
};

/** What a chart shows for one group: how long its bar is, or NaN for a share of nothing, and the records it counts. */
interface Figure {
  value: number;
  note?: string;
  text: string;
  list: Listed;
}
/** A share for every group, as bars side by side. */
export const Shares: FC<{ rows: { key: string; name: string; help: ReactNode; of: (group: Group) => Figure }[] }> = ({ rows }) => {
  const groups = useContext(Groups);
  const actionFor = useListAction();
  return (
    <Bars
      series={groups.map((g) => g.label)}
      rows={rows.map(({ key, name, help, of }) => ({
        key,
        name,
        help,
        marks: groups.map((g) => {
          if (isSmall(g)) return null;
          const { value, note, text, list } = of(g);
          return { value: value || 0, text: share(value), note, tip: text, action: actionFor(list, `${g.label}, ${name}`, text) };
        }),
      }))}
    />
  );
};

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
      A group is every listed <DwellingTip word="dwelling" /> of one kind in one area, even if only a room in it is listed, together with the <PeopleTip word="people" /> who own or run them.
    </li>
    <li>
      Some dwellings can't be matched to a parcel record, often because the license behind their registration names no parcel. They count as dwellings, but not in any share that depends on knowing the owner.
    </li>
    <li>The number of people who live in the Muni leaves out companies. It is probably higher than shown, because we don't know where many operators live.</li>
    <li>A neighborhood with fewer than {FEWEST} listed dwellings with a known owner can't be chosen by itself, but its dwellings still count in the larger areas.</li>
    <li>
      <Estimated>Nights booked and earnings are estimates</Estimated>. <Covered />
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

/** A page that compares groups of dwellings. `sections` are the parts its bar at the top jumps to, in order. */
export const GroupsReport: FC<{
  page: GroupsPage;
  search: GroupsSearch;
  title: string;
  /** What only this page needs to explain, behind an "i" by the title. */
  info?: ReactNode;
  intro: ReactNode;
  sections?: SectionName[];
  children: (data: Data) => ReactNode;
}> = ({ page, search, title, info, intro, sections, children }) => {
  const { data, error } = useOwners();
  const [list, setList] = useState<List | null>(null);
  const closeList = useCallback(() => setList(null), []);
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
        <p className="text-muted-foreground mt-5 max-w-3xl text-lg leading-relaxed">{intro}</p>
        {data ? (
          <OpenList value={setList}>
            <Columns page={page} data={data} picks={picks.length ? picks : START} sections={sections}>
              {children(data)}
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
    </main>
  );
};
