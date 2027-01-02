import { useMemo, useState, type FC, type ReactNode } from 'react';

import { Select } from '../../components/ui';
import { Slider } from '../../components/Slider';
import { Estimated, YourAssumptions } from '../../estimates/Estimated';
import { int, money, monthLabel, monthName, pct1 } from '../../format';
import { MethodLink } from '../../methods/MethodLink';
import { DwellingGroupPicker, type GroupsSearch, pick, useGroups } from '../../owners/DwellingGroups';
import * as explain from '../../owners/explain';
import { ALL, type Dwelling, FEWEST, type Group, type OperatedBy, type Place, type Sort } from '../../owners/figures';
import { DwellingTip } from '../../owners/Tips';
import { beside, compared, lower } from '../cells';
import { Bars, Columns, Key, Split, Spreads, type Spread } from '../charts';
import { BLUE, GREY, ORANGE, SERIES_COLORS } from '../colors';
import { Covered } from '../Covered';
import { binned, inMonth, kindsOf, quantile, sizeOf, SIZES, spread, topShare, total, type Listed, type Listings, type Month } from '../dwellings';
import { useDwellings, useGroupMonths, useRents } from '../useDwellings';
import { dwellingCount } from '../lists';
import { MONEY_MONTHS_NOTE, MoneyMonths } from '../Months';
import { EARNINGS_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';

const SECTIONS = [
  { id: 'prices', name: 'Prices' },
  { id: 'occupancy', name: 'Occupancy' },
  { id: 'spread', name: 'High and low' },
  { id: 'rent', name: 'Against rent' },
  { id: 'who', name: 'How earnings vary' },
];

/** One of the groups the reader compares, with what the report counts of it. */
interface Shown {
  label: string;
  /** In a sentence, after "in". */
  name: string;
  color: string;
  all: Listed[];
  /** Those with enough nights on record to say what they earn. */
  earners: Listed[];
  months: Month[];
}

const START = [pick(ALL)];

/** What the listed dwellings charge, how often they are booked, and what they earn. */
export const EarningsPage: FC<{ search: GroupsSearch }> = ({ search }) => {
  const { data, error } = useDwellings();
  const groups = useGroups(search, data?.owners ?? null, START);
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
          <DwellingGroupPicker page={EARNINGS_REPORT_PAGE} data={data.owners} groups={groups}>
            <YourAssumptions />
          </DwellingGroupPicker>
        )
      }
      error={error}
    >
      {data && <Figures data={data} groups={groups} />}
    </Report>
  );
};

/** Each group's middle amount, or nothing for one with too few. */
const textsOf = (groups: Shown[], values: (g: Shown) => number[], text: (values: number[]) => string) => groups.map((g) => (values(g).length >= FEWEST ? text(values(g)) : null));

const Figures: FC<{ data: Listings; groups: Group[] }> = ({ data, groups }) => {
  const dwellings = useMemo(() => {
    const listed = new Map(data.dwellings.map((d) => [d.id, d]));
    return groups.map((g) => g.dwellings.flatMap((d) => listed.get(d.id) ?? []));
  }, [data, groups]);
  const months = useGroupMonths(dwellings);
  const picked = useMemo(
    () =>
      groups.map((g, i): Shown => {
        const all = dwellings[i]!;
        return { label: g.label, name: explain.nameOf(g), color: SERIES_COLORS[i]!, all, earners: all.filter((d) => d.monthly !== null), months: months[i]! };
      }),
    [groups, dwellings, months],
  );
  const enough = picked.filter((g) => g.earners.length >= FEWEST);
  const [main, ...others] = enough;
  const few = picked.filter((g) => !enough.includes(g));
  const fewText = few.length > 0 && <p className="text-muted-foreground mt-6 text-sm">{few.map((g) => g.label).join(' and ')}: too few dwellings have been listed for long enough to say.</p>;
  if (!main) return fewText;
  const middle = spread(monthlyOf(main.earners));
  const inRange = (key: 'revenueLow' | 'revenueHigh') => quantile(main.earners.map((d) => inMonth(d[key], d.nights)), 0.5);
  const prices = (g: Shown) => g.all.flatMap((d) => d.price ?? []);
  const middleOf = (values: number[]) => money(quantile(values, 0.5));
  const besideOthers = (values: (g: Shown) => number[], text: (values: number[]) => string) => beside(others, textsOf(others, values, text));
  const notes = (...parts: (string | undefined)[]) => parts.filter(Boolean).join('. ') || undefined;
  return (
    <>
      <Stats>
        <Stat value={money(middle.middle)} label={<><Estimated>estimated earnings</Estimated> in a month, for the middle dwelling in {main.name}</>} note={notes(`Between ${money(inRange('revenueLow'))} and ${money(inRange('revenueHigh'))}`, besideOthers((g) => monthlyOf(g.earners), middleOf))} />
        <Stat
          value={`${money(middle.low)}–${money(middle.high)}`}
          label="a month for the middle half of dwellings"
          note={besideOthers((g) => monthlyOf(g.earners), (values) => `${money(spread(values).low)}–${money(spread(values).high)}`)}
        />
        <Stat value={prices(main).length >= FEWEST ? middleOf(prices(main)) : '—'} label="a night, the middle price for a whole dwelling" note={notes('Before fees and tax', besideOthers(prices, middleOf))} />
        <Stat value={pct1(bookedOf(main))} label="of nights booked, on average" note={beside(others, others.map((g) => pct1(bookedOf(g))))} />
      </Stats>
      {fewText}
      <p className="text-muted-foreground mt-6 max-w-3xl text-sm leading-relaxed">
        <Covered /> Earnings are what guests pay for the nights, before Airbnb's cut and the owner's costs. They leave out cleaning fees. A month is 30 nights. This covers Airbnb alone, and we could not compare its prices or bookings with other sites: see <MethodLink method="coverage">what we miss</MethodLink>.
      </p>
      <Prices groups={picked} main={main} />
      <Occupancy groups={picked} main={main} others={others} />
      <Distribution groups={picked} main={main} others={others} />
      <Rent dwellings={data.dwellings} groups={picked} main={main} others={others} />
      <Who groups={picked} main={main} />
    </>
  );
};

const monthlyOf = (dwellings: Listed[]) => dwellings.flatMap((d) => d.monthly ?? []);
const bookedOf = ({ earners }: Shown) => total(earners, (d) => d.booked!) / earners.length;
const offeredOf = ({ earners }: Shown) => total(earners, (d) => d.offered!) / earners.length;

/** The groups' names, for a chart with a mark for each. One group needs none. */
const seriesOf = (groups: Shown[]) => (groups.length > 1 ? groups.map((g) => g.label) : undefined);

/** What opens the dwellings a mark counts. */
const recordsOf = (title: string, text: string, dwellings: Dwelling[]) =>
  dwellings.length === 0 ? undefined : { label: `See the ${dwellingCount(dwellings.length)}`, list: { of: 'dwelling' as const, ids: dwellings.map((d) => d.id), title: `${title}: ${dwellingCount(dwellings.length)}`, text } };

const spreadOf = (values: number[], what: string, per: string): Spread & { tip: string } => {
  const { low, middle, high } = spread(values);
  return { low, middle, high, text: money(middle), count: values.length, tip: `The middle one of ${dwellingCount(values.length)} ${what} ${money(middle)} ${per}. The middle half are between ${money(low)} and ${money(high)}.` };
};

/** A row for each kind that any group has enough of, with a mark for each group. Kinds without an `order` go from the largest. */
function kindRows<M extends { tip: string }>(groups: Shown[], dwellings: (g: Shown) => Listed[], kind: (d: Listed) => string | null, order: string[] | undefined, mark: (dwellings: Listed[]) => M) {
  const kinds = groups.map((g) => new Map(kindsOf(dwellings(g), kind, order).map((k) => [k.key, k.dwellings])));
  const keys = [...new Set(kinds.flatMap((k) => [...k.keys()]))];
  if (order) keys.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return keys.map((key) => ({
    key,
    name: key,
    marks: groups.map((g, i) => {
      const some = kinds[i]!.get(key);
      if (!some) return null;
      const made = mark(some);
      const tip = groups.length > 1 ? `${g.label}: ${lower(made.tip)}` : made.tip;
      return { ...made, tip, records: recordsOf(groups.length > 1 ? `${key}, ${g.label}` : key, made.tip, some) };
    }),
  }));
}

/** A small chart for each group with enough to show, for charts that hold one group. Alone, it takes the whole width and its usual color. */
const PerGroup: FC<{ groups: Shown[]; children: (group: Shown, color: string | undefined) => ReactNode }> = ({ groups, children }) =>
  groups.length === 1 ? (
    children(groups[0]!, undefined)
  ) : (
    <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
      {groups
        .filter((g) => g.earners.length >= FEWEST)
        .map((g) => (
          <div key={g.color} className="min-w-0">
            <p className="text-muted-foreground mb-1 text-xs">
              <Key mark={<span className="size-2.5 rounded-sm" style={{ background: g.color }} />}>{g.label}</Key>
            </p>
            {children(g, g.color)}
          </div>
        ))}
    </div>
  );

const Prices: FC<{ groups: Shown[]; main: Shown }> = ({ groups, main }) => {
  const priced = (g: Shown) => g.all.filter((d) => d.price !== null && d.bedrooms !== null);
  const rows = kindRows(groups, priced, sizeOf, SIZES, (some) => spreadOf(some.map((d) => d.price!), 'asks', 'a night'));
  if (!rows.length) return <section id="prices" />;
  const sizes = kindsOf(priced(main), sizeOf, SIZES);
  const middleOf = (some: Listed[]) => quantile(some.map((d) => d.price!), 0.5);
  return (
    <Part
      id="prices"
      title="What do they charge?"
      info={<p>We ask Airbnb for the price of a stay at each listing, and divide it by the nights. A dwelling's price is the middle of those over the months that have begun, and over its listings if it has several. A listing that rents out several dwellings together counts an equal part for each.</p>}
      answer={
        <p>
          Bigger places ask more, but prices vary a lot within a size.{sizes.length > 1 && ` In ${main.name}, the middle one asks ${sizes.map((s) => `${money(middleOf(s.dwellings))} (${s.key.toLowerCase()})`).filter((_, i) => i === 0 || i === sizes.length - 1).join(' to ')}.`} Hosts set their own prices, and change them with the season and the day of the week.
        </p>
      }
    >
      <Chart title="Price for a night in a whole dwelling, by size" note="Before the cleaning fee, Airbnb's fee and room tax.">
        <Spreads format={(n) => money(n)} series={seriesOf(groups)} rows={rows} />
      </Chart>
    </Part>
  );
};

/** How a group's average dwelling spends its nights. */
const NIGHTS = [
  { name: 'Guests', color: ORANGE, of: bookedOf },
  { name: 'Open, but not booked', color: BLUE, of: (g: Shown) => offeredOf(g) - bookedOf(g) },
  { name: 'Closed by the host', color: GREY, of: (g: Shown) => 1 - offeredOf(g) },
];

/** Shares of each group's earners in bins, and the largest share, which ends every group's scale. */
function binShares(groups: Shown[], value: (d: Listed) => number, bins: Parameters<typeof binned>[2]) {
  const sharesOf = ({ earners }: Shown) => binned(earners, value, bins).map(({ at, items }) => ({ at, items, share: earners.length ? items.length / earners.length : 0 }));
  return { sharesOf, max: Math.max(...groups.filter((g) => g.earners.length >= FEWEST).flatMap((g) => sharesOf(g).map((b) => b.share))) };
}

const Occupancy: FC<{ groups: Shown[]; main: Shown; others: Shown[] }> = ({ groups, main, others }) => {
  const half = main.earners.filter((d) => d.booked! >= 0.5).length;
  const { sharesOf, max } = binShares(groups, (d) => d.booked!, { from: 0, step: 0.1, bins: 10 });
  const mostBooked = Math.max(...[main, ...others].flatMap((g) => g.months.map((m) => m.booked / m.nights)), 0.01);
  const few = (g: Shown) => g.earners.length < FEWEST;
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
          In {main.name}, the average dwelling has guests on {pct1(bookedOf(main))} of nights.{compared(others, others.map((g) => pct1(bookedOf(g))))} Many hosts open only some nights: of those open or booked in {main.name}, {pct1(bookedOf(main) / offeredOf(main))} have guests. {pct1(half / main.earners.length)} of dwellings there have guests on at least half of all nights.
        </p>
      }
    >
      <Chart title="How the average dwelling spends its nights" note={<Covered />}>
        {groups.length === 1 ? (
          <Split parts={NIGHTS.map(({ name, color, of }) => ({ name, color, share: of(main) }))} />
        ) : (
          <Bars
            series={seriesOf(groups)}
            rows={NIGHTS.map(({ name, of }) => ({ key: name, name, marks: groups.map((g) => (few(g) ? null : { value: of(g), text: pct1(of(g)), tip: `${g.label}: ${pct1(of(g))} of nights.` })) }))}
          />
        )}
      </Chart>
      <Chart title="Share of dwellings, by how many of their nights are booked">
        <PerGroup groups={groups}>
          {(g, color) => (
            <Columns
              name={`${g.label}: share of dwellings, by how many of their nights are booked`}
              format={pct1}
              max={max}
              columns={sharesOf(g).map(({ at, items, share }) => ({ key: at, value: share, label: pct1(at), title: `${pct1(at)} to ${pct1(at + 0.1)} of nights`, lines: `${dwellingCount(items.length)}, ${pct1(share)} of them, had guests that often.`, dwellings: items, color }))}
            />
          )}
        </PerGroup>
      </Chart>
      <Chart title="Share of nights booked, by month" note="Pale months are not over, and hold only the bookings made so far.">
        <PerGroup groups={groups}>
          {(g, color) => (
            <Columns
              name={`${g.label}: share of nights booked, by month`}
              format={pct1}
              max={mostBooked}
              columns={g.months.map((m) => ({
                key: m.month,
                value: m.booked / m.nights,
                label: monthLabel(m.month),
                title: monthName(m.month),
                lines: `${pct1(m.booked / m.nights)} of nights ${m.finished ? 'had guests' : 'are booked so far'}.`,
                faint: !m.finished,
                color: color ?? ORANGE,
              }))}
            />
          )}
        </PerGroup>
      </Chart>
    </Part>
  );
};

const STEP = 500;
const BINS = 17;

const Distribution: FC<{ groups: Shown[]; main: Shown; others: Shown[] }> = ({ groups, main, others }) => {
  const { earners } = main;
  const { sharesOf, max } = binShares(groups, (d) => d.monthly!, { from: 0, step: STEP, bins: BINS });
  const amounts = earners.map((d) => d.revenue);
  const nothing = earners.filter((d) => d.monthly! < 100);
  const each = (amount: number, month: Month) => amount / month.dwellings;
  const isAlone = groups.length === 1;
  const mostEach = Math.max(...[main, ...others].flatMap((g) => g.months.map((m) => each(m.finished ? m.high : m.revenue, m))), 1);
  return (
    <Part
      id="spread"
      title="How much do they earn?"
      info={<p>A dwelling listed twice counts once, with its listing that earned most, since both share the same nights. Rooms in one dwelling add up. A listing of several dwellings counts an equal part for each.</p>}
      answer={
        <p>
          It varies widely. In {main.name}, the tenth of dwellings that earn most take {pct1(topShare(amounts, 0.1))} of all the money, and the lower half take {pct1(1 - topShare(amounts, 0.5))}. {dwellingCount(nothing.length)}, or {pct1(nothing.length / earners.length)}, earned under $100 a month, mostly because
          they were closed or had no guests.
        </p>
      }
    >
      <Chart title="Share of dwellings, by what they earn in a month">
        <PerGroup groups={groups}>
          {(g, color) => (
            <Columns
              name={`${g.label}: share of dwellings, by what they earn in a month`}
              format={pct1}
              max={max}
              columns={sharesOf(g).map(({ at, items, share }, i) => ({
                key: at,
                value: share,
                label: i === BINS - 1 ? `$${at / 1000}k+` : i % 4 === 0 ? (at === 0 ? '$0' : `$${at / 1000}k`) : undefined,
                title: i === BINS - 1 ? `${money(at)} or more a month` : `${money(at)} to ${money(at + STEP)} a month`,
                lines: `${dwellingCount(items.length)}, ${pct1(share)} of them.`,
                dwellings: items,
                color,
              }))}
            />
          )}
        </PerGroup>
      </Chart>
      <Chart title={isAlone ? 'What they all earn together, by month' : 'What the average dwelling earns, by month'} note={MONEY_MONTHS_NOTE}>
        <PerGroup groups={groups}>{(g, color) => <MoneyMonths name={`${g.label}: earnings by month`} months={g.months} of={isAlone ? undefined : each} max={isAlone ? undefined : mostEach} color={color} />}</PerGroup>
      </Chart>
    </Part>
  );
};

/** `dwellings` are all the listed ones, so that a change of groups does not estimate their rents again. */
const Rent: FC<{ dwellings: Listed[]; groups: Shown[]; main: Shown; others: Shown[] }> = ({ dwellings, groups, main, others }) => {
  const [cost, setCost] = useState(30);
  const { rents, error } = useRents(dwellings);
  const rentOf = (d: Listed) => rents!.get(d.id)!;
  const kept = (d: Listed) => d.monthly! * (1 - cost / 100);
  const isAhead = (d: Listed) => kept(d) > rentOf(d);
  const rented = (g: Shown) => (rents ? g.earners.filter((d) => rents.has(d.id)) : []);
  const aheadOf = (g: Shown) => (rented(g).length >= FEWEST ? pct1(rented(g).filter(isAhead).length / rented(g).length) : null);
  const ahead = aheadOf(main);
  const hasAny = groups.some((g) => rented(g).length >= FEWEST);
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
        ahead ? (
          <p>
            If running one takes {cost}% of what guests pay, <b className="text-foreground font-medium">{ahead}</b> of dwellings in {main.name} kept more than their estimated long-term rent.{compared(others, others.map(aheadOf))} <Covered />
          </p>
        ) : (
          <p>{error ?? (rents ? 'Too few dwellings there to say.' : 'Estimating rents…')}</p>
        )
      }
    >
      {hasAny && (
        <>
          <div className="max-w-sm">
            <Slider label="Extra cost of running it, as a share of what guests pay" value={cost} min={0} max={60} unit="%" onChange={setCost} />
          </div>
          {groups.length === 1 ? (
            <Chart title="What owners keep in a month after those costs, against long-term rent" note="Both sides are estimates. The rents are rough for any one dwelling, and better for a group.">
              <Spreads
                format={(n) => money(n)}
                series={['What owners keep', 'Long-term rent']}
                rows={kindsOf(rented(main), sizeOf, SIZES).map((s) => ({
                  key: s.key,
                  name: s.key,
                  dwellings: s.dwellings,
                  marks: [spreadOf(s.dwellings.map(kept), 'keeps', 'a month'), spreadOf(s.dwellings.map(rentOf), 'would rent for', 'a month')],
                }))}
              />
            </Chart>
          ) : (
            <Chart title="How much more the middle owner keeps in a month, after those costs, than the middle long-term rent" note="Below zero, long-term rent is more. Both sides are estimates. The rents are rough for any one dwelling, and better for a group.">
              <Bars
                series={seriesOf(groups)}
                counted="dwellings"
                rows={kindRows(groups, rented, sizeOf, SIZES, (some) => {
                  const [keeps, rent] = [quantile(some.map(kept), 0.5), quantile(some.map(rentOf), 0.5)];
                  const value = keeps - rent;
                  return { value, text: `${value < 0 ? '−' : '+'}${money(Math.abs(value))}`, count: some.length, tip: `The middle one of ${dwellingCount(some.length)} keeps ${money(keeps)} a month, and the middle rent is ${money(rent)}.` };
                })}
              />
            </Chart>
          )}
          <Chart title="Share of dwellings that keep more than long-term rent">
            <Bars
              max={1}
              counted="dwellings"
              series={seriesOf(groups)}
              rows={kindRows(groups, rented, sizeOf, SIZES, (some) => {
                const n = some.filter(isAhead).length;
                return { value: n / some.length, text: pct1(n / some.length), count: some.length, tip: `Of ${dwellingCount(some.length)}, ${int(n)} keep more than their estimated long-term rent.` };
              })}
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

const Who: FC<{ groups: Shown[]; main: Shown }> = ({ groups, main }) => {
  const [by, setBy] = useState('size');
  const way = WAYS.find((w) => w.value === by)!;
  const at = groups.indexOf(main);
  const rows = useMemo(() => {
    const all = kindRows(groups, (g) => g.earners, way.of, way.order, (some) => spreadOf(monthlyOf(some), 'earns', 'a month'));
    return way.order ? all : all.sort((a, b) => (b.marks[at]?.middle ?? -1) - (a.marks[at]?.middle ?? -1));
  }, [groups, way, at]);
  const sorted = rows.flatMap((r) => (r.marks[at] ? [{ name: r.name, middle: r.marks[at].middle }] : [])).sort((a, b) => b.middle - a.middle);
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
            Sorted this way, in {main.name} the middle dwelling earns most under “{first.name}” ({money(first.middle)} a month) and least under “{last.name}” ({money(last.middle)}). Within any group, dwellings differ a lot.
          </p>
        )
      }
    >
      <Chart title="What dwellings earn in a month" note={<Covered />}>
        <div className="mb-4 text-sm">
          <Select label="Compare by" value={by} options={WAYS.map(({ value, label }) => ({ value, label }))} onChange={setBy} />
        </div>
        <Spreads rows={rows} series={seriesOf(groups)} format={(n) => money(n)} />
      </Chart>
      <p className="text-muted-foreground text-xs">Point at a row's figures, or tap them, to see its dwellings.</p>
    </Part>
  );
};
