import { useMemo, useState, type FC } from 'react';

import { Select } from '../../components/ui';
import { Slider } from '../../components/Slider';
import { Estimated, YourAssumptions } from '../../estimates/Estimated';
import { int, money, monthLabel, monthName, pct1 } from '../../format';
import { MethodLink } from '../../methods/MethodLink';
import { FEWEST, LARGE_AREAS, type OperatedBy, type Place, type Sort } from '../../owners/figures';
import { DwellingTip } from '../../owners/Tips';
import { AreaPicker, picksIn } from '../AreaPicker';
import { namesOf, type Area, type Areas, type GroupsSearch } from '../areas';
import { beside, compared } from '../cells';
import { Bars, Columns, Split, Spreads, type Spread } from '../charts';
import { BLUE, GREY, ORANGE, SERIES_COLORS } from '../colors';
import { inAreas, kindsIn, narrowed, type Group } from '../compare';
import { Bins, EachArea } from '../EachArea';
import { Covered } from '../Covered';
import { monthsOf, quantile, sizeOf, SIZES, spread, topShare, total, type Listed, type Listings } from '../dwellings';
import { EARNINGS_REPORT_PAGE } from '../paths';
import { scaleTo } from '../scale';
import { useCouncilMonths, useDwellings, useListedAreas, useRents } from '../useDwellings';
import { dwellingCount } from '../lists';
import { Chart, Part, Report, Stat, Stats } from '../Report';

const SECTIONS = [
  { id: 'prices', name: 'Prices' },
  { id: 'occupancy', name: 'Occupancy' },
  { id: 'spread', name: 'High and low' },
  { id: 'rent', name: 'Against rent' },
  { id: 'who', name: 'How earnings vary' },
];

/** What the listed dwellings charge, how often they are booked, and what they earn. */
export const EarningsPage: FC<{ search: GroupsSearch }> = ({ search }) => {
  const { data, error } = useDwellings();
  const { areas, councils } = useListedAreas(search, data);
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
        <AreaPicker page={EARNINGS_REPORT_PAGE} picks={picksIn(areas)} councils={councils}>
          <YourAssumptions />
        </AreaPicker>
      }
      error={error}
    >
      {data && <Figures data={data} areas={areas} />}
    </Report>
  );
};

interface Props {
  groups: Group<Listed>[];
  areas: Areas;
}

/** What `of` makes of the areas compared, leaving out those with too little to say. */
const theirs = <T,>(groups: Group<Listed>[], of: (items: Listed[]) => T): (T | null)[] => groups.slice(1).map(({ items }) => (items.length > 0 ? of(items) : null));

const middleOf = (values: number[]) => quantile(values, 0.5);
const pricesOf = (dwellings: Listed[]) => dwellings.flatMap((d) => d.price ?? []);
const monthlyOf = (dwellings: Listed[]) => dwellings.flatMap((d) => d.monthly ?? []);
const bookedOf = (dwellings: Listed[]) => total(dwellings, (d) => d.booked!) / dwellings.length;
const offeredOf = (dwellings: Listed[]) => total(dwellings, (d) => d.offered!) / dwellings.length;

const Figures: FC<{ data: Listings; areas: Areas }> = ({ data, areas }) => {
  const { here, others } = areas;
  const groups = useMemo(() => inAreas(data.dwellings, (d) => d.council, areas), [data, areas]);
  const earners = useMemo(() => narrowed(groups, (d) => d.monthly !== null), [groups]);
  const mine = earners[0]!.items;
  if (mine.length === 0) return <p className="mt-8">Too few dwellings have been listed in {here.name} for long enough to say.</p>;
  const middle = spread(monthlyOf(mine));
  const inRange = (key: 'revenueLow' | 'revenueHigh') => middleOf(mine.map((d) => (30 * d[key]) / d.nights));
  return (
    <>
      <Stats>
        <Stat value={money(middle.middle)} label={<><Estimated>estimated earnings</Estimated> in a month, for the middle dwelling</>} note={beside(others, theirs(earners, (some) => money(middleOf(monthlyOf(some))))) ?? `Between ${money(inRange('revenueLow'))} and ${money(inRange('revenueHigh'))}`} />
        <Stat
          value={`${money(middle.low)}–${money(middle.high)}`}
          label="a month for the middle half of dwellings"
          note={beside(others, theirs(earners, (some) => {
            const { low, high } = spread(monthlyOf(some));
            return `${money(low)}–${money(high)}`;
          }))}
        />
        <Stat value={money(middleOf(pricesOf(groups[0]!.items)))} label="a night, the middle price for a whole dwelling" note={beside(others, theirs(groups, (some) => money(middleOf(pricesOf(some))))) ?? 'Before fees and tax'} />
        <Stat value={pct1(bookedOf(mine))} label="of nights booked, on average" note={beside(others, theirs(earners, (some) => pct1(bookedOf(some))))} />
      </Stats>
      <p className="text-muted-foreground mt-6 max-w-3xl text-sm leading-relaxed">
        <Covered /> Earnings are what guests pay for the nights, before Airbnb's cut and the owner's costs. They leave out cleaning fees. A month is 30 nights. This covers Airbnb alone, and we could not compare its prices or bookings with other sites: see <MethodLink method="coverage">what we miss</MethodLink>.
      </p>
      <Prices groups={groups} areas={areas} />
      <Occupancy groups={earners} areas={areas} />
      <Distribution groups={earners} areas={areas} />
      <Rent groups={groups} areas={areas} all={data.dwellings} />
      <Who groups={earners} areas={areas} />
    </>
  );
};

/** The middle half of some dwellings' values. Null with too few. */
const spreadOf = (area: Area, values: number[], what: string, per: string): Spread | null => {
  if (values.length < FEWEST) return null;
  const { low, middle, high } = spread(values);
  return { low, middle, high, text: money(middle), count: values.length, tip: `In ${area.name}, the middle one of ${dwellingCount(values.length)} ${what} ${money(middle)} ${per}. The middle half are between ${money(low)} and ${money(high)}.` };
};

const Prices: FC<Props> = ({ groups, areas }) => {
  const { here } = areas;
  const sizes = useMemo(() => kindsIn(narrowed(groups, (d) => d.price !== null && d.bedrooms !== null), sizeOf, SIZES), [groups]);
  if (!sizes.length) return null;
  const mine = sizes.filter((s) => s.sets[0]!.length >= FEWEST);
  return (
    <Part
      id="prices"
      title="What do they charge?"
      info={<p>We ask Airbnb for the price of a stay at each listing, and divide it by the nights. A dwelling's price is the middle of those over the months that have begun, and over its listings if it has several. A listing that rents out several dwellings together counts an equal part for each.</p>}
      answer={
        <p>
          Bigger places ask more, but prices vary a lot within a size.{mine.length > 1 && ` In ${here.name}, the middle one asks ${mine.map((s) => `${money(middleOf(pricesOf(s.sets[0]!)))} (${s.key.toLowerCase()})`).filter((_, i) => i === 0 || i === mine.length - 1).join(' to ')}.`} Hosts set their own prices, and change them with the season and the day of the week.
        </p>
      }
    >
      <Chart title="Price for a night in a whole dwelling, by size" note="Before the cleaning fee, Airbnb's fee and room tax.">
        <Spreads format={(n) => money(n)} series={namesOf(areas)} rows={sizes.map((s) => ({ key: s.key, name: s.key, dwellings: s.sets[0], marks: s.sets.map((set, i) => spreadOf(groups[i]!.area, pricesOf(set), 'asks', 'a night')) }))} />
      </Chart>
    </Part>
  );
};

/** How the average dwelling spends its nights, in the order shown. */
const NIGHTS = [
  { name: 'Guests', color: ORANGE, of: bookedOf },
  { name: 'Open, but not booked', color: BLUE, of: (some: Listed[]) => offeredOf(some) - bookedOf(some) },
  { name: 'Closed by the host', color: GREY, of: (some: Listed[]) => 1 - offeredOf(some) },
];

const Occupancy: FC<Props> = ({ groups, areas }) => {
  const { here, others } = areas;
  const councilMonths = useCouncilMonths();
  const months = useMemo(() => groups.map(({ area, items }) => (items.length > 0 ? monthsOf(councilMonths.filter((m) => area.has(m.council))) : [])), [groups, councilMonths]);
  const mine = groups[0]!.items;
  const booked = bookedOf(mine);
  const halfOf = (some: Listed[]) => some.filter((d) => d.booked! >= 0.5).length / some.length;
  const most = scaleTo(Math.max(0.01, ...months.flat().map((m) => m.booked / m.nights))).top;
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
          The average dwelling in {here.name} has guests on {pct1(booked)} of nights.{compared(others, theirs(groups, (some) => pct1(bookedOf(some))))} Many hosts open only some nights: of those open or booked in {here.name}, {pct1(booked / offeredOf(mine))} have guests. {pct1(halfOf(mine))} of dwellings there have guests on at least half of all nights.
        </p>
      }
    >
      <Chart title="How the average dwelling spends its nights">
        {others.length === 0 ? (
          <Split parts={NIGHTS.map(({ name, color, of }) => ({ name, color, share: of(mine) }))} />
        ) : (
          <Bars
            max={1}
            series={namesOf(areas)}
            rows={NIGHTS.map(({ name, of }) => ({ key: name, name, marks: groups.map(({ area, items }) => (items.length === 0 ? null : { value: of(items), text: pct1(of(items)), tip: `In ${area.name}, this is ${pct1(of(items))} of the average dwelling's nights.` })) }))}
          />
        )}
      </Chart>
      <div className={others.length === 0 ? 'grid gap-8 md:grid-cols-2' : 'space-y-8'}>
        <Chart title={others.length === 0 ? 'Dwellings by the share of their nights booked' : 'Share of dwellings, by the share of their nights booked'}>
          <Bins name="Dwellings by the share of their nights booked" groups={groups} value={(d) => d.booked!} bins={{ from: 0, step: 0.1, bins: 10 }} label={(at, i) => (others.length === 0 || i % 2 === 0 ? pct1(at) : undefined)} title={(at) => `${pct1(at)} to ${pct1(at + 0.1)} of nights`} says="had guests that often" />
        </Chart>
        <Chart title="Share of nights booked, by month" note="Pale months are not over, and hold only the bookings made so far.">
          <EachArea areas={[here, ...others]}>
            {(area, i) =>
              months[i]!.length > 0 && (
                <Columns
                  name={`Share of nights booked, by month, in ${area.name}`}
                  format={pct1}
                  max={most}
                  height={others.length > 0 ? 120 : undefined}
                  columns={months[i]!.map((m) => ({
                    key: m.month,
                    value: m.booked / m.nights,
                    label: monthLabel(m.month),
                    title: monthName(m.month),
                    lines: `${pct1(m.booked / m.nights)} of nights ${m.finished ? 'had guests' : 'are booked so far'}.`,
                    faint: !m.finished,
                    color: others.length > 0 ? SERIES_COLORS[i] : ORANGE,
                  }))}
                />
              )
            }
          </EachArea>
        </Chart>
      </div>
    </Part>
  );
};

const STEP = 500;
const BINS = 17;

const Distribution: FC<Props> = ({ groups, areas: { here, others } }) => {
  const mine = groups[0]!.items;
  const topOf = (some: Listed[]) => pct1(topShare(some.map((d) => d.revenue), 0.1));
  const nothing = mine.filter((d) => d.monthly! < 100);
  return (
    <Part
      id="spread"
      title="How much do they earn?"
      info={<p>A dwelling listed twice counts once, with its listing that earned most, since both share the same nights. Rooms in one dwelling add up. A listing of several dwellings counts an equal part for each.</p>}
      answer={
        <p>
          It varies widely. In {here.name}, the tenth of dwellings that earn most take {topOf(mine)} of all the money, and the lower half take {pct1(1 - topShare(mine.map((d) => d.revenue), 0.5))}.{compared(others, theirs(groups, topOf), 'the top tenth take')} {dwellingCount(nothing.length)} in {here.name}, or {pct1(nothing.length / mine.length)}, earned under $100 a month, mostly because
          they were closed or had no guests.
        </p>
      }
    >
      <Chart title={others.length === 0 ? 'Dwellings by what they earn in a month' : 'Share of dwellings, by what they earn in a month'}>
        <Bins
          name="Dwellings by what they earn in a month"
          groups={groups}
          value={(d) => d.monthly!}
          bins={{ from: 0, step: STEP, bins: BINS }}
          label={(at, i) => (i === BINS - 1 ? `$${at / 1000}k+` : i % 4 === 0 ? (at === 0 ? '$0' : `$${at / 1000}k`) : undefined)}
          title={(at, i) => (i === BINS - 1 ? `${money(at)} or more a month` : `${money(at)} to ${money(at + STEP)} a month`)}
          says="earned that much"
        />
      </Chart>
    </Part>
  );
};

const Rent: FC<Props & { all: Listed[] }> = ({ groups, areas, all }) => {
  const { here, others } = areas;
  const [cost, setCost] = useState(30);
  const { rents, error } = useRents(all);
  const both = useMemo(() => narrowed(groups, (d) => d.monthly !== null && rents?.has(d.id) === true), [groups, rents]);
  const sizes = useMemo(() => kindsIn(both, sizeOf, SIZES), [both]);
  const mine = both[0]!.items;
  const kept = (d: Listed) => d.monthly! * (1 - cost / 100);
  const rentOf = (d: Listed) => rents!.get(d.id)!;
  const ahead = (some: Listed[]) => some.filter((d) => kept(d) > rentOf(d));
  const aheadOf = (some: Listed[]) => pct1(ahead(some).length / some.length);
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
        mine.length > 0 ? (
          <p>
            If running one takes {cost}% of what guests pay, <b className="text-foreground font-medium">{aheadOf(mine)}</b> of dwellings in {here.name} kept more than their estimated long-term rent.{compared(others, theirs(both, aheadOf))}
          </p>
        ) : (
          <p>{error ?? (rents ? `Too few dwellings in ${here.name} to say.` : 'Estimating rents…')}</p>
        )
      }
    >
      {sizes.length > 0 && (
        <>
          <div className="max-w-sm">
            <Slider label="Extra cost of running it, as a share of what guests pay" value={cost} min={0} max={60} unit="%" onChange={setCost} />
          </div>
          {others.length === 0 ? (
            <Chart title="What owners keep in a month after those costs, against long-term rent" note="Both sides are estimates. The rents are rough for any one dwelling, and better for a group.">
              <Spreads
                format={(n) => money(n)}
                series={['What owners keep', 'Long-term rent']}
                rows={sizes.map((s) => ({
                  key: s.key,
                  name: s.key,
                  dwellings: s.sets[0],
                  marks: [spreadOf(here, s.sets[0]!.map(kept), 'keeps', 'a month'), spreadOf(here, s.sets[0]!.map(rentOf), 'would rent for', 'a month')],
                }))}
              />
            </Chart>
          ) : (
            <Chart title="How much more the middle owner keeps in a month after those costs than long-term rent" note="Below zero, long-term rent is more. Both sides are estimates. The rents are rough for any one dwelling, and better for a group.">
              <Bars
                series={namesOf(areas)}
                counted="dwellings"
                rows={sizes.map((s) => ({
                  key: s.key,
                  name: s.key,
                  dwellings: s.sets[0],
                  marks: s.sets.map((set, i) => {
                    if (set.length < FEWEST) return null;
                    const more = middleOf(set.map((d) => kept(d) - rentOf(d)));
                    return { value: more, text: `${more < 0 ? '−' : '+'}${money(Math.abs(more))}`, count: set.length, tip: `In ${groups[i]!.area.name}, the middle one of ${dwellingCount(set.length)} keeps ${money(Math.abs(more))} a month ${more < 0 ? 'less' : 'more'} than its long-term rent.` };
                  }),
                }))}
              />
            </Chart>
          )}
          <Chart title="Share of dwellings that keep more than long-term rent">
            <Bars
              max={1}
              counted="dwellings"
              series={namesOf(areas)}
              rows={sizes.map((s) => ({
                key: s.key,
                name: s.key,
                dwellings: ahead(s.sets[0]!),
                marks: s.sets.map((set, i) =>
                  set.length < FEWEST ? null : { value: ahead(set).length / set.length, text: aheadOf(set), count: set.length, tip: `In ${groups[i]!.area.name}, ${int(ahead(set).length)} of ${int(set.length)} keep more than their estimated long-term rent.` },
                ),
              }))}
            />
          </Chart>
        </>
      )}
    </Part>
  );
};

const LIVES: Record<Place, string> = { property: 'On the parcel', muni: 'Elsewhere in the Muni', alaska: 'Elsewhere in Alaska', outside: 'Outside Alaska', unknown: 'Not known' };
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

const Who: FC<Props> = ({ groups, areas }) => {
  const { here, others } = areas;
  const [by, setBy] = useState('size');
  // Neighborhoods are a way to group only one area that holds several. To set them side by side, the reader picks them at the top.
  const ways = useMemo(() => WAYS.filter((w) => w.value !== 'council' || (others.length === 0 && LARGE_AREAS.some((a) => a.id === here.id))), [here, others]);
  const way = ways.find((w) => w.value === by) ?? ways[0]!;
  const rows = useMemo(() => {
    const kinds = kindsIn(groups, way.of, way.order).map((k) => ({ key: k.key, name: k.key, dwellings: k.sets[0], marks: k.sets.map((set, i) => spreadOf(groups[i]!.area, monthlyOf(set), 'earns', 'a month')) }));
    return way.order ? kinds : kinds.sort((a, b) => (b.marks[0]?.middle ?? 0) - (a.marks[0]?.middle ?? 0));
  }, [groups, way]);
  const sorted = rows.flatMap(({ name, marks: [mark] }) => (mark ? [{ name, middle: mark.middle }] : [])).sort((a, b) => b.middle - a.middle);
  const [first, last] = [sorted[0], sorted.at(-1)];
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
            Grouped this way, the middle dwelling in {here.name} earns most under “{first.name}” ({money(first.middle)} a month) and least under “{last.name}” ({money(last.middle)}). Within any group, dwellings differ a lot.
          </p>
        )
      }
    >
      <Chart title="What dwellings earn in a month">
        <div className="mb-4 text-sm">
          <Select label="Group by" value={way.value} options={ways.map(({ value, label }) => ({ value, label }))} onChange={setBy} />
        </div>
        <Spreads rows={rows} series={namesOf(areas)} format={(n) => money(n)} />
      </Chart>
      <p className="text-muted-foreground text-xs">Click a row's figures to see its dwellings{others.length > 0 && ` in ${here.name}`}.</p>
    </Part>
  );
};
