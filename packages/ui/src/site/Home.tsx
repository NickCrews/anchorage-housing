import { Link } from '@tanstack/react-router';
import type { FC, ReactNode } from 'react';
import { dashboardPage, DASHBOARDS } from '../dashboards/dashboards';
import { REPORTS } from '../reports/reports';
import { SiteHeader } from './SiteHeader';
import { SourceTable } from './SourceTable';

/** The homepage: what the project is, a card for the explorer, the sources, then a card for every dashboard and report. */
export const Home: FC = () => (
  <main className="bg-background h-full w-full overflow-y-auto">
    <SiteHeader />
    <div className="mx-auto max-w-6xl px-4 py-14 lg:px-8">
      <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-balance">One database for housing in Anchorage</h1>
      <div className="text-muted-foreground mt-5 max-w-3xl space-y-4 text-lg leading-relaxed">
        <p>
          Who owns each property, what is built on it, how it is licensed and what it rents for: records from many public
          sources, cleaned, linked to one another and updated automatically. It covers the whole Municipality of Anchorage, from Girdwood to Eklutna,
          and anyone can use it for free.
        </p>
        <p>
          Browse it here, read the reports, download it, or{' '}
          <Link to="/about" hash="ai" className="text-foreground underline">
            ask an AI agent about it
          </Link>
          .{' '}
          <Link to="/about" className="text-foreground underline">
            About the project
          </Link>
        </p>
      </div>

      <Link to="/explore/{-$type}" className="group hover:border-foreground/40 mt-10 grid overflow-hidden rounded-lg border md:grid-cols-[3fr_2fr]">
        <Preview file="explorer.jpg" />
        <div className="flex flex-col justify-center p-6">
          <h2 className="text-2xl font-semibold tracking-tight group-hover:underline">Explore the data</h2>
          <p className="text-muted-foreground mt-2 leading-relaxed">
            Every parcel, dwelling, rental listing and registration on one map and in linked tables. Filter by any field, and
            open a record to follow it to its owner, its property and everything else tied to it.
          </p>
        </div>
      </Link>

      <section className="mt-14">
        <h2 className="text-2xl font-semibold tracking-tight">What's in it</h2>
        <p className="text-muted-foreground mt-1 mb-5">Each source is read on its own schedule, and the database is rebuilt after each read.</p>
        <SourceTable />
      </section>

      <Section title="Dashboards" about="The map, charts and tables, set up for one topic.">
        {DASHBOARDS.map((d) => (
          <Card key={d.slug} page={dashboardPage(d.slug)} preview={d.preview} title={d.title} summary={d.summary} />
        ))}
      </Section>
      <Section title="Reports" about="Questions answered in words and charts, as evidence for housing policy.">
        {REPORTS.map((r) => (
          <Card key={r.page} page={r.page} preview={r.preview} topic={r.topic} title={r.title} summary={r.summary} />
        ))}
      </Section>
    </div>
  </main>
);

const Section: FC<{ title: string; about: string; children: ReactNode }> = ({ title, about, children }) => (
  <section className="mt-14">
    <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
    <p className="text-muted-foreground mt-1">{about}</p>
    <div className="mt-5 grid gap-5 sm:grid-cols-2">{children}</div>
  </section>
);

const Card: FC<{ page: string; preview?: string; topic?: string; title: string; summary: string }> = ({ page, preview, topic, title, summary }) => (
  <Link to={page} className="group hover:border-foreground/40 flex flex-col overflow-hidden rounded-lg border">
    {preview && <Preview file={preview} />}
    <div className="p-5">
      {topic && <p className="text-muted-foreground text-sm">{topic}</p>}
      <h3 className="text-lg font-semibold tracking-tight text-balance group-hover:underline">{title}</h3>
      <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{summary}</p>
    </div>
  </Link>
);

/** Decorative: the card's text says where it leads. */
const Preview: FC<{ file: string }> = ({ file }) => (
  <img src={`${import.meta.env.BASE_URL}previews/${file}`} alt="" loading="lazy" className="bg-muted aspect-[2/1] w-full border-b object-cover object-center" />
);
