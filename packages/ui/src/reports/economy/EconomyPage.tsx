import { Link } from '@tanstack/react-router';
import type { FC, ReactNode } from 'react';

import { ROOM_TAX_RATE } from '@anchorage-housing/booking-model/estimates';
import { Estimated, YourAssumptions } from '../../estimates/Estimated';
import { int, longDate, money, monthLabel, monthName, pct1 } from '../../format';
import { MethodLink } from '../../methods/MethodLink';
import { DwellingTip } from '../../owners/Tips';
import { guestNightsSql } from '../../queries/dwellings';
import { useQuery } from '../../records/sql';
import { useRoomStore } from '../../store';
import { Columns, Split } from '../charts';
import { BLUE, GREY, ORANGE } from '../colors';
import { Covered } from '../Covered';
import { total, type Listed, type Listings, type Month } from '../dwellings';
import { useDwellings, useMonths } from '../useDwellings';
import { EARNINGS_REPORT_PAGE, OWNERS_REPORT_PAGE, WHERE_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';

const SECTIONS = [
  { id: 'visitors', name: 'Visitors' },
  { id: 'money', name: 'Money' },
  { id: 'tax', name: 'Room tax' },
  { id: 'unknown', name: 'What we can’t say' },
];

/** The code that sets the Muni's tax on room rent. */
const ROOM_TAX_URL = 'https://ecode360.com/49358495';

const everywhere = () => true;

/** How many visitors the listed dwellings house, where the money goes, and what room tax it brings. */
export const EconomyPage: FC = () => {
  const { data, error } = useDwellings();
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
        <div className="py-1">
          <YourAssumptions />
        </div>
      }
      error={error}
    >
      {data && <Figures data={data} />}
    </Report>
  );
};

const Figures: FC<{ data: Listings }> = ({ data }) => {
  const model = useRoomStore((s) => s.estimates.assumptions.model);
  const nights = useQuery(guestNightsSql(model)).previous.map((r) => ({ night: Number(r.night), past: r.past === true, dwellings: Number(r.dwellings), capacity: Number(r.capacity) }));
  const months = useMonths(everywhere);
  const done = months.filter((m) => m.finished);
  const past = nights.filter((n) => n.past);
  if (!done.length || !past.length) return null;
  const monthly = (of: (m: (typeof done)[number]) => number) => total(done, of) / done.length;
  const busiest = past.reduce((a, b) => (b.dwellings > a.dwellings ? b : a));
  const housed = total(past, (n) => n.dwellings) / past.length;
  const room = total(past, (n) => n.capacity) / past.length;
  return (
    <>
      <Stats>
        <Stat value={int(housed)} label={<>dwellings with <Estimated>guests</Estimated> on an average night</>} note={`With room for up to ${int(room)} people`} />
        <Stat value={money(monthly((m) => m.revenue), true)} label="paid by guests in an average month" note={`Between ${money(monthly((m) => m.low), true)} and ${money(monthly((m) => m.high), true)}`} />
        <Stat value={money(monthly((m) => m.revenue) * ROOM_TAX_RATE, true)} label="room tax on that" note={`Between ${money(monthly((m) => m.low) * ROOM_TAX_RATE, true)} and ${money(monthly((m) => m.high) * ROOM_TAX_RATE, true)}`} />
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
            On an average night about {int(housed)} dwellings have guests. The busiest since the start of {monthName(past[0]!.night)} was {longDate(busiest.night)}, with about {int(busiest.dwellings)}. If every one had been full, that would be {int(busiest.capacity)} people. The real number is lower.
          </p>
        }
      >
        <Chart title="Dwellings with guests, each night" note="Pale nights are still to come, and hold only the bookings made so far.">
          <Columns
            name="Dwellings with guests, each night"
            format={int}
            columns={nights.map((n) => ({
              key: n.night,
              value: n.dwellings,
              label: new Date(n.night).getUTCDate() === 1 ? monthName(n.night).slice(0, 3) : undefined,
              title: longDate(n.night),
              lines: `About ${int(n.dwellings)} dwellings ${n.past ? 'had guests' : 'are booked so far'}, with room for ${int(n.capacity)} people.`,
              faint: !n.past,
            }))}
          />
        </Chart>
      </Part>

      <Money dwellings={data.dwellings} months={months} />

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
            About {money(monthly((m) => m.revenue) * ROOM_TAX_RATE, true)} in an average month. Guests pay the Muni's{' '}
            <a className="text-foreground underline" href={ROOM_TAX_URL} target="_blank" rel="noreferrer">
              {pct1(ROOM_TAX_RATE)} room tax
            </a>{' '}
            on top of the price, the same as in a hotel. Airbnb must collect it and pass it on.
          </p>
        }
      >
        <Chart title="Where the code sends each dollar of room tax">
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

const Money: FC<{ dwellings: Listed[]; months: Month[] }> = ({ dwellings, months }) => {
  const local = total(dwellings.filter((d) => d.place === 'property' || d.place === 'muni'), (d) => d.revenue) / total(dwellings, (d) => d.revenue);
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
          By our best estimate, owners who live or are based in the Muni own the dwellings that bring in {pct1(local)} of the money. See <Link className="text-foreground underline" to={OWNERS_REPORT_PAGE}>who owns short-term rentals</Link>, and <Link className="text-foreground underline" to={EARNINGS_REPORT_PAGE}>how much they earn</Link>.
        </p>
      }
    >
      <Chart title="What guests on Airbnb pay for their nights, by month" note="The thin lines span the low and high estimates. Pale months are not over, and hold only the bookings made so far.">
        <Columns
          name="What guests pay, by month"
          format={(n) => money(n, true)}
          columns={months.map((m) => ({
            key: m.month,
            value: m.revenue,
            low: m.finished ? m.low : undefined,
            high: m.finished ? m.high : undefined,
            label: monthLabel(m.month),
            title: monthName(m.month),
            lines: m.finished ? `About ${money(m.revenue, true)}, and between ${money(m.low, true)} and ${money(m.high, true)}.` : `${money(m.revenue, true)} from the bookings made so far.`,
            faint: !m.finished,
          }))}
        />
      </Chart>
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
      <Item name="Housing">How many dwellings would otherwise house residents. Some would be let to a tenant or sold, and others kept for the owner's own use or left empty. <Link className="text-foreground underline" to={WHERE_REPORT_PAGE}>Where are short-term rentals?</Link> counts those used mainly for visitors.</Item>
      <Item name="Rents and prices">What happens to them where short-term rentals open or close.</Item>
    </ul>
  </Part>
);
