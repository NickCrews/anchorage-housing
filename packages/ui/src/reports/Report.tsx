import { useCallback, useState, type FC, type ReactNode } from 'react';

import { Loading } from '../components/Loading';
import { InfoDialog } from '../components/InfoDialog';
import { SectionBar } from '../components/SectionBar';
import { RecordList, type List } from '../owners/RecordList';
import { SiteHeader } from '../site/SiteHeader';
import { OpenList } from './lists';

/** A report that answers one question, in sections that each answer a part of it. */
export const Report: FC<{
  title: string;
  intro: ReactNode;
  /** The parts the bar at the top jumps to, in order. Each is a `Part` with the same id. */
  sections: { id: string; name: string }[];
  /** What changes the whole report, kept at the top. */
  controls?: ReactNode;
  /** What the reader waits for. */
  loading?: string;
  error: string | null;
  /** The sections, or null while their data loads. */
  children: ReactNode;
}> = ({ title, intro, sections, controls, loading = 'Matching listings, dwellings and owners', error, children }) => {
  const [list, setList] = useState<List | null>(null);
  const closeList = useCallback(() => setList(null), []);
  return (
    <main className="bg-background relative h-full w-full overflow-y-auto">
      <SiteHeader />
      <div className="mx-auto max-w-5xl px-4 py-12 lg:px-8">
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-balance">{title}</h1>
        <p className="text-muted-foreground mt-5 max-w-3xl text-lg leading-relaxed">{intro}</p>
        {error ? (
          <pre className="text-destructive mt-8 text-sm whitespace-pre-wrap">{error}</pre>
        ) : children ? (
          <OpenList value={setList}>
            <div className="bg-background sticky top-0 z-30 mt-8 border-b pt-2 shadow-[0_4px_6px_-6px_rgb(0_0_0/0.3)]">
              <SectionBar sections={sections} />
              {controls}
            </div>
            {children}
          </OpenList>
        ) : (
          <div className="mt-8 h-48">
            <Loading message={loading} />
          </div>
        )}
      </div>
      {list && <RecordList list={list} onClose={closeList} />}
    </main>
  );
};

/** One part of a report: its question, the answer in a sentence or two, then the figures that show it. `lead` opens it for someone new to the subject, with what there is to wonder about. */
export const Part: FC<{ id: string; title: string; info?: ReactNode; lead?: ReactNode; answer: ReactNode; children: ReactNode }> = ({ id, title, info, lead, answer, children }) => (
  <section id={id} className="mt-14 scroll-mt-32">
    <div className="flex items-center gap-1">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      {info && <InfoDialog title={title}>{info}</InfoDialog>}
    </div>
    {lead && <p className="mt-2 max-w-3xl text-lg leading-relaxed text-pretty">{lead}</p>}
    <div className="text-muted-foreground mt-2 max-w-3xl space-y-3 leading-relaxed">{answer}</div>
    <div className="mt-6 space-y-8">{children}</div>
  </section>
);

/** A chart or table with a name that says what it shows. */
export const Chart: FC<{ title: string; note?: ReactNode; children: ReactNode }> = ({ title, note, children }) => (
  <figure className="min-w-0">
    <figcaption className="mb-3 text-sm font-semibold">{title}</figcaption>
    {children}
    {note && <p className="text-muted-foreground mt-2 max-w-3xl text-xs leading-relaxed">{note}</p>}
  </figure>
);

/** The figures a report opens with. */
export const Stats: FC<{ children: ReactNode }> = ({ children }) => <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-6 lg:grid-cols-4">{children}</dl>;
export const Stat: FC<{ value: ReactNode; label: ReactNode; note?: ReactNode }> = ({ value, label, note }) => (
  <div className="flex flex-col">
    <dt className="text-muted-foreground order-2 text-sm leading-snug">
      {label}
      {note && <span className="mt-0.5 block text-xs">{note}</span>}
    </dt>
    <dd className="text-3xl font-semibold tracking-tight tabular-nums">{value}</dd>
  </div>
);
