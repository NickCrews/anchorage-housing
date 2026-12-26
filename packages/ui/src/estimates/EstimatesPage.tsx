import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState, type FC, type ReactNode } from 'react';

import { int, money, pct1 } from '../format';
import { LONG_STAY_PRICES } from '@anchorage-housing/booking-model/nights';
import { LISTING_STATUS } from '@anchorage-housing/booking-model/use';
import { sqlString, useQuery } from '../records/sql';
import { REPO_URL } from '../site/links';
import { SiteHeader } from '../site/SiteHeader';
import { useRoomStore } from '../store';
import { COLOR, Segmented, Swatch } from '../story/ui';
import { Cases } from './Cases';
import { Decide, Slider } from './Decide';
import { BlindSpot, ChanceByLength, HidingTest } from './Diagrams';
import { DOUBLE_COUNTED, EVIDENCE_DATES, LONG_STAY_LABELS } from './evidence';
import { HiddenTest, ReviewTest, RuleTest } from './Tests';
import { Watched } from './Watched';

/** How bookings and earnings are estimated, shown step by step, and how the method was tested. */
export const EstimatesPage: FC = () => {
  const explain = useRoomStore((s) => s.estimates.explain);
  return (
    <main className="bg-background h-full w-full overflow-y-auto">
      <SiteHeader />
      <article className="mx-auto max-w-3xl px-4 py-14">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">How we estimate bookings and earnings</h1>
        <p className="text-muted-foreground mt-5 text-lg leading-relaxed">
          Airbnb shows whether a night is open or closed. It never says whether a closed night was booked. We look at every
          listing's calendar daily and work it out from <em>how</em> nights close, and from the reviews guests leave.
        </p>

        <Part n={1} title="What Airbnb shows, and what we want to know">
          <Reveal />
        </Part>

        <Part n={2} title="Watch the nights close">
          <p>
            One booking closes its nights at the same moment. So nights that closed between two of our looks are one event, and
            guests who stay back to back show up as separate ones. Stars mark the days a guest who wrote a review checked out. This is a real listing:
          </p>
          <Figure>
            <Watched />
          </Figure>
        </Part>

        <Part n={3} title="Why it's hard to tell">
          <p>
            Most nights are easy. The cases below are not. Each is a made-up listing: what we would have seen, day by day, and the <em>stories</em> that
            fit it. When more than one fits, no amount of cleverness finds the true one. Press Play to watch a month go by.
          </p>
          <Figure>
            <Cases />
          </Figure>
        </Part>

        <Part n={4} title="Guest or host?">
          <p>
            A review settles it: Airbnb dates it by the day the guest left, and often says how long they stayed. Most guests never write
            one. Then the closing's length, the listing's minimum stay and when it closed say how likely a guest is. Try some.
          </p>
          <Figure>
            <Decide />
          </Figure>
          <p>
            We count each night by that chance. Ten nights with a 70% chance count as 7 booked nights: wrong for that listing either
            way, but right on average over many. Some listings also shut each night a day or more ahead, booked or not. Where we see
            that habit, those closings count as no one. And when two of a host's listings close for the same nights at once, each counts
            for a quarter less: it may be one stay shown twice, or the host closing both.
          </p>
        </Part>

        <Part n={5} title="How we know: guests leave reviews, hosts don't">
          <p>
            About a third of guests write a review, and a host closing the calendar leaves none. So the more often a kind of closing ends with
            one, the more of them were guests:
          </p>
          <Figure>
            <ReviewTest />
          </Figure>
          <p>
            Closings of up to a week are reviewed most, so we take them all to be guests. Those of 15 to 60 nights are reviewed half as
            often, so about half were guests. They really were long stays: of {LONG_STAY_LABELS.labelled} reviews that say how long the guest
            stayed, {LONG_STAY_LABELS.overAWeek} said over a week. And some nights still open the day before got a review, so someone booked at the last minute.
          </p>
          <Figure>
            <ChanceByLength />
          </Figure>
          <p>
            But the model reads reviews too, so they can't also be its test. Instead we hid half of them, estimated from the rest, and asked how likely each hidden one was.
          </p>
          <Figure>
            <HidingTest />
          </Figure>
          <p>Each idea we added made the hidden reviews easier to predict:</p>
          <Figure>
            <RuleTest />
          </Figure>
        </Part>

        <Part n={6} title="Filling in the days we didn't look">
          <p>
            Some days our look fails, and bookings made after the last look before a night are never seen, except when that guest writes
            a review.
          </p>
          <Figure>
            <BlindSpot />
          </Figure>
          <p>We hid days on purpose to see how much that matters:</p>
          <Figure>
            <HiddenTest />
          </Figure>
          <p>
            So a night still open when last seen counts as part of a booking: the share of such nights that usually get booked late,
            more for busy listings and none for those never booked. Reviews show that even nights we looked at the day before sometimes sold. This fixes totals. It can't say which listing got the guest, so
            one listing's month is less certain than the city's.
          </p>
        </Part>

        <Part n={7} title="From nights to occupancy and earnings">
          <Arithmetic />
          <p>
            The price is the middle one Airbnb asked for that month's stays, before cleaning fees and taxes. Prices asked just before
            a night was booked match it. Long stays cost less: Airbnb asks about {pct1(1 - LONG_STAY_PRICES[1].share)} less a night for
            10 nights than for 3, and {pct1(1 - LONG_STAY_PRICES[0].share)} less for 30, so we take that off.
          </p>
        </Part>

        <Part n={8} title="What 0% means">
          <p>
            Occupancy asks how well a listing sells the nights it offers. When it is zero, it can't say why. So each listing also has a
            status, from its last 90 nights:
          </p>
          <Figure>
            <Statuses />
          </Figure>
          <p>
            Few look abandoned: nearly all have nights open or booked ahead, and a listing that drops out of Airbnb's search is not
            counted. Many hosts who closed have bookings ahead, which looks like a season off. But an open calendar its host has
            forgotten looks the same as one nobody wants.
          </p>
          <p>
            Whether anyone sleeps there is a question about the <em>dwelling</em>, not the listing. So each dwelling has all of its
            nights split three ways, with its listings put together:
          </p>
          <Figure>
            <WhenSeen>
              <Dwellings />
            </WhenSeen>
          </Figure>
          <p>
            Unsold nights were probably empty. On closed nights it could be the owner, a long-term tenant or nobody, and Airbnb can't
            tell us which. The same split answers whether a dwelling is <em>mainly</em> a short-term rental (FREHM): guests on about a
            quarter of its nights, and guests or open on at least half.
          </p>
        </Part>

        <Part n={9} title="What could still be wrong">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <B>All of it may read a little high.</B> We take every ordinary closing of up to a week to be a guest, and the other chances are
              measured against those. If some were the host, everything is too high by the same share.
            </li>
            <li>
              <B>Long closings are the least certain.</B> If long-staying guests review less often than others, we count too few of them. And we
              have not tested the chances in summer.
            </li>
            <li>
              <B>A guest may come from another site.</B> A booking on Vrbo closes the Airbnb calendar too. Hotels sell most rooms elsewhere, and
              their closings get a third fewer reviews than we expect, so their Airbnb earnings read high.
            </li>
            <li>
              <B>Totals count some stays twice.</B> A home listed twice, or alone and as part of a larger listing, closes on both.
              Entire-home listings show about {pct1(DOUBLE_COUNTED)} more booked nights than the dwellings do. Dwelling figures don't have
              this problem.
            </li>
            <li>
              <B>Earnings leave out cleaning fees</B> and take off no costs.
            </li>
            <li>
              <B>No outside figure confirms the totals.</B> No one publishes each listing's bookings, and the Muni's room tax covers
              every platform, with fees, for a whole year.
            </li>
          </ul>
          <p>
            The low estimate counts only short bookings we watched happen, and stays a review shows. The high one counts every closing of up to 60 nights as a guest. The
            truth is most likely between them, nearer the middle.
          </p>
        </Part>

        <div className="mt-12 flex flex-wrap items-center gap-4 border-t pt-6 text-sm">
          <button type="button" onClick={() => explain()} className="bg-primary text-primary-foreground rounded-md px-3.5 py-2 font-medium">
            Change what we assume
          </button>
          <Link to="/explore/{-$type}" params={{ type: 'listings' }} className="underline">
            Explore the listings
          </Link>
          <a href={`${REPO_URL}/tree/main/docs/research/occupancy-backtest`} className="underline" target="_blank" rel="noreferrer">
            The full test, with code
          </a>
        </div>
        <p className="text-muted-foreground mt-4 text-xs">Tests in parts 5, 6 and 9 used our looks from {EVIDENCE_DATES}. Parts 2 and 8 show the latest data.</p>
      </article>
    </main>
  );
};

const Part: FC<{ n: number; title: string; children: ReactNode }> = ({ n, title, children }) => (
  <section className="mt-14">
    <h2 className="flex items-baseline gap-3 text-xl font-semibold tracking-tight">
      <span className="text-muted-foreground text-base font-normal tabular-nums">{n}</span>
      {title}
    </h2>
    <div className="text-muted-foreground mt-3 space-y-4 leading-relaxed">{children}</div>
  </section>
);
const Figure: FC<{ children: ReactNode }> = ({ children }) => <div className="text-foreground py-2">{children}</div>;
const B: FC<{ children: ReactNode }> = ({ children }) => <strong className="text-foreground font-medium">{children}</strong>;

type Kind = 'guest' | 'guest2' | 'open' | 'gap' | 'host';
const KINDS: Record<Kind, { color: string; label: string }> = {
  guest: { color: COLOR.booked, label: 'One guest' },
  guest2: { color: COLOR.bookedInferred, label: 'The next guest' },
  gap: { color: COLOR.unsold, label: 'A gap too short to book' },
  host: { color: COLOR.blocked, label: 'Closed by the host' },
  open: { color: COLOR.available, label: 'Open' },
};
/** Five made-up weeks of one calendar. */
const WEEKS = ([['open', 4], ['guest', 3], ['guest2', 5], ['guest', 4], ['gap', 1], ['guest2', 2], ['open', 5], ['host', 11]] as [Kind, number][]).flatMap(([kind, n]) => Array.from({ length: n }, () => kind));

/** A calendar as Airbnb shows it and as it was. */
const Reveal: FC = () => {
  const [view, setView] = useState<'shown' | 'true'>('shown');
  return (
    <>
      <Figure>
        <div className="mb-3 text-sm">
          <Segmented
            value={view}
            options={[
              { value: 'shown', label: 'What Airbnb shows' },
              { value: 'true', label: 'What happened' },
            ]}
            onChange={setView}
          />
        </div>
        <div className="grid max-w-md grid-cols-7 gap-1" role="img" aria-label="Five weeks of an example calendar">
          {WEEKS.map((kind, i) => {
            const closed = kind !== 'open';
            const color = view === 'true' ? KINDS[kind].color : closed ? 'hsl(215 16% 47%)' : COLOR.available;
            return (
              <span
                key={i}
                title={view === 'true' ? KINDS[kind].label : closed ? 'Closed' : 'Open'}
                className="flex h-9 items-center justify-center rounded text-xs tabular-nums transition-colors duration-300"
                style={{ background: closed ? color : 'transparent', color: closed ? 'white' : 'inherit', boxShadow: closed ? undefined : `inset 0 0 0 1.5px ${color}` }}
              >
                {i + 1}
              </span>
            );
          })}
        </div>
        <div className="text-muted-foreground mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {view === 'shown' ? (
            <>
              <Swatch color="hsl(215 16% 47%)" label="Closed" />
              <Swatch color={COLOR.available} label="Open" />
            </>
          ) : (
            (Object.keys(KINDS) as Kind[]).map((k) => <Swatch key={k} color={KINDS[k].color} label={KINDS[k].label} />)
          )}
          <span>A made-up example.</span>
        </div>
      </Figure>
      <p>
        Nights 5 to 19 look like one 15-night closure. They were four stays and a gap. Counting closed nights in a row would
        take them for one long closing.
      </p>
    </>
  );
};

/** Occupancy and earnings from nights the reader sets. */
const Arithmetic: FC = () => {
  const [booked, setBooked] = useState(9);
  const [closed, setClosed] = useState(6);
  const [price, setPrice] = useState(230);
  const guests = Math.min(booked, 30 - closed);
  const offered = 30 - closed;
  const parts = [
    { n: guests, color: COLOR.booked, label: 'Guests' },
    { n: offered - guests, color: COLOR.available, label: 'Offered, unsold' },
    { n: closed, color: COLOR.blocked, label: 'Closed by host' },
  ];
  return (
    <Figure>
      <div className="rounded-lg border p-4 sm:p-5">
        <div className="flex h-9 gap-0.5" aria-hidden>
          {parts.map((p) => p.n > 0 && <span key={p.label} className="rounded-sm transition-all duration-200" style={{ background: p.color, flexGrow: p.n, flexBasis: 0 }} />)}
        </div>
        <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {parts.map((p) => (
            <Swatch key={p.label} color={p.color} label={`${p.label}: ${p.n}`} />
          ))}
        </div>
        <div className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
          <Slider label="Booked nights" min={0} max={30} value={guests} onChange={(n) => { setBooked(n); if (n > 30 - closed) setClosed(30 - n); }} />
          <Slider label="Closed by host" min={0} max={30} value={closed} onChange={(n) => { setClosed(n); setBooked(Math.min(booked, 30 - n)); }} />
          <Slider label="Price a night, $" min={50} max={600} value={price} onChange={setPrice} />
        </div>
        <dl className="mt-4 grid gap-3 border-t pt-4 text-sm sm:grid-cols-2" aria-live="polite">
          <div>
            <dt className="text-muted-foreground">Occupancy</dt>
            <dd className="tabular-nums">
              {offered === 0 ? <b className="font-semibold">None: no nights offered</b> : <>{guests} ÷ {offered} offered = <b className="text-lg font-semibold">{pct1(guests / offered)}</b></>}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Earnings</dt>
            <dd className="tabular-nums">
              {guests} × {money(price)} = <b className="text-lg font-semibold">{money(guests * price)}</b>
            </dd>
          </div>
        </dl>
      </div>
    </Figure>
  );
};

/** One labeled bar of a share of a total. */
const ShareBar: FC<{ label: ReactNode; share: number; value: string; color: string; note?: string }> = ({ label, share, value, color, note }) => (
  <li>
    <div className="flex justify-between gap-3 text-sm">
      <span>{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
    <span className="bg-muted mt-1 block h-2.5 rounded-sm" aria-hidden>
      <span className="block h-full rounded-sm" style={{ width: `${100 * share}%`, background: color }} />
    </span>
    {note && <span className="text-muted-foreground mt-1 block text-xs">{note}</span>}
  </li>
);

const STATUS_COLOR: Record<string, string> = { 'Has guests': COLOR.booked, 'Open, no bookings': COLOR.available, 'Closed by host': COLOR.blocked };

const Statuses: FC = () => {
  const { previous, error } = useQuery(
    `SELECT u.status, count(*) AS n, avg((u.nights_booked_ahead > 0)::INT) AS ahead
     FROM est_listing_use u JOIN est_listings l USING (listing_id) WHERE l.is_active AND u.status <> ${sqlString(LISTING_STATUS[3])} GROUP BY 1`,
    'database',
  );
  if (error) return <p className="text-destructive text-sm">{error}</p>;
  const total = previous.reduce((sum, r) => sum + Number(r.n), 0);
  return (
    <ul className="min-h-40 space-y-4">
      {previous.length === 0 && <li className="text-muted-foreground text-sm">Counting…</li>}
      {LISTING_STATUS.slice(0, 3).map((status) => {
        const row = previous.find((r) => r.status === status);
        return row && <ShareBar key={status} label={status} share={Number(row.n) / total} value={`${int(Number(row.n))} listings`} color={STATUS_COLOR[status]!} note={`${pct1(Number(row.ahead))} have a booking ahead`} />;
      })}
    </ul>
  );
};

/** Mounts its children once the reader nears them: the tables they read take long to build. */
const WhenSeen: FC<{ children: ReactNode }> = ({ children }) => {
  const [seen, setSeen] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!place.current) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '300px' });
    observer.observe(place.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={place} className="min-h-40">
      {seen && children}
    </div>
  );
};

const Dwellings: FC = () => {
  const { previous, error } = useQuery(
    `SELECT count(*) AS n, avg(guest_share) / 100 AS guests, avg(unsold_share) / 100 AS unsold, avg(closed_share) / 100 AS closed, count(*) FILTER (WHERE dwelling_frehm = 'Yes') AS frehm
     FROM records_dwellings WHERE use_nights >= 28`,
  );
  if (error) return <p className="text-destructive text-sm">{error}</p>;
  const r = previous[0];
  if (!r) return <p className="text-muted-foreground min-h-40 text-sm">Putting each dwelling's listings together…</p>;
  const parts = [
    { share: Number(r.guests), color: COLOR.booked, label: 'Guests' },
    { share: Number(r.unsold), color: COLOR.available, label: 'Offered, unsold' },
    { share: Number(r.closed), color: COLOR.blocked, label: 'Closed by host' },
  ];
  return (
    <div className="min-h-40">
      <p className="text-muted-foreground mb-2 text-xs">All past nights on record, averaged over {int(Number(r.n))} dwellings listed whole</p>
      <div className="flex h-10 gap-0.5" aria-hidden>
        {parts.map((p) => (
          <span key={p.label} className="rounded-sm" style={{ background: p.color, flexGrow: p.share, flexBasis: 0 }} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {parts.map((p) => (
          <Swatch key={p.label} color={p.color} label={`${p.label} ${pct1(p.share)}`} />
        ))}
      </div>
      <p className="mt-3 text-sm">
        <b className="font-semibold tabular-nums">{int(Number(r.frehm))}</b> of them are mainly short-term rentals (FREHM).
      </p>
    </div>
  );
};
