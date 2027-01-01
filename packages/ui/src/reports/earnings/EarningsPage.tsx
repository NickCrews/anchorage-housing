import { useMemo, useState, type FC } from 'react';

import { Select } from '../../components/ui';
import { Slider } from '../../components/Slider';
import { Estimated, YourAssumptions } from '../../estimates/Estimated';
import { int, money, monthLabel, monthName, pct1 } from '../../format';
import { MethodLink } from '../../methods/MethodLink';
import { ALL, FEWEST, inArea, LARGE_AREAS, neighborhoods, type OperatedBy, type Place, type Sort } from '../../owners/figures';
import { DwellingTip } from '../../owners/Tips';
import { Bars, BLUE, Columns, GREY, Key, ORANGE, Split, Spreads, type SpreadRow } from '../charts';
import { Covered } from '../Covered';
import { binned, kindsOf, quantile, sizeOf, SIZES, spread, topShare, total, type Listed, type Listings } from '../dwellings';
import { useDwellings, useMonths, useRents } from '../useDwellings';
import { dwellingCount } from '../lists';
import { MoneyMonths } from '../Months';
import { Chart, Part, Report, Stat, Stats } from '../Report';

const SECTIONS = [
  { id: 'prices', name: 'Prices' },
  { id: 'occupancy', name: 'Occupancy' },
  { id: 'spread', name: 'High and low' },
  { id: 'rent', name: 'Against rent' },
  { id: 'who', name: 'How earnings vary' },
];

/** What the listed dwellings charge, how often they are booked, and what they earn. */
export const EarningsPage: FC = () => {
  const { data, error } = useDwellings();
  const [area, setArea] = useState(ALL);
  const places = useMemo(() => (data ? neighborhoods(data.owners) : []), [data]);
  return (
    <Report
      title="How much do short-term rentals earn?"
      intro={
        <>
          What hosts ask for the <DwellingTip /> they list on Airbnb in the Municipality of Anchorage, how often guests book them, and what that comes to, next to what a long-term tenant would pay. Airbnb does not publish bookings, so we{' '}
          <MethodLink method="booking">estimate them</MethodLink> from each listing's calendar.
        </>
      }
      sections={SECTIONS}
      controls={
        data && (
          <div className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <Select
              label="Area"
              value={area}
              options={[...LARGE_AREAS.map((a) => ({ value: a.id, label: a.label })), ...places.map((p) => ({ value: p, label: p }))]}
              onChange={setArea}
            />
            <YourAssumptions />
          </div>
        )
      }
      error={error}
    >
      {data && <Figures data={data} area={area} />}
    </Report>
  );
};

const Figures: FC<{ data: Listings; area: string }> = ({ data, area }) => {
  const has = useMemo(() => (area === ALL ? () => true : inArea(area)), [area]);
  const all = useMemo(() => data.dwellings.filter((d) => has(d.council)), [data, has]);
  const earners = useMemo(() => all.filter((d) => d.monthly !== null), [all]);
  const months = useMonths(has);
  if (earners.length < FEWEST) return <p className="mt-8">Too few dwellings have been listed there for long enough to say.</p>;
  const middle = spread(monthlyOf(earners));
  const inRange = (key: 'revenueLow' | 'revenueHigh') => quantile(earners.map((d) => (30 * d[key]) / d.nights), 0.5);
  const prices = all.flatMap((d) => d.price ?? []);
  return (
    <>
      <Stats>
        <Stat value={money(middle.middle)} label={<><Estimated>estimated earnings</Estimated> in a month, for the middle dwelling</>} note={`Between ${money(inRange('revenueLow'))} and ${money(inRange('revenueHigh'))}`} />
        <Stat value={`${money(middle.low)}–${money(middle.high)}`} label="a month for the middle half of dwellings" />
        <Stat value={money(quantile(prices, 0.5))} label="a night, the middle price for a whole dwelling" note="Before fees and tax" />
        <Stat value={pct1(total(earners, (d) => d.booked!) / earners.length)} label="of nights booked, on average" />
      </Stats>
      <p className="text-muted-foreground mt-6 max-w-3xl text-sm leading-relaxed">
        <Covered /> Earnings are what guests pay for the nights, before Airbnb's cut and the owner's costs. They leave out cleaning fees. A month is 30 nights. This covers Airbnb alone, and we could not compare its prices or bookings with other sites: see <MethodLink method="coverage">what we miss</MethodLink>.
      </p>
      <Prices dwellings={all} />
      <Occupancy earners={earners} months={months} />
      <Distribution earners={earners} months={months} />
      <Rent dwellings={all} />
      <Who earners={earners} />
    </>
  );
};

const monthlyOf = (dwellings: Listed[]) => dwellings.flatMap((d) => d.monthly ?? []);

const spreadRow = (key: string, name: string, dwellings: Listed[], values: number[], what: string, per: string): SpreadRow => {
  const { low, middle, high } = spread(values);
  return { key, name, low, middle, high, dwellings, text: money(middle), tip: `The middle one of ${dwellingCount(dwellings.length)} ${what} ${money(middle)} ${per}. The middle half are between ${money(low)} and ${money(high)}.` };
};

const Prices: FC<{ dwellings: Listed[] }> = ({ dwellings }) => {
  const sizes = useMemo(() => kindsOf(dwellings.filter((d) => d.price !== null && d.bedrooms !== null), sizeOf, SIZES), [dwellings]);
  if (!sizes.length) return null;
  const middleOf = (some: Listed[]) => quantile(some.map((d) => d.price!), 0.5);
  return (
    <Part
      id="prices"
      title="What do they charge?"
      info={<p>We ask Airbnb for the price of a stay at each listing, and divide it by the nights. A dwelling's price is the middle of those over the months that have begun, and over its listings if it has several. A listing that rents out several dwellings together counts an equal part for each.</p>}
      answer={
        <p>
          Bigger places ask more, but prices vary a lot within a size.{sizes.length > 1 && ` The middle one asks ${sizes.map((s) => `${money(middleOf(s.dwellings))} (${s.key.toLowerCase()})`).filter((_, i) => i === 0 || i === sizes.length - 1).join(' to ')}.`} Hosts set their own prices, and change them with the season and the day of the week.
        </p>
      }
    >
      <Chart title="Price for a night in a whole dwelling, by size" note="Before the cleaning fee, Airbnb's fee and room tax.">
        <Spreads format={(n) => money(n)} rows={sizes.map((s) => spreadRow(s.key, s.key, s.dwellings, s.dwellings.map((d) => d.price!), 'asks', 'a night'))} />
      </Chart>
    </Part>
  );
};

type Months = ReturnType<typeof useMonths>;

const Occupancy: FC<{ earners: Listed[]; months: Months }> = ({ earners, months }) => {
  const booked = total(earners, (d) => d.booked!) / earners.length;
  const offered = total(earners, (d) => d.offered!) / earners.length;
  const bins = binned(earners, (d) => d.booked!, { from: 0, step: 0.1, bins: 10 });
  const half = earners.filter((d) => d.booked! >= 0.5).length;
  return (
    <Part
      id="occupancy"
      title="How often are they booked?"
      info={
        <p>
          A closed night on an Airbnb calendar can be a booking, or the host keeping the place for themselves. <MethodLink method="booking">Our method</MethodLink> works out how likely each is from how the calendar changes day by day.
        </p>
      }
      answer={
        <p>
          The average dwelling has guests on {pct1(booked)} of nights. Many hosts open only some nights: of those open or booked, {pct1(booked / offered)} have guests. {pct1(half / earners.length)} of dwellings have guests on at least half of all nights.
        </p>
      }
    >
      <Chart title="How the average dwelling spends its nights" note={<Covered />}>
        <Split
          parts={[
            { name: 'Guests', share: booked, color: ORANGE },
            { name: 'Open, but not booked', share: offered - booked, color: BLUE },
            { name: 'Closed by the host', share: 1 - offered, color: GREY },
          ]}
        />
      </Chart>
      <div className="grid gap-8 md:grid-cols-2">
        <Chart title="Dwellings by the share of their nights booked">
          <Columns
            name="Dwellings by the share of their nights booked"
            format={int}
            columns={bins.map(({ at, items }) => ({ key: at, value: items.length, label: pct1(at), title: `${pct1(at)} to ${pct1(at + 0.1)} of nights`, lines: `${dwellingCount(items.length)} had guests that often.`, dwellings: items }))}
          />
        </Chart>
        <Chart title="Share of nights booked, by month" note="Pale months are not over, and hold only the bookings made so far.">
          <Columns
            name="Share of nights booked, by month"
            format={pct1}
            columns={months.map((m) => ({
              key: m.month,
              value: m.booked / m.nights,
              label: monthLabel(m.month),
              title: monthName(m.month),
              lines: `${pct1(m.booked / m.nights)} of nights ${m.finished ? 'had guests' : 'are booked so far'}.`,
              faint: !m.finished,
              color: ORANGE,
            }))}
          />
        </Chart>
      </div>
    </Part>
  );
};

const STEP = 500;
const BINS = 17;

const Distribution: FC<{ earners: Listed[]; months: Months }> = ({ earners, months }) => {
  const bins = binned(earners, (d) => d.monthly!, { from: 0, step: STEP, bins: BINS });
  const amounts = earners.map((d) => d.revenue);
  const nothing = earners.filter((d) => d.monthly! < 100);
  return (
    <Part
      id="spread"
      title="How much do they earn?"
      info={<p>A dwelling listed twice counts once, with its listing that earned most, since both share the same nights. Rooms in one dwelling add up. A listing of several dwellings counts an equal part for each.</p>}
      answer={
        <p>
          It varies widely. The tenth of dwellings that earn most take {pct1(topShare(amounts, 0.1))} of all the money, and the lower half take {pct1(1 - topShare(amounts, 0.5))}. {dwellingCount(nothing.length)}, or {pct1(nothing.length / earners.length)}, earned under $100 a month, mostly because
          they were closed or had no guests.
        </p>
      }
    >
      <Chart title="Dwellings by what they earn in a month">
        <Columns
          name="Dwellings by what they earn in a month"
          format={int}
          columns={bins.map(({ at, items }, i) => ({
            key: at,
            value: items.length,
            label: i === BINS - 1 ? `$${at / 1000}k+` : i % 4 === 0 ? (at === 0 ? '$0' : `$${at / 1000}k`) : undefined,
            title: i === BINS - 1 ? `${money(at)} or more a month` : `${money(at)} to ${money(at + STEP)} a month`,
            lines: `${dwellingCount(items.length)}, ${pct1(items.length / earners.length)} of them.`,
            dwellings: items,
          }))}
        />
      </Chart>
      <Chart title="What they all earn together, by month">
        <MoneyMonths name="What they all earn together, by month" months={months} />
      </Chart>
    </Part>
  );
};

const Rent: FC<{ dwellings: Listed[] }> = ({ dwellings }) => {
  const [cost, setCost] = useState(30);
  const { rents, error } = useRents(dwellings);
  const sizes = useMemo(() => (rents ? kindsOf(dwellings.filter((d) => d.monthly !== null && rents.has(d.id)), sizeOf, SIZES) : []), [dwellings, rents]);
  const kept = (d: Listed) => d.monthly! * (1 - cost / 100);
  const all = sizes.flatMap((s) => s.dwellings);
  const more = all.filter((d) => kept(d) > rents!.get(d.id)!);
  return (
    <Part
      id="rent"
      title="Do they earn more than long-term rent?"
      info={
        <>
          <p>
            For each dwelling listed whole, we estimate the rent a landlord would ask with <MethodLink method="prices">our price model</MethodLink>, from its bedrooms, place and the Muni's facts on its parcel. The model learns from rentals advertised on Facebook.
          </p>
          <p>
            A short-term rental costs its owner more to run: cleaning, supplies, utilities, furniture, Airbnb's cut, and often a manager. No public record shows how much, so you choose a share. The comparison leaves out what both kinds of rental cost, such as the mortgage, property tax and repairs.
          </p>
          <p>The rent is for an unfurnished dwelling let all year. The months on record are not a whole year, so the answer can change with the season.</p>
        </>
      }
      answer={
        all.length > 0 ? (
          <p>
            If running one takes {cost}% of what guests pay, <b className="text-foreground font-medium">{pct1(more.length / all.length)}</b> of dwellings kept more than their estimated long-term rent. <Covered />
          </p>
        ) : (
          <p>{error ?? (rents ? 'Too few dwellings there to say.' : 'Estimating rents…')}</p>
        )
      }
    >
      {all.length > 0 && (
        <>
          <div className="max-w-sm">
            <Slider label="Extra cost of running it, as a share of what guests pay" value={cost} min={0} max={60} unit="%" onChange={setCost} />
          </div>
          <Chart title="What owners keep in a month after those costs, against long-term rent" note="Both sides are estimates. The rents are rough for any one dwelling, and better for a group.">
            <Spreads
              format={(n) => money(n)}
              other="The middle long-term rent"
              rows={sizes.map((s) => {
                const rent = quantile(s.dwellings.map((d) => rents!.get(d.id)!), 0.5);
                const row = spreadRow(s.key, s.key, s.dwellings, s.dwellings.map(kept), 'keeps', 'a month');
                return { ...row, other: rent, tip: `${row.tip} The middle long-term rent for them is ${money(rent)}.` };
              })}
            />
          </Chart>
          <Chart title="Share of dwellings that keep more than long-term rent">
            <Bars
              max={1}
              color={BLUE}
              rows={sizes.map((s) => {
                const ahead = s.dwellings.filter((d) => kept(d) > rents!.get(d.id)!);
                const share = ahead.length / s.dwellings.length;
                return { key: s.key, name: s.key, value: share, text: pct1(share), note: `${int(ahead.length)} of ${int(s.dwellings.length)}`, tip: `${int(ahead.length)} of ${int(s.dwellings.length)} keep more than their estimated long-term rent.`, dwellings: ahead };
              })}
            />
          </Chart>
        </>
      )}
    </Part>
  );
};

const LIVES: Record<Place, string> = { property: 'On the property', muni: 'Elsewhere in the Muni', alaska: 'Elsewhere in Alaska', outside: 'Outside Alaska', unknown: 'Not known' };
const HELD: Record<Sort, string> = { person: 'People, in their own name', trust: 'People, through a trust', small_company: 'People, through a small company', company: 'Larger companies' };
const RUN: Record<OperatedBy, string> = { owner: 'The owner alone', owner_small: 'Owner and small operator', owner_large: 'Owner and large operator', small: 'A small operator', large: 'A large operator', unknown: 'Owner not known' };
const MAINLY = { Yes: 'Mainly a short-term rental', No: 'Not mainly one', Unknown: 'Can’t tell yet' };

/** The ways to compare what dwellings earn. Those with an `order` keep it, and the rest go from the highest earners down. */
const WAYS: { value: string; label: string; of: (d: Listed) => string | null; order?: string[] }[] = [
  { value: 'size', label: 'Size', of: sizeOf, order: SIZES },
  { value: 'type', label: 'Building', of: (d) => d.type },
  { value: 'council', label: 'Neighborhood', of: (d) => d.council },
  { value: 'use', label: 'Use', of: (d) => d.mainly && MAINLY[d.mainly], order: Object.values(MAINLY) },
  { value: 'place', label: 'Where the owner lives', of: (d) => LIVES[d.place], order: Object.values(LIVES) },
  { value: 'sort', label: 'Sort of owner', of: (d) => d.sort && HELD[d.sort], order: Object.values(HELD) },
  { value: 'operator', label: 'Who runs it', of: (d) => RUN[d.operatedBy], order: Object.values(RUN) },
];

const Who: FC<{ earners: Listed[] }> = ({ earners }) => {
  const [by, setBy] = useState('size');
  const way = WAYS.find((w) => w.value === by)!;
  const rows = useMemo(() => {
    const kinds = kindsOf(earners, way.of, way.order).map((k) => spreadRow(k.key, k.key, k.dwellings, monthlyOf(k.dwellings), 'earns', 'a month'));
    return way.order ? kinds : kinds.sort((a, b) => b.middle - a.middle);
  }, [earners, way]);
  const [first, last] = [rows.toSorted((a, b) => b.middle - a.middle)[0], rows.toSorted((a, b) => a.middle - b.middle)[0]];
  return (
    <Part
      id="who"
      title="How do earnings vary?"
      info={
        <>
          <p>Each row compares its dwellings by the middle one, so a few very high earners don't sway it. Groups with fewer than {FEWEST} dwellings are not shown.</p>
          <p>These are differences between groups, not effects. Large operators may earn more because they take on better dwellings, for example, and not because they run them better.</p>
        </>
      }
      answer={
        first &&
        last &&
        first !== last && (
          <p>
            Sorted this way, the middle dwelling earns most under “{first.name}” ({money(first.middle)} a month) and least under “{last.name}” ({money(last.middle)}). Within any group, dwellings differ a lot.
          </p>
        )
      }
    >
      <Chart title="What dwellings earn in a month" note={<Covered />}>
        <div className="mb-4 text-sm">
          <Select label="Compare by" value={by} options={WAYS.map(({ value, label }) => ({ value, label }))} onChange={setBy} />
        </div>
        <Spreads rows={rows} format={(n) => money(n)} />
      </Chart>
      <p className="text-muted-foreground flex text-xs">
        <Key mark={null}>The number beside each name is how many dwellings it has. Click a row's figures to see them.</Key>
      </p>
    </Part>
  );
};
