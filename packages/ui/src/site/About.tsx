import { useEffect, useRef, useState, type FC, type ReactNode } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import { CONTACT_EMAIL, REPO_URL } from './links';
import { METHODS } from '../methods/methods';
import { SiteHeader } from './SiteHeader';
import { MCP_URL } from './sources';
import { SourceTable } from './SourceTable';

const doc = (path: string) => `${REPO_URL}/blob/main/${path}`;

const A: FC<{ href: string; children: ReactNode }> = ({ href, children }) => (
  <a href={href} className="text-foreground underline" target="_blank" rel="noreferrer">
    {children}
  </a>
);

const Section: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="mt-10">
    <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
    <div className="text-muted-foreground mt-3 space-y-3 leading-relaxed">{children}</div>
  </section>
);

/** Text to paste somewhere else, with a button that copies it. */
const Copyable: FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="bg-muted text-foreground flex items-start gap-3 rounded-md px-3 py-2 text-sm">
      <pre className="min-w-0 flex-1 overflow-x-auto">{text}</pre>
      <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})} className="text-muted-foreground hover:text-foreground text-xs">
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
};

const JSON_CONFIG = JSON.stringify({ mcpServers: { 'anchorage-housing': { type: 'http', url: MCP_URL } } }, null, 2);

const QUESTIONS = [
  'Which community councils have the most dwellings owned by someone whose mail goes outside Alaska?',
  'How many living units are in Fairview, and what is their median appraised value?',
  'Which hosts run the most active listings, and how many of those listings show a registration?',
];

/** How to connect an AI agent to the database's MCP server. `/about#ai` opens the page here. */
const AgentSection: FC = () => {
  const { hash } = useLocation();
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hash === 'ai') top.current?.scrollIntoView();
  }, [hash]);
  return (
    <div ref={top}>
      <Section title="Use it with an AI agent">
        <p>
          An AI agent such as Claude or ChatGPT can query the database for you and explain what it finds. Connect it to this
          address, which needs no account or key:
        </p>
        <Copyable text={MCP_URL} />
        <ul className="list-disc space-y-3 pl-5">
          <li>
            <strong className="text-foreground font-medium">Claude, web or desktop</strong>: open Settings, then Connectors, choose
            Add custom connector, and paste the address. The free plan allows one custom connector.
          </li>
          <li>
            <strong className="text-foreground font-medium">ChatGPT</strong>: add it as a custom MCP server on the web. Business, Enterprise
            and Edu plans offer this, as do Plus and Pro in developer mode. Free and Go do not.
          </li>
          <li>
            <strong className="text-foreground font-medium">Claude Code</strong>: run this command.
            <div className="mt-1.5">
              <Copyable text={`claude mcp add --transport http anchorage-housing ${MCP_URL}`} />
            </div>
          </li>
          <li>
            <strong className="text-foreground font-medium">Cursor, VS Code and other MCP clients</strong>: add this to the client's MCP
            settings.
            <div className="mt-1.5">
              <Copyable text={JSON_CONFIG} />
            </div>
          </li>
        </ul>
        <p>Then ask a question in plain words:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          {QUESTIONS.map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ul>
        <p>
          The agent can read the database's documentation as well as its tables. It can still misread a field, so ask it to show
          its query and check the caveats before relying on a number.
        </p>
      </Section>
    </div>
  );
};

/** What the project is, where its data comes from, and how to use it. */
export const About: FC = () => (
  <main className="bg-background h-full w-full overflow-y-auto">
    <SiteHeader />
    <article className="mx-auto max-w-3xl px-4 py-14">
      <h1 className="text-4xl font-semibold tracking-tight">About</h1>
      <p className="text-muted-foreground mt-5 text-lg leading-relaxed">
        Facts about housing in the Municipality of Anchorage are spread over many websites, each with its own search box and
        its own way of writing an address. This project reads them on a schedule, cleans them, links the records that
        describe the same place or person, and publishes the result as a single database. It is for researchers, policy
        makers, journalists and anyone who lives here.
      </p>

      <Section title="Who makes this">
        <p>
          I'm Nick Crews, a software engineer and a member of the Girdwood Board of Supervisors. As I learned about Girdwood's
          housing crisis, I was frustrated by the lack of public, reliable, comprehensive, recent and detailed data on the
          housing market in Anchorage, so I built this.
        </p>
        <p>
          This is a personal project, not the Board's, and all views on the site are my own. I have no financial ties to
          short-term rentals.
        </p>
      </Section>

      <Section title="Where the data comes from">
        <SourceTable />
        <p>
          Records are linked through what they share. A listing that shows a registration id leads to the
          registration, which gives an address, which gives a parcel and its owner. A record that lacks the shared fact stays
          unlinked rather than guessed at.
        </p>
        <p>
          Matching a name to a person or company is harder, since one name can be spelled several ways or shared by many
          people. A rule makes the match where only one fits, and an AI agent reviews the rest. These matches can be wrong, and
          each says how it was made. If one about you is wrong, please{' '}
          <A href={`mailto:${CONTACT_EMAIL}`}>tell us</A>.
        </p>
      </Section>

      <AgentSection />

      <Section title="What is measured and what is estimated">
        <p>
          Most fields are copied from their source as they stand, including its mistakes. A few are estimates. Airbnb, for
          example, shows whether a night is open or closed but not whether a closed night was booked, so bookings and earnings
          have a low and a high value. In the tables, the "i" beside a field's name says how to read it.
        </p>
        <p>These pages show how the ads are collected, the owners matched and the estimates made, what the data misses, and how far to trust it:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          {Object.values(METHODS).map(({ page, title }) => (
            <li key={page}>
              <Link to={page} className="text-foreground underline">
                {title}
              </Link>
            </li>
          ))}
        </ul>
        <p>
          The <A href={doc('docs/methodology.md')}>methodology</A> covers the rest, and what the data cannot tell you.
          Read its limitations before quoting a number.
        </p>
      </Section>

      <Section title="Names and addresses">
        <p>
          The site shows owners of record, registrants, hosts' names and addresses together with how a dwelling is used.
          Each of these is already public, and joining them lets every figure be traced to the listings and parcels behind
          it. Nothing about guests is stored. The <A href={`${REPO_URL}#privacy`}>privacy section</A> says what is published
          and why.
        </p>
        <p>
          To report a privacy problem with a record, email <A href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</A>.
        </p>
      </Section>

      <Section title="Download it">
        <p>
          The code and the full database are public on <A href={REPO_URL}>GitHub</A>, with{' '}
          <A href={doc('docs/tables.md')}>a description of every table</A>. To look around without downloading anything, use{' '}
          <Link to="/explore/{-$type}" className="text-foreground underline">
            the explorer
          </Link>.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions and corrections: <A href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</A>, or open an issue on{' '}
          <A href={`${REPO_URL}/issues`}>GitHub</A>.
        </p>
      </Section>
    </article>
  </main>
);
