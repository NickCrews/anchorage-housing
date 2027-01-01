import { offerRowsSql, type OfferRow } from '@anchorage-housing/price-model/rows';
import { Link } from '@tanstack/react-router';
import { useMemo, useState, type FC } from 'react';

import { Segmented } from '../../components/ui';
import { int, money } from '../../format';
import { useRows } from '../../lib/query';
import { ALL, FEWEST, LARGE_AREAS } from '../../owners/figures';
import { DwellingTip } from '../../owners/Tips';
import type { Query } from '../../queries/database';
import type { Bounds } from '../../queries/filters';
import { COUNCIL_STOCK_SQL, STOCK_CELLS_SQL, typeValuesSql, VACANT_SQL, type CouncilStock, type StockCell, type TypeValue, type Vacant } from '../../queries/stock';
import { useQuery } from '../../records/sql';
import { DWELLING_TYPE } from '../../records/values';
import { LayerMap } from '../../workspace/LayerMap';
import type { MapLayer } from '../../workspace/layerStyle';
import { css, valueColor } from '../../workspace/palette';
import { RECORD_SOURCES } from '../../workspace/sources';
import { fixedView } from '../../workspace/view';
import { AreaPicker, useAreas, useStock } from '../AreaPicker';
import type { Area, Areas, AreaSearch } from '../areas';
import { cellsIn, compared, councilsOf, rankOf, sameIn, share, shareRows } from '../cells';
import { Bars, Key, Spreads, type SpreadRow } from '../charts';
import { quantile, SIZES, spread, total } from '../dwellings';
import { HOUSING_REPORT_PAGE, RENT_REPORT_PAGE, TAX_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';
import { AppraisedTip, MiddleTip, NeighborhoodTip, ParcelTip } from '../Terms';
import { adsOf, type Ad } from '../rent/figures';

const SECTIONS = [
  { id: 'kinds', name: 'Kinds' },
  { id: 'age', name: 'Age' },
  { id: 'value', name: 'Value' },
  { id: 'rent', name: 'Rent' },
  { id: 'land', name: 'Vacant land' },
  { id: 'neighborhoods', name: 'Neighborhoods' },
];

const count = (c: StockCell) => c.dwellings;
const NO_CELLS: StockCell[] = [];

/** What housing there is, whoever lives in it. */
export const HousingPage: FC<{ search: AreaSearch }> = ({ search }) => {
  const { rows: cells, error } = useStock(STOCK_CELLS_SQL);
  const councils = useMemo(() => councilsOf(cells.length ? cells : NO_CELLS, count), [cells]);
  const areas = useAreas(search, councils);
  return (
    <Report
      title="What housing is there?"
      intro={
        <>
          All the <DwellingTip /> in the Municipality of Anchorage, whether rented, owned or empty: what kinds there are, how old they are, what they are worth, what they rent for, and how much land is still empty. Pick one of the <NeighborhoodTip /> to see only that, next to the rest of the Muni or any other.
        </>
      }
      sections={SECTIONS}
      loading="Counting every dwelling"
      controls={<AreaPicker page={HOUSING_REPORT_PAGE} areas={areas} councils={councils} />}
      error={error}
    >
      {cells.length > 0 && <Figures cells={cells} areas={areas} />}
    </Report>
  );
};

const Figures: FC<{ cells: StockCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { mine, theirs } = cellsIn(cells, areas);
  const all = total(mine, count);
  const detached = (some: StockCell[]) => total(some.filter((c) => c.type === HOUSE), count) / total(some, count);
  const old = (some: StockCell[]) => total(some.filter((c) => c.decade !== null && c.decade < 1990), count) / total(some.filter((c) => c.decade !== null), count);
  const { here, there } = areas;
  const values = useStock(typeValuesSql(here.where)).rows;
  const theirValues = useStock(there && typeValuesSql(there.where)).rows;
  const house = values.find((v) => v.type === HOUSE);
  return (
    <>
      <Stats>
        <Stat value={int(all)} label={`dwellings in ${here.name}`} note={here.id === ALL ? undefined : `${share(all / total(cells, count))} of the Muni's`} />
        <Stat value={share(detached(mine))} label="of dwellings are single-family houses" note={there && theirs ? `${share(detached(theirs))} in ${there.name}` : undefined} />
        <Stat value={share(old(mine))} label="of dwellings were built before 1990" note={there && theirs ? `${share(old(theirs))} in ${there.name}` : undefined} />
        {house && house.parcels >= FEWEST && <Stat value={money(house.value, true)} label={<><AppraisedTip word="appraised value" /> of the <MiddleTip /> single-family house</>} />}
      </Stats>
      <Kinds cells={cells} areas={areas} />
      <Age cells={cells} areas={areas} />
      <Value values={values} theirs={there ? theirValues : []} areas={areas} />
      <Rent areas={areas} />
      <Land areas={areas} dwellings={all} />
      <Neighborhoods areas={areas} />
    </>
  );
};

const HOUSE = 'Single-family house';
const OTHER = 'Other';
const ABOUT: Record<string, string> = {
  Condo: 'A dwelling owned on its own in a building or group that the owners share. It can be a flat, a townhouse or a detached house.',
  Apartment: 'A dwelling in a building of five or more that has one owner.',
  Duplex: 'A building with two dwellings and one owner.',
  Triplex: 'A building with three dwellings and one owner.',
  Fourplex: 'A building with four dwellings and one owner.',
  'House with ADU': 'A house with a second, smaller dwelling on the same lot, such as a basement apartment or a cottage. ADU is short for accessory dwelling unit.',
};
const TYPES = [...DWELLING_TYPE.values!.map((key) => ({ key, name: key, about: ABOUT[key] })), { key: OTHER, name: 'On other land', about: 'The Muni records the land as something other than a type of dwelling, such as a shop with a flat above it.' }];

const TOGETHER = [
  { key: '1', name: 'One, on its own parcel' },
  { key: '2', name: '2 to 4 on a parcel' },
  { key: '5', name: '5 to 19 on a parcel' },
  { key: '20', name: '20 or more on a parcel' },
];

/** The part of a map most of an area's dwellings are in. A few far from the rest of a neighborhood don't stretch it. */
const boundsSql = ({ id, where }: Area): Query<Bounds> => {
  const left = LARGE_AREAS.some((a) => a.id === id) ? 0.001 : 0.02;
  return `
  SELECT quantile_cont(lng, ${left}) - 0.004 AS west, quantile_cont(lat, ${left}) - 0.002 AS south, quantile_cont(lng, ${1 - left}) + 0.004 AS east, quantile_cont(lat, ${1 - left}) + 0.002 AS north
  FROM (SELECT community_council AS council, lng, lat FROM records_dwellings WHERE lng IS NOT NULL) WHERE ${where}`;
};

const MAP: MapLayer[] = [
  { view: fixedView({ ...RECORD_SOURCES.dwelling, table: `(SELECT * FROM records_dwellings WHERE dwelling_type IS NOT NULL) AS dwellings` }, 'true'), style: { shape: 'points', colorBy: 'dwelling_type', color: [28, 98, 179], size: 2.5, opacity: 0.75 } },
];

const Kinds: FC<{ cells: StockCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, there } = areas;
  const [fit] = useQuery(boundsSql(here)).previous as unknown as Bounds[];
  const types = shareRows(cells, areas, TYPES, (c) => ({ [c.type ?? OTHER]: c.dwellings }), { of: 'dwellings' });
  const together = shareRows(cells, areas, TOGETHER, (c) => ({ [c.together]: c.dwellings }), { of: 'dwellings' });
  const many = total(together.filter((t) => Number(t.key) >= 5), (t) => t.value);
  const ranked = types.toSorted((a, b) => b.value - a.value);
  const gap = types.filter((t) => t.other !== undefined).toSorted((a, b) => Math.abs(b.value - b.other!) - Math.abs(a.value - a.other!))[0];
  return (
    <Part
      id="kinds"
      title="What kinds of dwellings are there?"
      lead="When you picture a dwelling here, is it a house with a yard, a condo, or one of many apartments in a building?"
      info={
        <>
          <p>The kind comes from what the Muni says the parcel is used for. Most dwellings in townhouses are condos.</p>
          <p>The Muni counts the dwellings on each parcel for property tax. One built or divided without a permit may be missing. The Muni publishes neither the floor area nor the bedrooms of a dwelling, so we can't say how big they are.</p>
          <p>The neighborhoods are the Muni's community councils. Those with fewer than {FEWEST} dwellings can't be chosen, but count in the larger areas.</p>
        </>
      }
      answer={
        ranked[0] && (
          <p>
            In {here.name}, {ranked[0].text} of dwellings are {PLURAL[ranked[0].key]}
            {ranked[1] && ` and ${ranked[1].text} are ${PLURAL[ranked[1].key]}`}.
            {there && gap && ` It differs most from ${there.name} in the share that are ${PLURAL[gap.key]}: ${gap.text} of dwellings in ${here.name}, and ${share(gap.other!)} in ${there.name}.`}
            {many > 0 && ` In all, ${share(many)} of the dwellings in ${here.name} share their parcel with at least four others, as in an apartment building.`}
          </p>
        )
      }
    >
      <div>
        <div className="relative h-[28rem] overflow-hidden rounded-lg border">
          <LayerMap layers={MAP} legend={false} fit={fit ?? null} />
        </div>
        <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {DWELLING_TYPE.values!.map((type) => (
            <Key key={type} mark={<span className="size-2.5 rounded-full" style={{ background: css(valueColor({ kind: 'tag', ...DWELLING_TYPE }, type)) }} />}>
              {type}
            </Key>
          ))}
        </div>
      </div>
      <Chart title={`Share of the dwellings in ${here.name} that are of each kind`}>
        <Bars rows={types} other={sameIn(there)} />
      </Chart>
      <Chart title={`Share of the dwellings in ${here.name}, by how many are on the same parcel`} note={<>Each condo is a <ParcelTip /> of its own, so condos in one building count as one each.</>}>
        <Bars rows={together} other={sameIn(there)} />
      </Chart>
    </Part>
  );
};

const PLURAL: Record<string, string> = {
  [HOUSE]: 'single-family houses',
  'House with ADU': 'houses with an accessory dwelling',
  Duplex: 'in duplexes',
  Triplex: 'in triplexes',
  Fourplex: 'in fourplexes',
  Condo: 'condos',
  Apartment: 'apartments',
  'Mobile home': 'mobile homes',
  [OTHER]: 'on land with another main use',
};

const Age: FC<{ cells: StockCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, there } = areas;
  const last = Math.max(...cells.map((c) => c.decade ?? 0));
  const decades = Array.from({ length: (last - 1940) / 10 + 1 }, (_, i) => ({ key: String(1940 + 10 * i), name: i === 0 ? 'Before 1950' : `${1940 + 10 * i}s` }));
  const rows = shareRows(cells.filter((c) => c.decade !== null), areas, decades, (c) => ({ [String(c.decade)]: c.dwellings }), { of: 'dwellings' });
  const most = rows.toSorted((a, b) => b.value - a.value)[0];
  const recent = rows.filter((r) => Number(r.key) >= 2010);
  return (
    <Part
      id="age"
      title="When were they built?"
      lead="Did most of these dwellings go up in the boom years of the 1970s and 80s, or are people still building?"
      info={<p>The year is that of the oldest building on the parcel. A house rebuilt or much enlarged since keeps its first year. Dwellings whose year the Muni doesn't give are left out.</p>}
      answer={
        most && (
          <p>
            In {here.name}, {most.text} of dwellings were built {most.key === '1940' ? 'before 1950' : `in the ${most.name}, more than in any other decade`}. Another {share(total(recent, (r) => r.value))} were built in 2010 or later.
            {there && compared(there, share(total(recent, (r) => r.other ?? 0)))}
          </p>
        )
      }
    >
      <Chart title={`Share of the dwellings in ${here.name} that were built in each decade`}>
        <Bars rows={rows} other={sameIn(there)} />
      </Chart>
    </Part>
  );
};

const Value: FC<{ values: TypeValue[]; theirs: TypeValue[]; areas: Areas }> = ({ values, theirs, areas: { here, there } }) => {
  const order = (v: TypeValue) => DWELLING_TYPE.values!.indexOf(v.type);
  const shown = values.filter((v) => v.parcels >= FEWEST).sort((a, b) => order(a) - order(b));
  const rows = shown.map((v): SpreadRow => {
    const other = theirs.find((t) => t.type === v.type && t.parcels >= FEWEST)?.value;
    return {
      key: v.type,
      name: v.type,
      low: v.value_low,
      middle: v.value,
      high: v.value_high,
      count: v.parcels,
      other,
      text: money(v.value, true),
      tip: `The middle one in ${here.name} is appraised at ${money(v.value)} a dwelling, and the middle half are between ${money(v.value_low)} and ${money(v.value_high)}.${other ? ` The middle one in ${there!.name} is at ${money(other)}.` : ''}`,
    };
  });
  const house = shown.find((v) => v.type === HOUSE);
  const theirHouse = theirs.find((v) => v.type === HOUSE && v.parcels >= FEWEST);
  const condo = shown.find((v) => v.type === 'Condo');
  if (rows.length === 0) return null;
  return (
    <Part
      id="value"
      title="What are they worth?"
      lead="If you lined up every dwelling, what would the one in the middle be worth, and how far apart are the cheap end and the expensive end?"
      info={
        <>
          <p>This is what the Muni appraises each parcel at for property tax, land and buildings together. By law it is meant to be the full market value on January 1. No public record in Alaska shows what dwellings sell for, so an appraisal can be some way off.</p>
          <p>A parcel with several dwellings, such as a fourplex, counts once, at its value divided by its dwellings.</p>
        </>
      }
      answer={
        <p>
          {house && (
            <>
              The <MiddleTip /> single-family house in {here.name} is <AppraisedTip /> at {money(house.value, true)}.{compared(there, theirHouse ? money(theirHouse.value, true) : null)} Half of the houses in {here.name} are between {money(house.value_low, true)} and {money(house.value_high, true)}.
            </>
          )}
          {condo && ` The middle condo is appraised at ${money(condo.value, true)}.`} The report on{' '}
          <Link to={TAX_REPORT_PAGE} search={{ area: here.id }} className="text-foreground underline underline-offset-2">
            the tax base
          </Link>{' '}
          explains why values differ, and how they have changed.
        </p>
      }
    >
      <Chart title={`Appraised value of a dwelling in ${here.name}, by kind`} note="The number beside each name is how many parcels there are.">
        <Spreads rows={rows} format={(n) => money(n, true)} other={there ? `The middle one in ${there.name}` : undefined} noun={{ one: 'parcel', many: 'parcels' }} />
      </Chart>
      {house?.lot != null && (
        <p className="text-muted-foreground max-w-3xl text-sm leading-relaxed">
          The middle single-family house here stands on {int(house.lot)} square feet of land.{compared(there, theirHouse?.lot != null ? int(theirHouse.lot) : null)}
        </p>
      )}
    </Part>
  );
};

const RENT_ROWS_SQL = offerRowsSql(['for_rent']);

const Rent: FC<{ areas: Areas }> = ({ areas: { here, there } }) => {
  const { rows, isLoading } = useRows<OfferRow>(RENT_ROWS_SQL);
  const homes = useMemo(() => adsOf(rows).homes, [rows]);
  if (isLoading) return <section id="rent" />;
  const mine = homes.filter((a) => here.has(a.place));
  const theirs = there ? homes.filter((a) => there.has(a.place)) : [];
  const rent = (a: Ad) => a.rent;
  const sizes = SIZES.flatMap((size): SpreadRow[] => {
    const some = mine.filter((a) => a.size === size);
    if (some.length < FEWEST) return [];
    const { low, middle, high } = spread(some.map(rent));
    const others = theirs.filter((a) => a.size === size);
    const other = others.length >= FEWEST ? quantile(others.map(rent), 0.5) : undefined;
    return [
      {
        key: size,
        name: size,
        low,
        middle,
        high,
        count: some.length,
        other,
        text: money(middle),
        tip: `The middle one of ${int(some.length)} ads in ${here.name} asks ${money(middle)} a month, and the middle half ask between ${money(low)} and ${money(high)}.${other ? ` The middle ad in ${there!.name} asks ${money(other)}.` : ''}`,
      },
    ];
  });
  return (
    <Part
      id="rent"
      title="What do they rent for?"
      lead="If you were looking for a place to rent today, what would landlords ask you for?"
      info={<p>These are the rents asked in advertisements on Facebook. No public record shows what tenants pay. Ads that don't say which neighborhood they are in count only in the larger areas.</p>}
      answer={
        <p>
          {mine.length >= FEWEST
            ? `The middle one of ${int(mine.length)} ads in ${here.name} asks ${money(quantile(mine.map(rent), 0.5))} a month for a whole dwelling, over all sizes.${compared(there, theirs.length >= FEWEST ? money(quantile(theirs.map(rent), 0.5)) : null)}`
            : `We have read only ${mine.length === 0 ? 'no' : int(mine.length)} ads for dwellings in ${here.name}, too few to say.`}{' '}
          <Link to={RENT_REPORT_PAGE} className="text-foreground underline underline-offset-2">
            How much is rent?
          </Link>{' '}
          compares sizes, kinds of buildings and neighborhoods.
        </p>
      }
    >
      {sizes.length > 0 && (
        <Chart title={`Monthly rent asked in ${here.name}, by size`} note={`The number beside each name is how many ads it has. Sizes with fewer than ${FEWEST} are not shown.`}>
          <Spreads rows={sizes} format={(n) => money(n)} other={there ? `The middle ad in ${there.name}` : undefined} noun={{ one: 'ad', many: 'ads' }} />
        </Chart>
      )}
    </Part>
  );
};

const Land: FC<{ areas: Areas; dwellings: number }> = ({ areas, dwellings }) => {
  const { rows } = useStock(VACANT_SQL);
  const { mine, theirs } = cellsIn(rows, areas);
  const { here, there } = areas;
  const { rows: councils } = useStock(COUNCIL_STOCK_SQL);
  const sum = (some: Vacant[], key: 'parcels' | 'small' | 'acres') => total(some, (v) => v[key]);
  const theirDwellings = there ? total(councils.filter((c) => there.has(c.council)), (c) => c.dwellings) : 0;
  const per = (parcels: number, homes: number) => (homes > 0 ? (100 * parcels) / homes : 0).toFixed(1);
  return (
    <Part
      id="land"
      title="How much land is still empty?"
      lead="If someone wanted to build a new dwelling, are there still empty lots, or is the neighborhood full?"
      info={
        <>
          <p>These are parcels the Muni records as vacant residential land and taxes. Land that belongs to governments, Native corporations and other exempt institutions is left out, and so is vacant land zoned for other uses, though some of it could hold housing.</p>
          <p>Vacant does not mean ready to build on. Some parcels are too steep or wet, have no road, water or sewer, or belong to a neighbor who means to keep them as a yard.</p>
        </>
      }
      answer={
        <p>
          The Muni records {int(sum(mine, 'parcels'))} parcels in {here.name} as vacant residential land. That is {per(sum(mine, 'parcels'), dwellings)} of them for every 100 dwellings there now.
          {theirs && compared(there, per(sum(theirs, 'parcels'), theirDwellings))} Not all of it can be built on: some is too steep or wet, or has no road, water or sewer.
        </p>
      }
    >
      <Stats>
        <Stat value={int(sum(mine, 'parcels'))} label="vacant residential parcels" />
        <Stat value={int(sum(mine, 'small'))} label="of an acre or less, about the size for a house" />
        <Stat value={int(sum(mine, 'acres'))} label="acres in all of them" />
      </Stats>
    </Part>
  );
};

const MEASURES = [
  { value: 'detached', label: 'Houses', title: 'Share of each neighborhood’s dwellings that are single-family houses', of: (c: CouncilStock) => c.detached / c.dwellings, says: 'are single-family houses' },
  { value: 'many', label: 'Large buildings', title: 'Share of each neighborhood’s dwellings that are on a parcel with five or more', of: (c: CouncilStock) => c.many / c.dwellings, says: 'are on parcels with five or more' },
  { value: 'recent', label: 'New', title: 'Share of each neighborhood’s dwellings built in the last ten years', of: (c: CouncilStock) => c.recent / c.dwellings, says: 'were built in the last ten years' },
  { value: 'house', label: 'House value', title: 'Appraised value of the middle single-family house in each neighborhood', of: (c: CouncilStock) => (c.houses >= FEWEST ? c.house : null), says: '' },
] as const;

const Neighborhoods: FC<{ areas: Areas }> = ({ areas: { here } }) => {
  const { rows } = useStock(COUNCIL_STOCK_SQL);
  const [by, setBy] = useState<(typeof MEASURES)[number]['value']>('detached');
  const measure = MEASURES.find((m) => m.value === by)!;
  const enough = rows.filter((c) => c.dwellings >= FEWEST);
  const bars = enough
    .flatMap((c) => {
      const value = measure.of(c);
      if (value === null) return [];
      const text = by === 'house' ? money(value, true) : share(value);
      return [
        {
          key: c.council,
          name: c.council,
          value,
          text,
          note: by === 'house' ? `${int(c.houses)} houses` : `${int(c.dwellings)} dwellings`,
          isPicked: c.council === here.id,
          tip: by === 'house' ? `The middle one of ${int(c.houses)} single-family houses in ${c.council} is appraised at ${money(value)}.` : `${text} of the ${int(c.dwellings)} dwellings in ${c.council} ${measure.says}.`,
        },
      ];
    })
    .sort((a, b) => b.value - a.value);
  const top = bars[0];
  const last = bars.at(-1);
  if (!top || !last) return null;
  const place = bars.findIndex((b) => b.isPicked);
  return (
    <Part
      id="neighborhoods"
      title="How do the neighborhoods differ?"
      lead="Which parts of town are mostly houses, which are mostly apartments, and where is the new construction?"
      answer={
        <p>
          {by === 'house'
            ? `The middle single-family house is appraised at ${top.text} in ${top.name}, the most of any neighborhood, and at ${last.text} in ${last.name}, the least.`
            : `In ${top.name}, ${top.text} of dwellings ${measure.says}, the most of any neighborhood. ${last.name} has the fewest, ${last.text}.`}
          {place >= 0 && ` ${here.label}, at ${bars[place]!.text}, is ${rankOf(place, bars.length)}.`}
        </p>
      }
    >
      <Chart title={measure.title}>
        <div className="mb-3 overflow-x-auto text-sm">
          <Segmented value={by} options={MEASURES.map(({ value, label }) => ({ value, label }))} onChange={setBy} />
        </div>
        <Bars rows={bars} />
      </Chart>
    </Part>
  );
};
