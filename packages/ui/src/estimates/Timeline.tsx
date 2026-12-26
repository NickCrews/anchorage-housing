import { useState, type FC } from 'react';

import { Loading } from '../components/Loading';
import { mediumDate, shortDate } from '../format';
import type { NightState } from '@anchorage-housing/booking-model/nights';
import { sqlString, useQuery } from '../records/sql';
import { COLOR, Swatch } from '../story/ui';

const DAY = 86_400_000;
/** Nights each side of the latest run. */
export const BEFORE = 45;
export const AFTER = 15;

export const STATE_LOOK: Record<NightState, { color: string; label: string }> = {
  booked_observed: { color: COLOR.booked, label: 'Likely booked' },
  booked_inferred: { color: COLOR.bookedInferred, label: 'Likely booked, though we did not see it close' },
  unsold: { color: COLOR.unsold, label: "Too short to book, or at the host's cutoff" },
  long_closing: { color: COLOR.accent, label: 'Over a week: a long stay, or the host' },
  blocked: { color: COLOR.blocked, label: 'Over 60 nights: the host' },
  available: { color: COLOR.available, label: 'Open' },
};
/** A night that was closed when we looked but opened again, so it was a cancellation or the host changing plans. */
const REOPENED = 'hsl(215 12% 80%)';
const LEGEND: NightState[] = ['booked_observed', 'booked_inferred', 'long_closing', 'blocked', 'unsold', 'available'];

/** A reviewed stay: the day its guest left, and the fewest and most nights the review allows. */
type Stay = { checkout: number; least: number; most: number | null };

/** Whether the review said how long the guest stayed. Without it, all we know is that they had one night. */
const hasLength = ({ least, most }: Stay) => least > 1 || most !== null;

const stayed = (stay: Stay) => {
  const { least, most } = stay;
  if (!hasLength(stay)) return 'did not say how long they stayed';
  if (most === null) return `stayed ${least} nights or more`;
  return least === most ? `stayed ${least} night${least === 1 ? '' : 's'}` : `stayed ${least} to ${most} nights`;
};

/** One listing's calendar as we saw it: a column for each night, a row for each day we looked, and what the model makes of them. */
export const Timeline: FC<{ id: string }> = ({ id }) => {
  const [over, setOver] = useState<{ night: number; run: number } | null>(null);
  const between = `BETWEEN (SELECT latest_run_date - ${BEFORE} FROM est_run_dates) AND (SELECT latest_run_date + ${AFTER} FROM est_run_dates)`;
  const { previous: nights, loading, error } = useQuery(
    `SELECT night_date AS night, s.state, s.closed_on AS closed, s.closing_checkout AS ends, s.reviewed, s.shared, n.booked, c.checkout IS NOT NULL AS checkout, c.min_nights AS least, c.max_nights AS most, f.first_read
      FROM est_night_states s JOIN est_nights n USING (listing_id, night_date) LEFT JOIN est_reviewed_stays c ON c.listing_id = s.listing_id AND c.checkout = s.night_date
      LEFT JOIN (SELECT listing_id, night_date, min(valid_from) AS first_read FROM airbnb_calendar_status WHERE listing_id = TRY_CAST(${sqlString(id)} AS BIGINT) GROUP BY ALL) f ON f.listing_id = s.listing_id AND f.night_date = s.night_date
      WHERE s.listing_id = TRY_CAST(${sqlString(id)} AS BIGINT) AND s.night_date ${between} ORDER BY s.night_date`,
    'database',
  );
  const { previous: open } = useQuery(
    `SELECT night_date AS night, valid_from AS "from", valid_to AS until FROM airbnb_calendar_status
      WHERE listing_id = TRY_CAST(${sqlString(id)} AS BIGINT) AND available AND night_date ${between}`,
    'database',
  );
  const { rows: runRows } = useQuery(`SELECT DISTINCT scrape_date AS run FROM airbnb_scrape_runs WHERE scrape_date >= (SELECT latest_run_date - ${BEFORE + 10} FROM est_run_dates) ORDER BY run`, 'database');

  if (error) return <p className="text-destructive text-sm">{error}</p>;
  if (!loading && nights.length === 0) return <p className="text-muted-foreground text-sm">No calendar was recorded for these weeks.</p>;
  if (nights.length === 0 || runRows.length === 0) return <div className="relative h-80"><Loading /></div>;

  // Days before the listing was first read say nothing about it.
  const known = Math.min(...nights.map((n) => Number(n.first_read)));
  const runs = runRows.map((r) => Number(r.run)).filter((run) => run >= known);
  if (runs.length === 0) return <p className="text-muted-foreground text-sm">No calendar was recorded for these weeks.</p>;
  const first = Number(nights[0]!.night);
  const start = Math.min(runs[0]!, first);
  const cell = 11;
  const [left, top] = [46, 22];
  const x = (night: number) => left + ((night - first) / DAY) * cell;
  // Rows are spaced by date, so days without a look show as gaps.
  const y = (run: number) => top + ((run - start) / DAY) * 7;
  const last = Number(nights.at(-1)!.night);
  const bottom = y(runs.at(-1)!) + 8;
  const width = Math.max(x(last) + cell + 4, 200);
  /** Moves to the night before or after, for readers with no pointer. */
  const step = (by: number) => {
    const at = over ? nights.findIndex((n) => Number(n.night) === over.night) + by : by > 0 ? 0 : nights.length - 1;
    const next = nights[at];
    if (next) setOver({ night: Number(next.night), run: runs.at(-1)! });
  };
  const seenOpen = (night: number, run: number) => open.some((o) => Number(o.night) === night && Number(o.from) <= run && (o.until == null || Number(o.until) > run));
  const hovered = over && nights.find((n) => Number(n.night) === over.night);
  const pointed = hovered ? (hovered.state as NightState) : null;
  const stays = nights.filter((n) => n.checkout).map((n): Stay => ({ checkout: Number(n.night), least: Number(n.least), most: n.most == null ? null : Number(n.most) }));
  // The next checkout after a reviewed night is its guest's.
  const guest = hovered && Boolean(hovered.reviewed) ? stays.find((s) => s.checkout > over!.night) : undefined;

  return (
    <div>
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${bottom + 56}`}
          className="focus-visible:outline-ring block w-full rounded outline-none focus-visible:outline-2"
          style={{ minWidth: Math.min(width, 640), maxWidth: width * 1.4 }}
          role="group"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            step(e.key === 'ArrowRight' ? 1 : -1);
          }}
          aria-label="A listing's calendar: nights across, the days we looked down, colored by whether each night was open or how it closed. Left and right arrows move between nights."
          onPointerLeave={(e) => e.pointerType === 'mouse' && setOver(null)}
        >
          <text x={left} y={10} fontSize={10} className="fill-muted-foreground">
            Nights →
          </text>
          {nights.map((n, i) => (i % 7 === 0 ? <text key={String(n.night)} x={x(Number(n.night))} y={bottom + 52} fontSize={9} className="fill-muted-foreground">{shortDate(Number(n.night))}</text> : null))}
          {runs.map((run, i) => (i % 5 === 0 ? <text key={run} x={0} y={y(run) + 6} fontSize={9} className="fill-muted-foreground">{shortDate(run)}</text> : null))}
          {runs.map((run) =>
            nights.map((n) => {
              const night = Number(n.night);
              // Before the first reading we do not know what it was.
              if (night <= run || run < Number(n.first_read)) return null;
              const isOpen = seenOpen(night, run);
              const same = pointed && pointed !== 'available' && n.closed === hovered!.closed && n.ends === hovered!.ends && n.state === hovered!.state;
              return (
                <rect
                  key={`${run}-${night}`}
                  x={x(night)}
                  y={y(run)}
                  width={cell - 1}
                  height={6}
                  fill={isOpen ? COLOR.available : n.state === 'available' ? REOPENED : STATE_LOOK[n.state as NightState].color}
                  fillOpacity={isOpen ? 0.22 : pointed && !same ? 0.45 : 1}
                  onPointerEnter={() => setOver({ night, run })}
                />
              );
            }),
          )}
          <text x={left} y={bottom + 12} fontSize={10} className="fill-muted-foreground">
            What we make of each night
          </text>
          {nights.map((n) => (
            <rect
              key={String(n.night)}
              x={x(Number(n.night))}
              y={bottom + 16}
              width={cell - 1}
              height={14}
              rx={2}
              fill={STATE_LOOK[n.state as NightState].color}
              fillOpacity={n.state === 'available' ? 0.35 : 1}
              onPointerEnter={() => setOver({ night: Number(n.night), run: runs.at(-1)! })}
            />
          ))}
          {stays.map((stay, i) => {
            const { checkout, least, most } = stay;
            const back = (count: number) => Math.max(x(checkout - count * DAY), left);
            const at = bottom + 38;
            // With no longest stay, the dashes run on a little to say it may have been longer. None began before the guest before left.
            const since = i > 0 ? (checkout - stays[i - 1]!.checkout) / DAY : Infinity;
            const furthest = Math.min(most ?? least + 3, since);
            return (
              <g key={checkout}>
                <title>{`${shortDate(checkout)}: ${stayed(stay)}`}</title>
                {hasLength(stay) && (
                  <>
                    {furthest > least && <line x1={back(furthest)} x2={back(least)} y1={at} y2={at} stroke={COLOR.booked} strokeWidth={1.5} strokeDasharray="2 2" />}
                    <line x1={back(Math.min(least, since))} x2={x(checkout) - 4} y1={at} y2={at} stroke={COLOR.booked} strokeWidth={3.5} />
                  </>
                )}
                <text x={x(checkout) - 0.5} y={at + 3} fontSize={9} textAnchor="middle" className="fill-foreground">
                  ★
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="mt-2 min-h-10 text-sm" aria-live="polite">
        {hovered && pointed ? (
          <>
            <b className="font-medium">The night of {mediumDate(over!.night)}: {STATE_LOOK[pointed].label.toLowerCase()}.</b>{' '}
            {hovered.closed == null ? 'It was still open the last time we looked.' : `First seen closed on ${shortDate(Number(hovered.closed))}.`}{' '}
            {hovered.reviewed ? (guest ? `A review shows a guest stayed: they left ${shortDate(guest.checkout)} and ${stayed(guest)}.` : 'A review shows a guest stayed.') : hovered.closed != null && `Chance of a guest: ${Math.round(100 * Number(hovered.booked))}%.`}
            {Boolean(hovered.shared) && !hovered.reviewed && " Another of the host's listings closed for the same nights."}
          </>
        ) : (
          <span className="text-muted-foreground">Point at a night, or tap it. Read down a column to follow one night as it got closer.</span>
        )}
      </p>
      <div className="text-muted-foreground mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {LEGEND.map((s) => (
          <Swatch key={s} color={STATE_LOOK[s].color} label={STATE_LOOK[s].label} />
        ))}
        <Swatch color={REOPENED} label="Closed, then opened again" />
        <span>★ A guest who wrote a review checked out</span>
        <span className="inline-flex items-center gap-1.5">
          <svg width={34} height={8} aria-hidden>
            <line x1={0} x2={18} y1={4} y2={4} stroke={COLOR.booked} strokeWidth={1.5} strokeDasharray="2 2" />
            <line x1={18} x2={34} y1={4} y2={4} stroke={COLOR.booked} strokeWidth={3.5} />
          </svg>
          How long they stayed: at least, and at most
        </span>
      </div>
    </div>
  );
};
