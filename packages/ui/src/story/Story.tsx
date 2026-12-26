import { useEffect, useRef, type FC, type ReactNode } from 'react';
import { STR_REPORT_PAGE } from '../reports/paths';
import { longDate } from '../format';
import { Link, useLocation } from '@tanstack/react-router';
import { CONTACT_EMAIL, REPO_URL } from '../site/links';
import { SiteHeader } from '../site/SiteHeader';
import { ScrollRootContext } from './Chapter';
import { HostRevenue } from './chapters/HostRevenue';
import { Incentives } from './chapters/Incentives';
import { ListingRevenue } from './chapters/ListingRevenue';
import { Locals } from './chapters/Locals';
import { MuniIncome } from './chapters/MuniIncome';
import { NightlyRates } from './chapters/NightlyRates';
import { Occupancy } from './chapters/Occupancy';
import { Supply } from './chapters/Supply';
import { Tourism } from './chapters/Tourism';
import { WhoEarns } from './chapters/WhoEarns';
import { Estimated } from '../estimates/Estimated';
import { isDefault, modelLabel } from '@anchorage-housing/booking-model/assumptions';
import { useRoomStore } from '../store';
import { StoryProvider, useStory } from './context';

const CHAPTERS = [
  ['q1', 'Earnings'],
  ['q2', 'Hosts'],
  ['q3', 'Prices'],
  ['q4', 'Occupancy'],
  ['q5', 'How many'],
  ['q6', 'Compared with rent'],
  ['q7', 'Visitors'],
  ['q8', 'Neighborhoods'],
  ['q9', 'Room tax'],
  ['q10', 'Owners'],
] as const;

const scrollToSection = (id: string) => document.getElementById(id)?.scrollIntoView();

/** Scrolls to the section the URL's hash names, such as `#q3`, when the report opens and when the hash changes. */
const ScrollToRoute: FC = () => {
  const { hash: section } = useLocation();
  useEffect(() => {
    if (section) scrollToSection(section);
  }, [section]);
  return null;
};

/**
 * The short-term rentals report: the site header, a work-in-progress banner,
 * a header with the Methodology button and section links, then one section per
 * question. The page scrolls inside `main`, which the sections' step
 * observers watch.
 */
export const Story: FC = () => {
  const scrollRef = useRef<HTMLElement | null>(null);
  return (
      <StoryProvider>
        <ScrollRootContext.Provider value={scrollRef}>
          <main ref={scrollRef} className="bg-background h-full w-full overflow-y-auto scroll-smooth">
            <SiteHeader />
            <Banner />
            <Header />
            <Intro />
            <ListingRevenue />
            <HostRevenue />
            <NightlyRates />
            <Occupancy />
            <Supply />
            <Incentives />
            <Tourism />
            <Locals />
            <MuniIncome />
            <WhoEarns />
            <Footer />
            <ScrollToRoute />
          </main>
        </ScrollRootContext.Provider>
      </StoryProvider>
  );
};

const Banner: FC = () => (
  <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-[13px] text-amber-950 lg:px-8 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
    <strong>Work in progress.</strong> These numbers are rough and still changing; please don't quote them yet.
    Questions or corrections:{' '}
    <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
      {CONTACT_EMAIL}
    </a>
    .
  </div>
);

/** A link to a section. The click scrolls too, since following a link to the URL already open changes nothing. */
const SectionLink: FC<{ id: string; className: string; children: ReactNode }> = ({ id, className, children }) => (
  <Link to={STR_REPORT_PAGE} hash={id} onClick={() => scrollToSection(id)} className={className}>
    {children}
  </Link>
);

/** Opens the estimates dialog, and names the estimate the charts show. */
const Methodology: FC = () => {
  const { assumptions } = useStory();
  const explain = useRoomStore((s) => s.estimates.explain);
  return (
    <button type="button" onClick={() => explain()} className="hover:bg-muted flex shrink-0 flex-col rounded-md border px-2.5 py-1 text-left leading-tight">
      <span className="text-xs font-medium">Methodology</span>
      <span className="text-muted-foreground text-[11px]">
        {modelLabel(assumptions.model)}
        {isDefault({ ...assumptions, model: 'middle' }) ? '' : ', adjusted'}
      </span>
    </button>
  );
};

const Header: FC = () => (
  <header className="bg-background/95 sticky top-0 z-40 flex h-12 items-center gap-3 border-b px-4 backdrop-blur lg:px-8">
    <Methodology />
    <div className="flex shrink-0 items-center gap-1.5 text-sm">
      <SectionLink id="top" className="font-semibold">
        Short-term rentals
      </SectionLink>
    </div>
    <nav className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto text-xs">
      {CHAPTERS.map(([id, label]) => (
        <SectionLink key={id} id={id} className="text-muted-foreground hover:bg-muted hover:text-foreground shrink-0 rounded px-1.5 py-1">
          {label}
        </SectionLink>
      ))}
    </nav>
  </header>
);

const Intro: FC = () => {
  const { meta } = useStory();
  return (
    <section id="top" className="mx-auto max-w-3xl px-4 py-14 lg:py-20">
      <p className="text-muted-foreground font-mono text-xs tracking-wider uppercase">Municipality of Anchorage</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight text-balance">
        How do short-term rentals work in Anchorage?
      </h1>
      <p className="text-muted-foreground mt-5 text-lg leading-relaxed">
        Every day we record every Airbnb listing in the Municipality of Anchorage: which nights are booked, what
        each one charges, who runs it and who owns the dwelling. Each section below asks one question. Read on
        the left; the chart, map and table follow along.
      </p>
      <p className="text-muted-foreground mt-4 leading-relaxed">
        This report describes how short-term rentals operate. It doesn't measure their effect on rents, home prices or
        the local economy, and it takes no position on how they should be regulated.
      </p>
      <p className="text-muted-foreground mt-4 leading-relaxed">
        You can explore too. Drag across a chart, click a bar, or open the menu at the top of a table column, to narrow
        everything in that section to those listings. Click a dot on the map or a row in the table to see one
        listing up close, and the badges there to follow it to its host, parcel and registration.
      </p>
      <p className="text-muted-foreground mt-4 text-sm">
        Recorded daily since <strong className="text-foreground">{meta ? longDate(meta.firstRunDate) : '…'}</strong>,
        most recently on <strong className="text-foreground">{meta ? longDate(meta.latestRunDate) : '…'}</strong>.
        Earnings and bookings are estimates, and earnings are what guests paid, before the host's costs.{' '}
        <Estimated>See how they are made</Estimated>, and change what they assume.
      </p>
    </section>
  );
};

const Footer: FC = () => (
  <footer className="text-muted-foreground border-t px-4 py-10 text-center text-sm lg:px-8">
    The code and the full database behind this page are public on{' '}
    <a className="underline" href={REPO_URL} target="_blank" rel="noreferrer">
      GitHub
    </a>
    . Questions or corrections:{' '}
    <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>
      {CONTACT_EMAIL}
    </a>
    .
  </footer>
);
