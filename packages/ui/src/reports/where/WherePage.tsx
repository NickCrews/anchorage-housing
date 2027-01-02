import { Link } from '@tanstack/react-router';
import { useMemo, useState, type FC } from 'react';

import { boundsOf } from '@anchorage-housing/registration-problems/places';
import { ABOUT_SHARE } from '../../coverage/evidence';
import { Segmented } from '../../components/ui';
import { Estimated } from '../../estimates/Estimated';
import { int, pct1 } from '../../format';
import { MethodLink } from '../../methods/MethodLink';
import { ALL, FEWEST } from '../../owners/figures';
import { DwellingTip } from '../../owners/Tips';
import { REGISTRATIONS_SQL, TYPE_DWELLINGS_SQL, weekdaysSql } from '../../queries/dwellings';
import { useQuery } from '../../records/sql';
import { useRoomStore } from '../../store';
import { LayerMap } from '../../workspace/LayerMap';
import type { MapLayer } from '../../workspace/layerStyle';
import { RECORD_SOURCES } from '../../workspace/sources';
import { fixedView } from '../../workspace/view';
import { AreaPicker, picksIn } from '../AreaPicker';
import { areaOf, namesOf, searchOf, type Areas, type GroupsSearch } from '../areas';
import { beside, compared, rankOf, ranked } from '../cells';
import { Bars, type BarRow } from '../charts';
import { GREY } from '../colors';
import { inAreas, kindShares, kindsIn, narrowed, type Group, type KindIn } from '../compare';
import { Bins } from '../EachArea';
import { kindsOf, sizeOf, SIZES, total, type Listed, type Listings } from '../dwellings';
import { useDwellings, useListedAreas } from '../useDwellings';
import { dwellingCount } from '../lists';
import { Covered } from '../Covered';
import { EARNINGS_REPORT_PAGE, WHERE_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';
import { NeighborhoodTip, ParcelTip } from '../Terms';

const SECTIONS = [
  { id: 'neighborhoods', name: 'Neighborhoods' },
  { id: 'buildings', name: 'Buildings' },
  { id: 'sizes', name: 'Sizes' },
  { id: 'use', name: 'Use' },
  { id: 'nights', name: 'Nights' },
  { id: 'started', name: 'Started' },
];

/** The share with one decimal, for shares of a few percent. */
const pct = (share: number) => `${(100 * share).toFixed(1)}%`;

/** Where the listed dwellings are, what kind of dwellings they are, and when they are used. */
export const WherePage: FC<{ search: GroupsSearch }> = ({ search }) => {
  const { data, error } = useDwellings();
  const { areas, councils } = useListedAreas(search, data);
  return (
    <Report
      title="Where are short-term rentals?"
      intro={
        <>
          The <DwellingTip /> on Airbnb in the Municipality of Anchorage: which <NeighborhoodTip /> and buildings they are in, how much of the year they are rented to visitors, on which nights guests come, and when they started.
        </>
      }
      sections={SECTIONS}
      controls={<AreaPicker page={WHERE_REPORT_PAGE} picks={picksIn(areas)} councils={councils} />}
      error={error}
    >
      {data && <Figures data={data} areas={areas} />}
    </Report>
  );
};

/** The dwellings listed in each area, and how many dwellings there are in all. */
interface Props {
  groups: Group<Listed>[];
  stocks: number[];
  areas: Areas;
}

/** What `of` makes of each area compared, leaving out those with too few dwellings. */
const theirs = (groups: Group<Listed>[], of: (items: Listed[], index: number) => string): (string | null)[] => groups.slice(1).map(({ items }, i) => (items.length > 0 ? of(items, i + 1) : null));

const Figures: FC<{ data: Listings; areas: Areas }> = ({ data, areas }) => {
  const { dwellings, owners } = data;
  const { here, others } = areas;
  const groups = useMemo(() => inAreas(dwellings, (d) => d.council, areas), [dwellings, areas]);
  const stocks = useMemo(() => [here, ...others].map((area) => total([...owners.stock].filter(([council]) => area.has(council)), ([, n]) => n)), [owners, here, others]);
  const councils = useMemo(() => kindsOf(dwellings, (d) => d.council), [dwellings]);
  const half = councils.findIndex((_, i) => total(councils.slice(0, i + 1), (c) => c.dwellings.length) >= dwellings.length / 2) + 1;
  const [registered] = useQuery(REGISTRATIONS_SQL).previous;
  const mine = groups[0]!.items;
  const listings = useMemo(() => new Set(mine.flatMap((d) => d.listings)).size, [mine]);
  const wholeOf = (some: Listed[]) => pct1(some.filter((d) => d.isWhole).length / some.length);
  if (mine.length === 0) return <p className="mt-8">Fewer than {FEWEST} dwellings are listed in {here.name}, too few to show.</p>;
  return (
    <>
      <Stats>
        <Stat value={int(mine.length)} label="dwellings listed on Airbnb" note={beside(others, theirs(groups, (some) => int(some.length))) ?? `with ${int(listings)} listings`} />
        <Stat value={pct(mine.length / stocks[0]!)} label={`of all dwellings in ${here.name}`} note={beside(others, theirs(groups, (some, i) => pct(some.length / stocks[i]!))) ?? `1 in ${int(stocks[0]! / mine.length)}`} />
        {here.id === ALL ? (
          <Stat value={int(half)} label="neighborhoods hold half of them" note={`of ${owners.stock.size - (owners.stock.has(null) ? 1 : 0)} community councils`} />
        ) : (
          <Stat value={pct1(mine.length / dwellings.length)} label="of the Muni's listed dwellings are here" />
        )}
        <Stat value={wholeOf(mine)} label="are listed whole" note={beside(others, theirs(groups, wholeOf)) ?? 'The rest only by the room'} />
      </Stats>
      <p className="text-muted-foreground mt-6 max-w-3xl text-sm leading-relaxed">
        This covers Airbnb alone. By a rough estimate, Airbnb has {ABOUT_SHARE} of the listings on Airbnb or Vrbo, so there are more short-term rentals than these: see <MethodLink method="coverage">what we miss</MethodLink>. Hotels, inns, RVs, tents and the like are not dwellings, so they are left out.
        {registered && (
          <>
            {' '}
            Of the Muni's {int(Number(registered.active))} active short-term rental registrations, {int(Number(registered.elsewhere))} are on no Airbnb listing. Those may be rented on another site, listed without their number, or not rented now.
          </>
        )}
      </p>
      <Neighborhoods data={data} councils={councils} groups={groups} areas={areas} />
      <Buildings groups={groups} stocks={stocks} areas={areas} />
      <Sizes groups={groups} areas={areas} />
      <Use dwellings={dwellings} councils={councils} groups={groups} areas={areas} />
      <Nights groups={groups} areas={areas} />
      <Started groups={groups} areas={areas} />
    </>
  );
};

const LAYER: MapLayer = {
  view: fixedView({ ...RECORD_SOURCES.dwelling, table: '(SELECT * FROM records_dwellings WHERE id IN (SELECT dwelling_id FROM who_listings))' }, 'true'),
  style: { shape: 'points', color: [28, 98, 179], colorBy: null, size: 3.5, opacity: 0.75 },
};
const LAYERS = [LAYER];

type Kinds = { key: string; dwellings: Listed[] }[];

const Neighborhoods: FC<{ data: Listings; councils: Kinds; groups: Group<Listed>[]; areas: Areas }> = ({ data: { dwellings, owners }, councils, groups, areas: { here, others } }) => {
  const stock = total([...owners.stock.values()], (n) => n);
  const [by, setBy] = useState<'share' | 'count'>('share');
  const shareOf = (c: Kinds[number]) => c.dwellings.length / (owners.stock.get(c.key) ?? Infinity);
  const whole: BarRow = { key: ALL, name: 'Whole Muni', color: GREY, marks: [{ value: dwellings.length / stock, text: pct(dwellings.length / stock), tip: `${int(dwellings.length)} of the Muni's ${int(stock)} dwellings are listed on Airbnb.` }] };
  const rows = councils.map((c): BarRow => {
    const share = shareOf(c);
    return {
      key: c.key,
      name: c.key,
      isPicked: [here, ...others].some((a) => a.id === c.key),
      marks: [
        {
          value: by === 'share' ? share : c.dwellings.length,
          text: by === 'share' ? pct(share) : int(c.dwellings.length),
          note: by === 'share' ? dwellingCount(c.dwellings.length) : `${pct(share)} of dwellings there`,
          tip: `${int(c.dwellings.length)} of the ${int(owners.stock.get(c.key))} dwellings in ${c.key}, or ${pct(share)}, are listed on Airbnb.`,
        },
      ],
      dwellings: c.dwellings,
    };
  });
  const mine = groups[0]!.items;
  const fit = useMemo(() => boundsOf(mine.flatMap(({ lng, lat }) => (lng === null || lat === null ? [] : [{ lng, lat }])), here.id === ALL ? 1000 : 300), [mine, here]);
  const byShare = councils.toSorted((a, b) => shareOf(b) - shareOf(a));
  const densest = byShare.slice(0, 3);
  const place = byShare.findIndex((c) => c.key === here.id);
  return (
    <Part
      id="neighborhoods"
      title="Which neighborhoods are they in?"
      info={
        <>
          <p>We compare the listed dwellings with every dwelling the Muni counts on the parcels there.</p>
          <p>Neighborhoods with fewer than {FEWEST} listed dwellings are not shown. A few listings can't be placed at an address or a neighborhood, and are only in the totals.</p>
          <p>Several dwellings in one building are drawn side by side on the map.</p>
        </>
      }
      answer={
        <p>
          The share is highest in{' '}
          {densest.map((c, i) => (
            <span key={c.key}>
              {i > 0 && (i === densest.length - 1 ? ' and ' : ', ')}
              {c.key} ({pct(shareOf(c))})
            </span>
          ))}
          , against {pct(dwellings.length / stock)} in {areaOf(ALL).name}.{place >= 0 && ` ${here.label}, at ${pct(shareOf(byShare[place]!))}, is ${rankOf(place, byShare.length)}.`}
        </p>
      }
    >
      <div className="relative h-[28rem] overflow-hidden rounded-lg border">
        <LayerMap layers={LAYERS} legend={false} fit={fit} />
      </div>
      <Chart title={by === 'share' ? 'Listed dwellings, as a share of all dwellings in the neighborhood' : 'Listed dwellings in each neighborhood'}>
        <div className="mb-3 text-sm">
          <Segmented
            value={by}
            options={[
              { value: 'share', label: 'Share of dwellings' },
              { value: 'count', label: 'Number' },
            ]}
            onChange={setBy}
          />
        </div>
        <Bars rows={ranked(by === 'share' ? [...rows, whole] : rows)} />
      </Chart>
    </Part>
  );
};

/** How many listed dwellings share a parcel, in the order shown. */
const TOGETHER = ['Alone', '2', '3 or 4', '5 to 9', '10 or more'];
const togetherOf = (n: number) => (n === 1 ? TOGETHER[0]! : n === 2 ? TOGETHER[1]! : n < 5 ? TOGETHER[2]! : n < 10 ? TOGETHER[3]! : TOGETHER[4]!);

const Buildings: FC<Props> = ({ groups, stocks, areas }) => {
  const { here, others } = areas;
  const all = useQuery(TYPE_DWELLINGS_SQL).previous;
  const { types, placed, together } = useMemo(() => {
    const onParcel = new Map<string, number>();
    for (const parcel of new Map(groups.flatMap((g) => g.items.map((d) => [d.id, d.parcel]))).values()) if (parcel) onParcel.set(parcel, (onParcel.get(parcel) ?? 0) + 1);
    const placed = narrowed(groups, (d) => d.parcel !== null);
    return { types: kindsIn(groups, (d) => d.type), placed, together: kindsIn(placed, (d) => togetherOf(onParcel.get(d.parcel!)!), TOGETHER) };
  }, [groups]);
  const stockOf = (type: string, i: number) => total(all.filter((r) => r.type === type && [here, ...others][i]!.has(r.council as string | null)), (r) => Number(r.dwellings));
  /** The share of an area's dwellings of a type that are listed. None where few are. */
  const shareOf = (t: KindIn<Listed>, i: number) => (t.sets[i]!.length >= FEWEST ? t.sets[i]!.length / stockOf(t.key, i) : null);
  const byShare = types.toSorted((a, b) => (shareOf(b, 0) ?? -1) - (shareOf(a, 0) ?? -1));
  const [most, first] = [types[0], byShare[0]];
  const highest = first && shareOf(first, 0);
  return (
    <Part
      id="buildings"
      title="What kinds of buildings are they in?"
      info={
        <p>
          The type comes from what the Muni says the parcel is used for. A condo is a way of owning, so it can be a flat, a townhouse or a detached house. Dwellings on parcels with another use, such as a shop with a flat above it, are left out here. So is a type with fewer than {FEWEST} listed dwellings in an area.
        </p>
      }
      answer={
        most &&
        first &&
        highest && (
          <p>
            In {here.name}, the largest number, {int(most.sets[0]!.length)}, are {PLURAL[most.key] ?? most.key}. The type most often used this way is {PLURAL[first.key] ?? first.key}: {pct(highest)} of them are listed.
            {compared(others, others.map((_, i) => {
              const share = shareOf(first, i + 1);
              return share === null ? null : pct(share);
            }))}
          </p>
        )
      }
    >
      {all.length > 0 && (
        <Chart title="Listed dwellings, as a share of all dwellings of the type">
          <Bars
            series={namesOf(areas)}
            rows={[
              { key: ALL, name: 'All types', color: GREY, marks: groups.map(({ area, items }, i) => (items.length === 0 ? null : { value: items.length / stocks[i]!, text: pct(items.length / stocks[i]!), tip: `${int(items.length)} of the ${int(stocks[i])} dwellings in ${area.name} are listed on Airbnb.` })) },
              ...byShare.map((t) => ({
                key: t.key,
                name: t.key,
                marks: groups.map(({ area }, i) => {
                  const share = shareOf(t, i);
                  return share === null ? null : { value: share, text: pct(share), note: dwellingCount(t.sets[i]!.length), tip: `${int(t.sets[i]!.length)} of the ${int(stockOf(t.key, i))} dwellings of this type in ${area.name} are listed on Airbnb.` };
                }),
                dwellings: t.sets[0],
              })),
            ]}
          />
        </Chart>
      )}
      <Chart title="Share of listed dwellings, by how many are listed on the same parcel" note={<>Each condo is a <ParcelTip /> of its own, so condos in one building count as alone.</>}>
        <Bars series={namesOf(areas)} rows={kindShares(placed, together, 'listed dwellings on a known parcel').map((row) => ({ ...row, name: row.key === TOGETHER[0] ? 'Only one on its parcel' : `${row.key} together` }))} />
      </Chart>
    </Part>
  );
};

const PLURAL: Record<string, string> = {
  'Single-family house': 'single-family houses',
  'House with ADU': 'houses with an accessory dwelling',
  Duplex: 'duplexes',
  Triplex: 'triplexes',
  Fourplex: 'fourplexes',
  Condo: 'condos',
  Apartment: 'apartments',
};

const Sizes: FC<Omit<Props, 'stocks'>> = ({ groups, areas }) => {
  const { here, others } = areas;
  const sizes = useMemo(() => kindsIn(groups, sizeOf, SIZES), [groups]);
  const small = (some: Listed[]) => pct1(some.filter((d) => SIZES.slice(0, 3).includes(sizeOf(d) ?? '')).length / some.length);
  return (
    <Part id="sizes" title="How big are they?" answer={<p>In {here.name}, {small(groups[0]!.items)} are listed whole with two bedrooms or fewer.{compared(others, theirs(groups, small))}</p>}>
      <Chart title="Share of listed dwellings, by bedrooms" note="Bedrooms are as the Airbnb listing states them. The Muni publishes no count of bedrooms, so we can't compare with all dwellings.">
        <Bars series={namesOf(areas)} rows={kindShares(groups, sizes, 'listed dwellings')} />
      </Chart>
    </Part>
  );
};

const isMainly = (d: Listed) => d.mainly === 'Yes';
const isJudged = (d: Listed) => d.mainly === 'Yes' || d.mainly === 'No';

const Use: FC<{ dwellings: Listed[]; councils: Kinds; groups: Group<Listed>[]; areas: Areas }> = ({ dwellings, councils, groups, areas: { here, others } }) => {
  const mainly = dwellings.filter(isMainly);
  const known = dwellings.filter(isJudged);
  const judged = useMemo(() => narrowed(groups, isJudged), [groups]);
  if (!known.length) return null;
  const mine = judged[0]!.items;
  const shareOf = (some: Listed[]) => pct1(some.filter(isMainly).length / some.length);
  const lived = mine.filter((d) => isMainly(d) && d.place === 'property');
  const rows = councils
    .map((c) => ({ ...c, known: c.dwellings.filter(isJudged), mainly: c.dwellings.filter(isMainly) }))
    .filter((c) => c.known.length >= FEWEST);
  return (
    <Part
      id="use"
      title="How much are they rented to visitors?"
      info={
        <>
          <p>
            Airbnb shows whether a night is open or closed, not why. <Estimated>We estimate</Estimated> which closed nights had guests. On the rest, the owner or a tenant may have been there, or nobody.
          </p>
          <p>
            We call a dwelling mainly a short-term rental if it had guests on at least a quarter of its nights and was booked or open on at least half. See <MethodLink method="booking">where this test comes from</MethodLink>.
          </p>
        </>
      }
      answer={
        <p>
          Some are rented all year and some only while their owner is away.{' '}
          {mine.length > 0 ? (
            <>
              Of the dwellings listed whole that we can judge in {here.name}, {int(mine.filter(isMainly).length)}, or {shareOf(mine)}, are <b className="text-foreground font-medium">mainly short-term rentals</b>: often open to visitors, and often booked.{compared(others, theirs(judged, shareOf))} The owner lives on the parcel of {int(lived.length)} of them, in that dwelling or beside it.
            </>
          ) : (
            `We can judge too few in ${here.name} to say how many.`
          )}{' '}
          <Link className="text-foreground underline" to={EARNINGS_REPORT_PAGE} search={searchOf(picksIn({ here, others }))}>
            How much do short-term rentals earn?
          </Link>{' '}
          shows how often they are booked.
        </p>
      }
    >
      <Chart title="Mainly short-term rentals, as a share of the dwellings listed whole in each neighborhood" note={<Covered />}>
        <Bars
          max={1}
          counted="dwellings"
          rows={ranked([
            { key: ALL, name: 'Whole Muni', color: GREY, marks: [{ value: mainly.length / known.length, text: pct1(mainly.length / known.length), count: known.length, tip: `In the whole Muni, ${int(mainly.length)} of ${int(known.length)} dwellings listed whole are mainly short-term rentals.` }] },
            ...rows.map((c) => ({
              key: c.key,
              name: c.key,
              isPicked: [here, ...others].some((a) => a.id === c.key),
              marks: [
                {
                  value: c.mainly.length / c.known.length,
                  text: pct1(c.mainly.length / c.known.length),
                  count: c.known.length,
                  tip: `In ${c.key}, ${int(c.mainly.length)} of ${int(c.known.length)} dwellings listed whole are mainly short-term rentals.`,
                },
              ],
              dwellings: c.mainly,
            })),
          ])}
        />
      </Chart>
    </Part>
  );
};

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const Nights: FC<Omit<Props, 'stocks'>> = ({ groups, areas }) => {
  const { here, others } = areas;
  const model = useRoomStore((s) => s.estimates.assumptions.model);
  const { previous } = useQuery(weekdaysSql(model));
  if (!previous.length) return null;
  const shares = groups.map(({ area, items }) =>
    items.length === 0
      ? null
      : DAYS.map((_, weekday) => {
          const rows = previous.filter((r) => area.has(r.council as string | null) && Number(r.weekday) === weekday);
          return total(rows, (r) => Number(r.booked)) / total(rows, (r) => Number(r.nights));
        }),
  );
  /** How much likelier a guest is on a Friday or Saturday night than on another. */
  const weekend = (days: number[]) => (days[5]! + days[6]!) / 2 / (total(days.slice(0, 5), (n) => n) / 5) - 1;
  const likelier = (days: number[]) => `${pct1(Math.abs(weekend(days)))} ${weekend(days) < 0 ? 'less likely' : 'likelier'}`;
  return (
    <Part
      id="nights"
      title="Which nights do guests come?"
      info={<p>A night belongs to the evening it starts, so Friday is the night from Friday to Saturday. A dwelling with two listings counts for each. Bookings are <Estimated>estimates</Estimated>.</p>}
      answer={
        <p>
          In {here.name}, a Friday or Saturday night is {likelier(shares[0]!)} to be booked than another night.{compared(others, shares.slice(1).map((days) => days && likelier(days)))}
        </p>
      }
    >
      <Chart title="Share of nights with guests, by day of the week" note="Over all past nights on record.">
        <Bars
          series={namesOf(areas)}
          rows={DAYS.map((day, d) => ({
            key: day,
            name: day,
            marks: groups.map(({ area }, i) => {
              const share = shares[i]?.[d];
              return share === undefined ? null : { value: share, text: pct1(share), tip: `In ${area.name}, ${pct1(share)} of listed nights had guests.` };
            }),
          }))}
        />
      </Chart>
    </Part>
  );
};

const yearOf = (d: Listed) => new Date(d.started!).getUTCFullYear();

const Started: FC<Omit<Props, 'stocks'>> = ({ groups, areas: { here, others } }) => {
  const reviewed = useMemo(() => narrowed(groups, (d) => d.started !== null), [groups]);
  const years = reviewed.flatMap((g) => g.items.map(yearOf));
  const mine = reviewed[0]!.items;
  if (!mine.length) return null;
  const from = Math.min(...years);
  const last = Math.max(...years);
  const recent = (some: Listed[]) => pct1(some.filter((d) => yearOf(d) >= last - 4).length / some.length);
  return (
    <Part
      id="started"
      title="When did they start?"
      info={
        <>
          <p>The year is that of the first guest review on any of a dwelling's listings. A dwelling whose host deleted a listing and made a new one looks newer than it is.</p>
          <p>
            These are only the dwellings still listed. Many that started earlier have stopped since, so this does not show how many there were in a past year, or whether the number is growing.
          </p>
        </>
      }
      answer={
        <p>
          Of the {int(mine.length)} dwellings listed today in {here.name} with a review, {recent(mine)} got their first in {last - 4} or later.{compared(others, theirs(reviewed, recent))}
        </p>
      }
    >
      <Chart title={others.length === 0 ? 'Dwellings listed today, by the year of their first guest review' : 'Share of dwellings listed today, by the year of their first guest review'}>
        <Bins name="Dwellings by the year of their first review" groups={reviewed} value={yearOf} bins={{ from, step: 1, bins: last - from + 1 }} label={(at, i) => (others.length === 0 || i % 2 === 0 ? `’${String(at).slice(2)}` : undefined)} title={(at) => String(at)} says="listed today had their first review that year" />
      </Chart>
    </Part>
  );
};
