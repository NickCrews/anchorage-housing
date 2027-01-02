import { createContext, useCallback, useContext, useState, type FC, type ReactNode } from 'react';

import { InfoTip } from '../components/InfoTip';
import { Loading } from '../components/Loading';
import { MethodDialog } from './Method';
import { SectionBar } from '../components/SectionBar';
import { int, pct1 } from '../format';
import { Bars, type Bar, type BarRow } from '../reports/charts';
import { OpenList } from '../reports/lists';
import { Chart } from '../reports/Report';
import { SiteHeader } from '../site/SiteHeader';
import { DwellingGroupPicker, type GroupsPage, type GroupsSearch, useGroups } from './DwellingGroups';
import * as explain from './explain';
import { type Data, type Dwelling, FEWEST, type Group } from './figures';
import { type List, RecordList } from './RecordList';
import { useOwners } from './useOwners';

/**
 * What the pages about the owners of groups of dwellings are made of. The groups are
 * picked at the top, and a measure is a chart with a bar for each. Every figure is counted
 * from the `who_*` tables (`queries/owners.ts`), and opens the records it counts
 * (`RecordList.tsx`).
 */

export const share = (n: number, of: number) => (of ? pct1(n / of) : '—');

/** Too few to show anything of. */
export const isSmall = (group: Group) => group.known.length < FEWEST;

export const Groups = createContext<Group[]>([]);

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

/** What a group's shares are of, which explains itself and opens the list of them. */
const WholeTip: FC<{ whole: Whole; group: Group }> = ({ whole, group }) => (
  <InfoTip label={group.label} word={whole.count(group)} action={useListAction(whole.list?.(group), group.label, whole.says(group).text)}>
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

/** A plain figure that says what it counts on hover, focus or a tap. A click, or the button in the tip, opens the records. */
export const Told: FC<{ group: Group; says: explain.Explained; list: Listed; children: ReactNode }> = ({ group, says, list, children }) => (
  <InfoTip label={group.label} figure={children} action={useListAction(list, group.label, says.text)}>
    <TipText {...says} />
  </InfoTip>
);

/** A row of a chart with a bar for each group. */
export type GroupRow = Omit<BarRow, 'marks'> & { mark: (group: Group, index: number) => Bar };

/** Shares of each group, as bars side by side. Its key says how many they are of. */
export const GroupBars: FC<{ whole: Whole; title?: string; rows: GroupRow[] }> = ({ whole, title = whole.label, rows }) => {
  const groups = useContext(Groups);
  return (
    <Chart title={title}>
      <Bars
        rows={rows.map(({ mark, ...row }) => ({ ...row, marks: groups.map((g, i) => (isSmall(g) ? null : mark(g, i))) }))}
        series={groups.map((g) => g.label)}
        keys={groups.map((g, i) => (isSmall(g) ? `${g.label}: too few to show` : <WholeTip key={i} whole={whole} group={g} />))}
      />
    </Chart>
  );
};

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
  const groups = useGroups(search, data);
  const [method, setMethod] = useState(false);
  const [list, setList] = useState<List | null>(null);
  const closeList = useCallback(() => setList(null), []);
  const how: How = (words) => (
    <button type="button" onClick={() => setMethod(true)} className="text-foreground underline decoration-dotted underline-offset-2">
      {words}
    </button>
  );
  return (
    // `relative` keeps the `sr-only` table headers inside this scroll area, where they cannot stretch the document.
    <main className="bg-background relative h-full w-full overflow-y-auto">
      <SiteHeader />
      <div className="mx-auto max-w-5xl px-4 py-12 lg:px-8">
        {/* Inline, so that the "i" follows the last word of a title that wraps. */}
        <div className="max-w-3xl text-4xl font-semibold tracking-tight text-balance">
          <h1 className="inline">{title}</h1> {info}
        </div>
        <p className="text-muted-foreground mt-5 max-w-3xl text-lg leading-relaxed">{intro(how)}</p>
        {data ? (
          <OpenList value={setList}>
            <div className="bg-background sticky top-0 z-30 mt-8 border-b pt-2 shadow-[0_4px_6px_-6px_rgb(0_0_0/0.3)]">
              {sections && <SectionBar sections={sections} />}
              <DwellingGroupPicker page={page} data={data} groups={groups} />
            </div>
            <Groups value={groups}>{children(data, how)}</Groups>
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
