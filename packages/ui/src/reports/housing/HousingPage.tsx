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
import { against, cellsIn, councilsOf, share, shareRows } from '../cells';
import { Bars, Key, Spreads, type SpreadRow } from '../charts';
import { quantile, SIZES, spread, total } from '../dwellings';
import { HOUSING_REPORT_PAGE, RENT_REPORT_PAGE, TAX_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';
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
          Every <DwellingTip word="dwelling" /> in the Municipality of Anchorage, or in one neighborhood: what kind of building it is in, how old it is, what it is worth and what it rents for, and how much land is left to build on.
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
        <Stat value={share(detached(mine))} label="are single-family houses" note={there && theirs ? `${share(detached(theirs))} in ${there.name}` : undefined} />
        <Stat value={share(old(mine))} label="were built before 1990" note={there && theirs ? `${share(old(theirs))} in ${there.name}` : undefined} />
        {house && house.parcels >= FEWEST && <Stat value={money(house.value, true)} label="is what the Muni says the middle single-family house is worth" />}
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
const TYPES = [...DWELLING_TYPE.values!.map((key) => ({ key, name: key })), { key: OTHER, name: 'On other land', about: 'The Muni records the land as something other than a type of dwelling, such as a shop with a flat above it.' }];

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
  const ranked = types.toSorted((a, b) => b.value - a.value);
  const gap = types.filter((t) => t.other !== undefined).toSorted((a, b) => Math.abs(b.value - b.other!) - Math.abs(a.value - a.other!))[0];
  return (
    <Part
      id="kinds"
      title="What kinds of dwellings are there?"
      info={
        <>
          <p>The kind comes from what the Muni says the parcel is used for. A condo is a way of owning, so it can be a flat, a townhouse or a detached house. Most dwellings in townhouses are condos.</p>
          <p>The Muni counts the dwellings on each parcel for property tax. One built or divided without a permit may be missing. The Muni publishes neither the floor area nor the bedrooms of a dwelling, so we can't say how big they are.</p>
          <p>The neighborhoods are the Muni's community councils. Those with fewer than {FEWEST} dwellings can't be chosen, but count in the larger areas.</p>
        </>
      }
      answer={
        ranked[0] && (
          <p>
            In {here.name}, {ranked[0].text} of dwellings are {PLURAL[ranked[0].key]}
            {ranked[1] && ` and ${ranked[1].text} are ${PLURAL[ranked[1].key]}`}.
            {there && gap && ` The largest difference from ${there.name} is in ${PLURAL[gap.key]}: ${gap.text} here${against(there, share(gap.other!))}.`}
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
      <Chart title="Dwellings of each kind, as a share of all">
        <Bars rows={types} other={there?.label} />
      </Chart>
      <Chart title="Dwellings by how many are on the parcel" note="A parcel is one piece of land in the Muni's records. Each condo is a parcel of its own, so condos in one building count as one each.">
        <Bars rows={together} other={there?.label} />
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
      info={<p>The year is that of the oldest building on the parcel. A house rebuilt or much enlarged since keeps its first year. Dwellings whose year the Muni doesn't give are left out.</p>}
      answer={
        most && (
          <p>
            More were built in {most.key === '1940' ? 'the years before 1950' : `the ${most.name}`} than in any other decade: {most.text}. Only {share(total(recent, (r) => r.value))} date from 2010 or later
            {there && against(there, share(total(recent, (r) => r.other ?? 0)))}.
          </p>
        )
      }
    >
      <Chart title={`Dwellings in ${here.name}, by the decade they were built in`}>
        <Bars rows={rows} other={there?.label} />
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
      info={
        <>
          <p>This is what the Muni appraises each parcel at for property tax, land and buildings together. By law it is meant to be the full market value on January 1. No public record in Alaska shows what homes sell for, so an appraisal can be some way off.</p>
          <p>A parcel with several dwellings, such as a fourplex, counts once, at its value divided by its dwellings.</p>
        </>
      }
      answer={
        <p>
          {house && `The Muni appraises the middle single-family house in ${here.name} at ${money(house.value, true)}${against(there, theirHouse ? money(theirHouse.value, true) : null)}.`}
          {condo && ` The middle condo is at ${money(condo.value, true)}.`} The report on{' '}
          <Link to={TAX_REPORT_PAGE} search={{ area: here.id }} className="text-foreground underline underline-offset-2">
            the tax base
          </Link>{' '}
          looks at why, and how values have changed.
        </p>
      }
    >
      <Chart title="Appraised value of each dwelling" note="The number beside each name is how many parcels there are.">
        <Spreads rows={rows} format={(n) => money(n, true)} other={there ? `The middle one in ${there.name}` : undefined} noun={{ one: 'parcel', many: 'parcels' }} />
      </Chart>
      {house?.lot != null && (
        <p className="text-muted-foreground max-w-3xl text-sm leading-relaxed">
          The middle single-family house here stands on {int(house.lot)} square feet of land{against(there, theirHouse?.lot != null ? int(theirHouse.lot) : null)}.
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
      info={<p>These are the rents asked in advertisements on Facebook. No public record shows what tenants pay. Ads that don't say which neighborhood they are in count only in the larger areas.</p>}
      answer={
        <p>
          {mine.length >= FEWEST
            ? `The middle one of ${int(mine.length)} ads in ${here.name} asks ${money(quantile(mine.map(rent), 0.5))} a month${against(there, theirs.length >= FEWEST ? money(quantile(theirs.map(rent), 0.5)) : null)}, over all sizes.`
            : `We have read only ${mine.length === 0 ? 'no' : int(mine.length)} ads for homes in ${here.name}, too few to say.`}{' '}
          <Link to={RENT_REPORT_PAGE} className="text-foreground underline underline-offset-2">
            How much is rent?
          </Link>{' '}
          compares sizes, kinds of homes and neighborhoods.
        </p>
      }
    >
      {sizes.length > 0 && (
        <Chart title="Monthly rent asked, by size" note={`The number beside each name is how many ads it has. Sizes with fewer than ${FEWEST} are not shown.`}>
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
      title="How much land is left to build on?"
      info={
        <>
          <p>These are parcels the Muni records as vacant residential land and taxes. Land that belongs to governments, Native corporations and other exempt institutions is left out, and so is vacant land zoned for other uses, though some of it could hold housing.</p>
          <p>Vacant does not mean ready to build on. Some parcels are too steep or wet, have no road, water or sewer, or belong to a neighbor who means to keep them as a yard.</p>
        </>
      }
      answer={
        <p>
          The Muni records {int(sum(mine, 'parcels'))} parcels in {here.name} as vacant residential land. That is {per(sum(mine, 'parcels'), dwellings)} for every 100 dwellings there now
          {theirs && against(there, per(sum(theirs, 'parcels'), theirDwellings))}.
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
  { value: 'detached', label: 'Houses', title: 'Single-family houses, as a share of dwellings', of: (c: CouncilStock) => c.detached / c.dwellings, says: 'are single-family houses' },
  { value: 'many', label: 'Large buildings', title: 'Dwellings on parcels with five or more, as a share of dwellings', of: (c: CouncilStock) => c.many / c.dwellings, says: 'are on parcels with five or more' },
  { value: 'recent', label: 'New', title: 'Dwellings built in the last ten years, as a share of dwellings', of: (c: CouncilStock) => c.recent / c.dwellings, says: 'were built in the last ten years' },
  { value: 'house', label: 'House value', title: 'Appraised value of the middle single-family house', of: (c: CouncilStock) => (c.houses >= FEWEST ? c.house : null), says: '' },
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
      answer={
        <p>
          {measure.title}: from {last.text} in {last.name} to {top.text} in {top.name}.{place >= 0 && ` ${here.label} is number ${place + 1} of ${bars.length}.`}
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
