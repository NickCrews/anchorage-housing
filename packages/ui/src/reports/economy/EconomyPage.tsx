import { Link } from '@tanstack/react-router';
import { useMemo, type FC, type ReactNode } from 'react';

import { ROOM_TAX_RATE } from '@anchorage-housing/booking-model/estimates';
import { Estimated, YourAssumptions } from '../../estimates/Estimated';
import { int, longDate, money, monthLabel, monthName, pct1 } from '../../format';
import { MethodLink } from '../../methods/MethodLink';
import { DwellingTip } from '../../owners/Tips';
import { guestNightsSql, type CouncilNight } from '../../queries/dwellings';
import { useQuery } from '../../records/sql';
import { useRoomStore } from '../../store';
import { AreaPicker, picksIn } from '../AreaPicker';
import { namesOf, searchOf, type Area, type Areas, type GroupsSearch } from '../areas';
import { beside, compared } from '../cells';
import { Bars, Columns, Split, type Bar } from '../charts';
import { BLUE, GREY, ORANGE, SERIES_COLORS } from '../colors';
import { inAreas, type Group } from '../compare';
import { EachArea } from '../EachArea';
import { Covered } from '../Covered';
import { monthsOf, total, type Listed, type Listings, type Month } from '../dwellings';
import { useCouncilMonths, useDwellings, useListedAreas } from '../useDwellings';
import { ECONOMY_REPORT_PAGE, EARNINGS_REPORT_PAGE, OWNERS_REPORT_PAGE, WHERE_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';

const SECTIONS = [
  { id: 'visitors', name: 'Visitors' },
  { id: 'money', name: 'Money' },
  { id: 'tax', name: 'Room tax' },
  { id: 'unknown', name: 'What we can’t say' },
];

/** The code that sets the Muni's tax on room rent. */
const ROOM_TAX_URL = 'https://ecode360.com/49358495';

/** How many visitors the listed dwellings house, where the money goes, and what room tax it brings. */
export const EconomyPage: FC<{ search: GroupsSearch }> = ({ search }) => {
  const { data, error } = useDwellings();
  const { areas, councils } = useListedAreas(search, data);
  return (
    <Report
      title="How do short-term rentals affect the economy?"
      intro={
        <>
          What we can measure of the part that <DwellingTip /> on Airbnb play in the economy of the Municipality of Anchorage: the visitors they house, what those visitors pay and to whom, and the room tax. Bookings are{' '}
          <MethodLink method="booking">estimates</MethodLink>.
        </>
      }
      sections={SECTIONS}
      controls={
        <AreaPicker page={ECONOMY_REPORT_PAGE} picks={picksIn(areas)} councils={councils}>
          <YourAssumptions />
        </AreaPicker>
      }
      error={error}
    >
      {data && <Figures data={data} areas={areas} />}
    </Report>
  );
};

type Night = Omit<CouncilNight, 'council'>;

/** What the dwellings of one area house and bring in. */
interface Economy {
  area: Area;
  nights: Night[];
  months: Month[];
  /** Dwellings with guests on an average night so far, and the people they have room for. */
  housed: number;
  room: number;
  /** What guests pay in an average finished month. */
  paid: number;
  low: number;
  high: number;
}

const nightsOf = (rows: CouncilNight[]): Night[] => {
  const nights = new Map<number, Night>();
  for (const { night, past, dwellings, capacity } of rows) {
    const sum = nights.get(night);
    nights.set(night, { night, past, dwellings: dwellings + (sum?.dwellings ?? 0), capacity: capacity + (sum?.capacity ?? 0) });
  }
  return [...nights.values()].sort((a, b) => a.night - b.night);
};

/** Null for an area with too little to show. */
function economyOf({ area, items }: Group<Listed>, allNights: CouncilNight[], allMonths: Parameters<typeof monthsOf>[0]): Economy | null {
  const within = <T extends { council: string | null }>(rows: T[]) => rows.filter((r) => area.has(r.council));
  const nights = nightsOf(within(allNights));
  const months = monthsOf(within(allMonths));
  const past = nights.filter((n) => n.past);
  const done = months.filter((m) => m.finished);
  if (items.length === 0 || past.length === 0 || done.length === 0) return null;
  const monthly = (of: (m: Month) => number) => total(done, of) / done.length;
  return {
    area,
    nights,
    months,
    housed: total(past, (n) => n.dwellings) / past.length,
    room: total(past, (n) => n.capacity) / past.length,
    paid: monthly((m) => m.revenue),
    low: monthly((m) => m.low),
    high: monthly((m) => m.high),
  };
}

const short = (n: number) => money(n, true);

const Figures: FC<{ data: Listings; areas: Areas }> = ({ data, areas }) => {
  const model = useRoomStore((s) => s.estimates.assumptions.model);
  const nights = useQuery(guestNightsSql(model)).previous as unknown as CouncilNight[];
  const months = useCouncilMonths();
  const groups = useMemo(() => inAreas(data.dwellings, (d) => d.council, areas), [data, areas]);
  const economies = useMemo(() => groups.map((g) => economyOf(g, nights, months)), [groups, nights, months]);
  if (!nights.length || !months.length) return null;
  const [mine, ...theirs] = economies;
  const { here, others } = areas;
  if (!mine) return <p className="mt-8">Too few dwellings have been listed in {here.name} to say.</p>;
  /** The range of an amount, or the amount in the areas compared. */
  const note = (own: string, of: (e: Economy) => string) => beside(others, theirs.map((e) => e && of(e))) ?? own;
  const taxed = (n: number) => short(n * ROOM_TAX_RATE);
  const past = mine.nights.filter((n) => n.past);
  const busiest = past.reduce((a, b) => (b.dwellings > a.dwellings ? b : a));
  return (
    <>
      <Stats>
        <Stat value={int(mine.housed)} label={<>dwellings with <Estimated>guests</Estimated> on an average night</>} note={note(`With room for up to ${int(mine.room)} people`, (e) => int(e.housed))} />
        <Stat value={short(mine.paid)} label="paid by guests in an average month" note={note(`Between ${short(mine.low)} and ${short(mine.high)}`, (e) => short(e.paid))} />
        <Stat value={taxed(mine.paid)} label="room tax on that" note={note(`Between ${taxed(mine.low)} and ${taxed(mine.high)}`, (e) => taxed(e.paid))} />
      </Stats>
      <p className="text-muted-foreground mt-6 max-w-3xl text-sm leading-relaxed">
        <Covered /> They count Airbnb alone, so the totals for all short-term rentals are higher: see <MethodLink method="coverage">what we miss</MethodLink>.
      </p>

      <Part
        id="visitors"
        title="How many visitors do they house?"
        info={
          <>
            <p>We estimate which nights each dwelling has guests, and count each dwelling once a night, however many listings it has.</p>
            <p>
              Airbnb shows how many guests a listing takes, not how many came. A place for six is often booked by two, so the number of people is a ceiling. Some guests are also not visitors: they may be residents between homes, or people here for work or medical care.
            </p>
          </>
        }
        answer={
          <p>
            On an average night about {int(mine.housed)} dwellings in {here.name} have guests.{compared(others, theirs.map((e) => e && `about ${int(e.housed)}`), '')} The busiest night in {here.name} since the start of {monthName(past[0]!.night)} was {longDate(busiest.night)}, with about {int(busiest.dwellings)}. If every one had been full, that would be {int(busiest.capacity)} people. The real number is lower.
          </p>
        }
      >
        <Chart title="Dwellings with guests, each night" note={<>Pale nights are still to come, and hold only the bookings made so far.{others.length > 0 && OWN_SCALE}</>}>
          <EachArea areas={[here, ...others]}>
            {(area, i) =>
              economies[i] && (
                <Columns
                  name={`Dwellings with guests, each night, in ${area.name}`}
                  format={int}
                  height={others.length > 0 ? 120 : undefined}
                  columns={economies[i].nights.map((n) => ({
                    key: n.night,
                    value: n.dwellings,
                    label: new Date(n.night).getUTCDate() === 1 ? monthName(n.night).slice(0, 3) : undefined,
                    title: longDate(n.night),
                    lines: `About ${int(n.dwellings)} dwellings ${n.past ? 'had guests' : 'are booked so far'}, with room for ${int(n.capacity)} people.`,
                    faint: !n.past,
                    color: SERIES_COLORS[i],
                  }))}
                />
              )
            }
          </EachArea>
        </Chart>
      </Part>

      <Money groups={groups} economies={economies} areas={areas} />

      <Part
        id="tax"
        title="How much room tax do they bring in?"
        info={
          <>
            <p>
              We take {pct1(ROOM_TAX_RATE)} of what we estimate guests pay for their nights. The tax also applies to charges we don't see, such as cleaning fees, so the real amount is probably higher. Stays of 30 nights or more in a row are exempt, and we count those too, which works the other way.
            </p>
            <p>The Muni does not publish how much of its room tax comes from short-term rentals, so we can't check this against what was collected.</p>
          </>
        }
        answer={
          <p>
            Dwellings in {here.name} bring in about {taxed(mine.paid)} in an average month.{compared(others, theirs.map((e) => e && `about ${taxed(e.paid)}`), '')} Guests pay the Muni's{' '}
            <a className="text-foreground underline" href={ROOM_TAX_URL} target="_blank" rel="noreferrer">
              {pct1(ROOM_TAX_RATE)} room tax
            </a>{' '}
            on top of the price, the same as in a hotel. Airbnb must collect it and pass it on.
          </p>
        }
      >
        <Chart title="Where the code sends each dollar of room tax, wherever in the Muni it is paid">
          <Split
            parts={[
              { name: 'Promoting tourism', share: 1 / 3, color: BLUE },
              { name: 'The convention centers', share: 1 / 3, color: ORANGE },
              { name: 'The Muni’s general funds', share: 1 / 3, color: GREY, note: 'Not set aside for anything' },
            ]}
          />
        </Chart>
      </Part>

      <Unknown />
    </>
  );
};

const OWN_SCALE = ' Each area has its own scale, so compare when they rise and fall, and not how high they are.';

const Money: FC<{ groups: Group<Listed>[]; economies: (Economy | null)[]; areas: Areas }> = ({ groups, economies, areas }) => {
  const { here, others } = areas;
  /** The part of the money that dwellings with an owner in the Muni bring in. */
  const local = groups.map(({ items }) => {
    const all = total(items, (d) => d.revenue);
    return all > 0 ? total(items.filter((d) => d.place === 'property' || d.place === 'muni'), (d) => d.revenue) / all : null;
  });
  const localText = (i: number) => (local[i] === null || local[i] === undefined ? null : pct1(local[i]));
  /** What the average listed dwelling brings in, which an area's size does not change. */
  const each = economies.map((e, i): Bar | null => {
    if (!e) return null;
    const dwellings = groups[i]!.items.length;
    return { value: e.paid / dwellings, text: money(e.paid / dwellings), tip: `Guests pay ${short(e.paid)} in an average month for the ${int(dwellings)} dwellings listed in ${e.area.name}, or ${money(e.paid / dwellings)} each.` };
  });
  return (
    <Part
      id="money"
      title="What do guests pay, and who gets it?"
      info={
        <>
          <p>This is what guests pay for the nights themselves. It leaves out cleaning fees, Airbnb's fees and room tax, and whatever they spend elsewhere while they are here.</p>
          <p>
            The owner does not keep it all. Airbnb, cleaners and managers take a part, and we don't know how much, or where they are.
          </p>
        </>
      }
      answer={
        <p>
          By our best estimate, owners who live or are based in the Muni own the dwellings that bring in {localText(0) ?? 'an unknown part'} of the money in {here.name}.{compared(others, others.map((_, i) => localText(i + 1)))} See <Link className="text-foreground underline" to={OWNERS_REPORT_PAGE} search={searchOf(picksIn(areas))}>who owns short-term rentals</Link>, and <Link className="text-foreground underline" to={EARNINGS_REPORT_PAGE} search={searchOf(picksIn(areas))}>how much they earn</Link>.
        </p>
      }
    >
      <Chart title="What guests on Airbnb pay for their nights, by month" note={<>The thin lines span the low and high estimates. Pale months are not over, and hold only the bookings made so far.{others.length > 0 && OWN_SCALE}</>}>
        <EachArea areas={[here, ...others]}>
          {(area, i) =>
            economies[i] && (
              <Columns
                name={`What guests pay, by month, in ${area.name}`}
                format={short}
                height={others.length > 0 ? 120 : undefined}
                columns={economies[i].months.map((m) => ({
                  key: m.month,
                  value: m.revenue,
                  low: m.finished ? m.low : undefined,
                  high: m.finished ? m.high : undefined,
                  label: monthLabel(m.month),
                  title: monthName(m.month),
                  lines: m.finished ? `About ${short(m.revenue)}, and between ${short(m.low)} and ${short(m.high)}.` : `${short(m.revenue)} from the bookings made so far.`,
                  faint: !m.finished,
                  color: SERIES_COLORS[i],
                }))}
              />
            )
          }
        </EachArea>
      </Chart>
      {others.length > 0 && (
        <Chart title="What guests pay in an average month, for each listed dwelling">
          <Bars series={namesOf(areas)} rows={[{ key: 'each', name: 'Average dwelling', marks: each }]} />
        </Chart>
      )}
      {others.length > 0 && (
        <Chart title="Share of the money that goes to dwellings with an owner in the Muni">
          <Bars max={1} series={namesOf(areas)} rows={[{ key: 'local', name: 'Owner in the Muni', marks: local.map((n, i) => (n === null ? null : { value: n, text: pct1(n), tip: `Dwellings in ${[here, ...others][i]!.name} whose owner lives or is based in the Muni bring in ${pct1(n)} of the money there.` })) }]} />
        </Chart>
      )}
    </Part>
  );
};

const Item: FC<{ name: string; children: ReactNode }> = ({ name, children }) => (
  <li>
    <b className="text-foreground font-medium">{name}.</b> {children}
  </li>
);

const Unknown: FC = () => (
  <Part id="unknown" title="What can’t we say?" answer={<p>These figures describe one part of the picture. To say what short-term rentals add or cost overall, we would also need the following.</p>}>
    <ul className="text-muted-foreground max-w-3xl list-disc space-y-2 pl-5 leading-relaxed">
      <Item name="Hotels">How many rooms they have and how full they are, to tell whether guests would have stayed there instead, or not come.</Item>
      <Item name="Other spending">What guests spend on food, tours, shops and transport.</Item>
      <Item name="Jobs">How many people clean, repair and manage these dwellings, and what they are paid.</Item>
      <Item name="Tax collected">The room tax that Airbnb pays the Muni, and property tax on what the dwellings would be worth otherwise.</Item>
      <Item name="Homes">How many would otherwise house residents. Some would be let to a tenant or sold, and others kept for the owner's own use or left empty. <Link className="text-foreground underline" to={WHERE_REPORT_PAGE}>Where are short-term rentals?</Link> counts those used mainly for visitors.</Item>
      <Item name="Rents and prices">What happens to them where short-term rentals open or close.</Item>
    </ul>
  </Part>
);
