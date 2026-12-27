import { useEffect, useState, type FC, type ReactNode } from 'react';

import { CASE_FIRST_LOOK, CASE_NIGHTS, CASES, lateChance, type Case, type Span, type Who } from '@anchorage-housing/booking-model/cases';
import { STAY_LENGTH_NIGHTS } from '@anchorage-housing/booking-model/nights';
import { COLOR, Swatch } from '../components/ui';

const NIGHTS = Array.from({ length: CASE_NIGHTS }, (_, i) => i + 1);
const LOOKS = Array.from({ length: CASE_NIGHTS - CASE_FIRST_LOOK }, (_, i) => CASE_FIRST_LOOK + i);
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const CLOSED = 'hsl(215 16% 47%)';
const LENGTH_LABEL = { 'one-night': 'One night', 'few-nights': 'A few nights', 'about-a-week': 'About a week', 'over-a-week': 'Over a week' } as const;
const WHO: Record<Who, { color: string; label: string }> = {
  guest: { color: COLOR.booked, label: 'Airbnb guest' },
  elsewhere: { color: COLOR.primary, label: 'Guest from another site' },
  host: { color: CLOSED, label: 'Host' },
  nobody: { color: COLOR.unsold, label: 'Nobody' },
};

const holds = (span: Span, night: number) => night >= span.from && night < span.from + span.nights;
const looked = (c: Case, day: number) => !(c.missed && holds(c.missed, day));
const closingOf = (c: Case, night: number) => c.closings.find((closing) => holds(closing, night));
const closedBy = (c: Case, night: number, day: number) => {
  const closing = closingOf(c, night);
  return closing !== undefined && (closing.seenOn ?? CASE_FIRST_LOOK) <= day;
};
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Made-up listings whose calendars are hard to read: what we saw, what may have happened, and what we count. */
export const Cases: FC = () => {
  const [at, setAt] = useState(0);
  const [day, setDay] = useState(CASES[0]!.look);
  const [playing, setPlaying] = useState(false);
  const c = CASES[at]!;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setDay((d) => Math.min(d + 1, CASE_NIGHTS - 1)), 160);
    return () => clearInterval(timer);
  }, [playing]);
  useEffect(() => {
    if (day === CASE_NIGHTS - 1) setPlaying(false);
  }, [day]);
  const show = (i: number) => {
    const next = (i + CASES.length) % CASES.length;
    setAt(next);
    setPlaying(false);
    setDay(CASES[next]!.look);
  };
  const late = lateChance(c) * NIGHTS.filter((night) => !c.counted.some((s) => holds(s, night))).length;
  const counted = c.counted.reduce((sum, s) => sum + s.nights * s.chance, late);

  return (
    <div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Choose a case">
        {CASES.map((other, i) => (
          <button
            key={other.id}
            type="button"
            aria-pressed={i === at}
            onClick={() => show(i)}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${i === at ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted'}`}
          >
            {other.title}
          </button>
        ))}
      </div>

      <div className="mt-4 rounded-lg border">
        <div className="grid gap-5 p-4 sm:grid-cols-[1fr_15rem] sm:p-5">
          <div>
            <h3 className="text-lg font-semibold">{c.title}</h3>
            <p className="text-muted-foreground mt-1 text-xs">
              Minimum stay: {plural(c.minNights, 'night')}. A made-up listing.
            </p>
            <h4 className="mt-3 text-sm font-medium">Why it's hard</h4>
            <p className="text-muted-foreground mt-0.5 text-sm">{c.hard}</p>
          </div>
          <Month c={c} day={day} />
        </div>

        <div className="border-t px-4 py-3 text-sm sm:px-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="hover:bg-muted w-16 shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium"
              onClick={() => {
                if (!playing && day === CASE_NIGHTS - 1) setDay(CASE_FIRST_LOOK);
                setPlaying(!playing);
              }}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <input
              type="range"
              aria-label="The day we look"
              min={CASE_FIRST_LOOK}
              max={CASE_NIGHTS - 1}
              value={day}
              onChange={(e) => {
                setPlaying(false);
                setDay(Number(e.target.value));
              }}
              className="accent-primary block w-full"
            />
            <span className="w-28 shrink-0 text-right text-xs tabular-nums">{dayLabel(day)}</span>
          </div>
        </div>

        <div className="overflow-x-auto px-4 pb-2 sm:px-5">
          <Timeline c={c} day={day} />
        </div>

        <div className="border-t p-4 sm:p-5">
          <h4 className="text-sm font-medium">What we make of it</h4>
          <p className="text-muted-foreground mt-0.5 text-sm">{c.verdict}</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            {c.stories.map((story, i) => {
              const real = story.spans.reduce((sum, s) => sum + (s.who === 'guest' ? s.nights : 0), 0);
              const off = Number((counted - real).toFixed(1));
              return (
                <li key={story.title} className="flex flex-wrap justify-between gap-x-4">
                  <span>
                    Story {LETTERS[i]}, {story.spans.some((s) => story.title.startsWith(`${s.name} `)) ? story.title : story.title.replace(/^[A-Z]/, (first) => first.toLowerCase())}: {plural(real, 'night')} booked
                  </span>
                  <span className="font-medium tabular-nums">
                    we count {Number(counted.toFixed(1))}
                    <span className="text-muted-foreground font-normal">{off === 0 ? ', right' : `, ${Math.abs(off)} too ${off > 0 ? 'many' : 'few'}`}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          {late >= 0.05 && <p className="text-muted-foreground mt-2 text-xs">{Number(late.toFixed(1))} of that is for guests who may have booked the open nights after our last look.</p>}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <Swatch color={COLOR.available} label="Open" />
          <Swatch color={CLOSED} label="Closed, or the host" />
          {(['guest', 'elsewhere', 'nobody'] as const).map((who) => (
            <Swatch key={who} color={WHO[who].color} label={WHO[who].label} />
          ))}
        </div>
        <span className="flex gap-2 text-xs font-medium">
          <button type="button" className="hover:bg-muted rounded-md border px-2.5 py-1" onClick={() => show(at - 1)}>
            Previous
          </button>
          <button type="button" className="hover:bg-muted rounded-md border px-2.5 py-1" onClick={() => show(at + 1)}>
            Next case
          </button>
        </span>
      </div>
    </div>
  );
};

const LETTERS = ['A', 'B', 'C'];
const dayLabel = (day: number) => (day < 1 ? `${plural(1 - day, 'day')} before` : `Morning of day ${day}`);

/** The month as Airbnb shows it on one day. */
const Month: FC<{ c: Case; day: number }> = ({ c, day }) => {
  // A day we did not look shows what the look before it did.
  const seen = looked(c, day) ? day : c.missed!.from - 1;
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium">
        What Airbnb shows{!looked(c, day) && <span className="text-muted-foreground font-normal"> (no look today)</span>}
      </p>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px]" role="img" aria-label={`The calendar on ${dayLabel(day).toLowerCase()}: ${NIGHTS.filter((n) => n > seen && closedBy(c, n, seen)).length} nights ahead closed`}>
        {WEEKDAYS.map((d, i) => (
          <span key={i} className="text-muted-foreground">
            {d}
          </span>
        ))}
        {NIGHTS.map((night) => {
          const past = night <= day;
          const closed = closedBy(c, night, seen);
          return (
            <span
              key={night}
              className="flex h-7 items-center justify-center rounded tabular-nums transition-colors duration-150"
              style={{
                background: past ? 'transparent' : closed ? CLOSED : 'transparent',
                color: !past && closed ? 'white' : undefined,
                opacity: past ? 0.35 : 1,
                textDecoration: !past && closed ? 'line-through' : undefined,
                boxShadow: past || closed ? undefined : `inset 0 0 0 1.5px ${COLOR.available}`,
              }}
            >
              {night}
            </span>
          );
        })}
      </div>
    </div>
  );
};

const LEFT = 116;
const CELL = 21;
const WIDTH = LEFT + CASE_NIGHTS * CELL + 4;
const ROW = 5;
const x = (night: number) => LEFT + (night - 1) * CELL;

/** Every layer of a case on one row of nights: our looks, the reviews, the count and the stories. */
const Timeline: FC<{ c: Case; day: number }> = ({ c, day }) => {
  const looksTop = 30;
  const looksBottom = looksTop + LOOKS.length * ROW;
  const reviewsTop = looksBottom + 10;
  const countTop = reviewsTop + (c.reviews.length > 0 ? 42 : 8);
  const storiesTop = countTop + 48;
  const height = storiesTop + c.stories.length * 27 + 4;
  const chance = (night: number) => c.counted.find((s) => holds(s, night))?.chance ?? lateChance(c);
  return (
    <svg viewBox={`0 0 ${WIDTH} ${height}`} className="block w-full min-w-[640px]" role="img" aria-label={`${c.title}: when each night closed, what we count, and ${plural(c.stories.length, 'story').replace('storys', 'stories')} that fit`}>
      {NIGHTS.map((night) => (
        <g key={night}>
          {night % 7 === 1 && <line x1={x(night) - 0.5} x2={x(night) - 0.5} y1={8} y2={height - 4} className="stroke-border" />}
          <text x={x(night) + CELL / 2} y={22} fontSize={9} textAnchor="middle" className="fill-muted-foreground">
            {night}
          </text>
        </g>
      ))}
      <Label y={22}>Night</Label>

      <Label y={looksTop + 12}>Our daily looks</Label>
      <Label y={looksTop + 24} light>
        a row each,
      </Label>
      <Label y={looksTop + 35} light>
        earliest on top
      </Label>
      {LOOKS.map((look) =>
        looked(c, look) ? (
          NIGHTS.filter((night) => night > look).map((night) => {
            const closed = closedBy(c, night, look);
            return <rect key={`${look}-${night}`} x={x(night)} y={looksTop + (look - CASE_FIRST_LOOK) * ROW} width={CELL - 1} height={ROW - 1} opacity={look <= day ? 1 : 0.25} fill={closed ? CLOSED : COLOR.available} fillOpacity={closed ? 1 : 0.25} />;
          })
        ) : null,
      )}
      <path d={`M${LEFT - 8} ${looksTop + (day - CASE_FIRST_LOOK) * ROW - 2} l6 4 l-6 4 z`} className="fill-foreground" />
      {c.missed && (
        <text x={x(20)} y={looksTop + (c.missed.from + c.missed.nights / 2 - CASE_FIRST_LOOK) * ROW + 3} fontSize={10} textAnchor="middle" className="fill-muted-foreground">
          No looks these days
        </text>
      )}
      {c.closings
        .filter((closing) => closing.seenOn !== null && closing.nights > 1)
        .map((closing) => {
          const y = looksTop + (closing.seenOn! - CASE_FIRST_LOOK) * ROW;
          return (
            <g key={closing.from}>
              <line x1={x(closing.from)} x2={x(closing.from + closing.nights) - 1} y1={y - 1.5} y2={y - 1.5} className="stroke-foreground" strokeWidth={1.5} />
              <text x={x(closing.from) + 2} y={y - 5} fontSize={9} className="fill-foreground">
                {closing.nights} close
              </text>
            </g>
          );
        })}

      {c.reviews.length > 0 && <Label y={reviewsTop + 14}>Reviews</Label>}
      {c.reviews.map(({ checkout, length }) => {
        const { min, max } = length ? STAY_LENGTH_NIGHTS[length] : { min: 1, max: 1 };
        const y = reviewsTop + 10;
        return (
          <g key={checkout}>
            {max !== null && max > min && <line x1={x(checkout - max)} x2={x(checkout - min)} y1={y} y2={y} stroke={COLOR.booked} strokeWidth={2} strokeDasharray="3 3" />}
            <line x1={x(checkout - min)} x2={x(checkout) - 1} y1={y} y2={y} stroke={COLOR.booked} strokeWidth={4} />
            <text x={x(checkout)} y={y + 4} fontSize={13} textAnchor="middle" className="fill-foreground">
              ★
            </text>
            <text x={x(checkout) - 6} y={y + 17} fontSize={10} textAnchor="end" className="fill-foreground">
              {length ? `“${LENGTH_LABEL[length]}”` : 'Reviewed'}
            </text>
          </g>
        );
      })}

      <Label y={countTop + 14}>What we count</Label>
      <Label y={countTop + 26} light>
        chance booked
      </Label>
      {NIGHTS.map((night) => {
        const p = chance(night);
        return (
          <g key={night}>
            <rect x={x(night)} y={countTop} width={CELL - 1} height={28} rx={2} className="fill-muted" />
            {p > 0 && <rect x={x(night)} y={countTop + 28 * (1 - p)} width={CELL - 1} height={28 * p} rx={2} fill={COLOR.booked} />}
          </g>
        );
      })}
      {c.counted.map((s) => (
        <text key={s.from} x={x(s.from) + (s.nights * CELL) / 2} y={countTop + 39} fontSize={9} textAnchor="middle" className="fill-muted-foreground">
          {Math.round(100 * s.chance)}%
        </text>
      ))}

      {c.stories.map((story, i) => {
        const y = storiesTop + i * 27;
        return (
          <g key={story.title}>
            <Label y={y + 9}>Story {LETTERS[i]}</Label>
            <Label y={y + 19} light>
              {story.title}
            </Label>
            <line x1={LEFT} x2={WIDTH - 4} y1={y + 11} y2={y + 11} className="stroke-border" />
            {story.spans.map((s) => (
              <g key={s.from}>
                <title>{`${story.title}: ${s.name}, ${plural(s.nights, 'night')}`}</title>
                <rect x={x(s.from) + 1} y={y} width={s.nights * CELL - 3} height={22} rx={4} fill={WHO[s.who].color} />
                <text x={x(s.from) + (s.nights * CELL) / 2} y={y + 15} fontSize={11} fontWeight={500} textAnchor="middle" fill="white">
                  {s.name.length * 6 < s.nights * CELL - 4 ? s.name : s.name.slice(0, 1)}
                </text>
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
};

const Label: FC<{ y: number; light?: boolean; children: ReactNode }> = ({ y, light, children }) => (
  <text x={0} y={y} fontSize={light ? 9 : 11} fontWeight={light ? 400 : 500} className={light ? 'fill-muted-foreground' : 'fill-foreground'}>
    {children}
  </text>
);
