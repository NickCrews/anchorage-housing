import { Link } from '@tanstack/react-router';
import { useMemo, useState, type FC } from 'react';

import { Segmented } from '../../components/ui';
import { int, money } from '../../format';
import { ALL, FEWEST } from '../../owners/figures';
import { HOME_CLASSES, TAX_CLASSES } from '../../queries/stock';
import { averageHouseSql, COUNCIL_AVERAGES_SQL, COUNCIL_HOMES_SQL, homeValuesSql, TAX_CELLS_SQL, TAX_YEAR_SQL, topParcelsSql, type HomeValue, type TaxCell } from '../../queries/taxes';
import { openRecord } from '../../records/route';
import { AreaPicker, picksIn, useAreas, useStock, useStocks } from '../AreaPicker';
import { namesOf, searchOf, type Area, type Areas, type GroupsSearch } from '../areas';
import { beside, cellsIn, compared, councilsOf, lower, ranked, share, shareRows, theirTexts } from '../cells';
import { Bars, type Bar, type BarRow } from '../charts';
import { BLUE, GREY, ORANGE } from '../colors';
import { total } from '../dwellings';
import { GIRDWOOD_MAX_MILLS, LEVY_YEAR, MILL_LEVY_TABLE, SCHOOL_TAX_CALCULATION } from '../incentive/levies';
import { OWNERSHIP_REPORT_PAGE, TAX_REPORT_PAGE } from '../paths';
import { Chart, Part, Report, Stat, Stats } from '../Report';
import { DISTRICTS, districtMills } from './districts';
import { changeOf, gapOf, homeBill, levied, LEVIES, mainDistrict, type Levied } from './figures';
import { AppraisedTip, ExemptionTip, LevyTip, MiddleTip, MillTip, NeighborhoodTip, ServiceAreaTip, TaxableTip, TaxBaseTip } from '../Terms';
import { YourParcel } from './YourParcel';

const SECTIONS = [
  { id: 'base', name: 'What it is' },
  { id: 'payers', name: 'Who pays' },
  { id: 'change', name: 'Change' },
  { id: 'why', name: 'Why values differ' },
  { id: 'bills', name: 'Tax bills' },
  { id: 'budget', name: 'Budgets' },
  { id: 'yours', name: 'Your parcel' },
];

const NO_CELLS: TaxCell[] = [];
/** The middle house, where there are enough. */
const houseIn = (rows: HomeValue[]) => rows.find((h) => h.class === 'Houses' && h.homes >= FEWEST);
const taxable = (c: TaxCell) => c.taxable;
const isHome = (c: TaxCell) => (HOME_CLASSES as readonly string[]).includes(c.class);
const big = (n: number) => (Math.abs(n) >= 1e9 ? `$${(n / 1e9).toFixed(1)} billion` : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} million` : money(n, true));
/** `+17%`, `−2.1%`. */
const signed = (n: number) => `${n < 0 ? '−' : '+'}${share(Math.abs(n))}`;
const signedMoney = (n: number) => `${n < 0 ? '−' : '+'}$${int(Math.abs(n) / 1000)}k`;
/** `22% higher`. */
const moreOrLess = (n: number) => `${share(Math.abs(n))} ${n < 0 ? 'lower' : 'higher'}`;
/** `adds $58k`. */
const adds = (n: number) => `${n < 0 ? 'takes off' : 'adds'} $${int(Math.abs(n) / 1000)}k`;
const rose = (n: number) => `${n < 0 ? 'fell' : 'rose'} ${share(Math.abs(n))}`;

/** What property in the Muni is worth to the tax collector, who pays, and why it differs from place to place. */
export const TaxPage: FC<{ search: GroupsSearch }> = ({ search }) => {
  const { rows: cells, error } = useStock(TAX_CELLS_SQL);
  const { rows: years } = useStock(TAX_YEAR_SQL);
  const councils = useMemo(() => councilsOf(cells.length ? cells : NO_CELLS, (c) => c.dwellings), [cells]);
  const areas = useAreas(search, councils);
  const year = years[0]?.year;
  return (
    <Report
      title="What is property worth, and who pays the taxes?"
      intro={
        <>
          Property tax pays for schools, police, fire departments, roads and parks in the Municipality of Anchorage. See what property is worth, how that has changed, why one place is worth more than another, and what it means for a tax bill. Pick one of the <NeighborhoodTip /> to see only that, next to the rest of the Muni or any others.
        </>
      }
      sections={SECTIONS}
      loading="Adding up every parcel"
      controls={<AreaPicker page={TAX_REPORT_PAGE} picks={picksIn(areas)} councils={councils} />}
      error={error}
    >
      {cells.length > 0 && years.length > 0 && (year ? <Figures cells={cells} areas={areas} year={year} /> : <p className="mt-8">The database does not hold the taxable values yet. They come with the next daily copy of the Muni's parcel records.</p>)}
    </Report>
  );
};

const Figures: FC<{ cells: TaxCell[]; areas: Areas; year: number }> = ({ cells, areas, year }) => {
  const { mine, theirs } = cellsIn(cells, areas);
  const { here, others } = areas;
  const base = total(mine, taxable);
  const all = total(cells, taxable);
  const homes = shareRows(cells, areas, [{ key: 'home', name: '' }, { key: 'rest', name: '' }], (c) => (isHome(c) ? { home: c.taxable } : { rest: c.taxable }), { amount: big, of: 'taxable value' });
  const change = changeOf(mine);
  const values = useStocks(areas, (area) => homeValuesSql(area.where));
  const house = houseIn(values.mine);
  return (
    <>
      <Stats>
        <Stat value={big(base)} label={<><TaxableTip /> of all property in {here.name}, in {year}</>} note={here.id === ALL ? undefined : `${share(base / all)} of the Muni's`} />
        <Stat value={homes[0]?.marks[0].text ?? '—'} label="of that is housing" note={beside(others, theirTexts(homes[0]))} />
        {house && <Stat value={money(house.value, true)} label={<><AppraisedTip word="appraised value" /> of the <MiddleTip /> house</>} note={beside(others, values.theirs.map((rows) => { const h = houseIn(rows); return h && money(h.value, true); }))} />}
        <Stat value={signed(change.all)} label={`in appraised value since ${year - 2}`} note={beside(others, theirs.map((some) => signed(changeOf(some).all)))} />
      </Stats>
      <div className="text-muted-foreground mt-8 max-w-3xl space-y-3 leading-relaxed">
        <p>
          <b className="text-foreground font-medium">How property tax works.</b> Each year the Muni decides what every parcel is worth: its <AppraisedTip word="appraised value" />. It takes off any <ExemptionTip />, and what is left is the <TaxableTip />. That is multiplied by a tax rate, which is set in <MillTip />, to get the bill. For example, a dwelling with a taxable value of $400,000 in a place that pays 15 mills owes $6,000 a year.
        </p>
        <p>
          <button type="button" onClick={() => document.getElementById('yours')?.scrollIntoView({ behavior: 'smooth' })} className="text-foreground underline underline-offset-2">
            Look up your own home
          </button>
        </p>
      </div>
      <Base cells={cells} areas={areas} />
      <Payers cells={cells} areas={areas} />
      <Change cells={cells} areas={areas} year={year} />
      <Why areas={areas} />
      <Bills cells={cells} areas={areas} />
      <Budget cells={cells} areas={areas} />
      <YourParcel year={year} />
    </>
  );
};

const CLASSES = TAX_CLASSES.map((key) => ({ key, name: key }));
const PARTS = [
  { key: 'taxable', name: 'Taxed' },
  { key: 'institution', name: 'Exempt institutions', about: 'Governments, churches, charities, Native corporations and others the law exempts for what they are or do.' },
  { key: 'homeowner', name: 'Homeowner exemption', about: 'Up to $75,000 off a dwelling whose owner lives in it.' },
  { key: 'personal', name: 'Seniors and veterans', about: 'Up to $150,000 off the home of someone 65 or older, or of a disabled veteran.' },
] as const;

const Base: FC<{ cells: TaxCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, others } = areas;
  const classes = shareRows(cells, areas, CLASSES, (c) => ({ [c.class]: c.taxable }), { amount: big, of: 'taxable value' });
  const parts = shareRows(cells, areas, PARTS, (c) => ({ taxable: c.taxable, institution: c.institution, homeowner: c.homeowner, personal: c.personal }), { amount: big, of: 'appraised value' });
  const top = ranked(classes)[0];
  const taxed = parts.find((p) => p.key === 'taxable');
  return (
    <Part
      id="base"
      title="What is the tax base made of?"
      lead="When the Muni needs money for schools or roads, what is there to tax: mostly housing, or stores, offices and hotels too?"
      info={
        <>
          <p>The Muni appraises each parcel every year at what it thinks it would sell for. Taking off what the law exempts leaves the taxable value, and the taxable value of everything together is the tax base.</p>
          <p>This counts land and buildings. Business equipment, mobile homes on rented land and other movable property are taxed as well, but are not in the parcel records.</p>
          <p>The neighborhoods are the Muni's community councils, which are not the same as tax districts. Many institutions' land is appraised roughly, since no one pays tax on it.</p>
        </>
      }
      answer={
        <p>
          The <TaxBaseTip /> is everything that can be taxed.{top && ` In ${here.name}, ${lower(top.name)} make up ${top.marks[0].text} of it.${compared(others, theirTexts(top))}`}
          {taxed && ` Not all property is taxed: of every $100 of property in ${here.name}, about $${Math.round(100 * taxed.marks[0].value)} is taxed and the other $${100 - Math.round(100 * taxed.marks[0].value)} is exempt.`}
        </p>
      }
    >
      <Chart title="Share of the taxable value, by kind of property">
        <Bars rows={classes} series={namesOf(areas)} />
      </Chart>
      <Chart title="Share of the appraised value that is taxed, and that each exemption takes off">
        <Bars rows={parts} series={namesOf(areas)} />
      </Chart>
    </Part>
  );
};

const PLACES: { key: TaxCell['place']; name: string }[] = [
  { key: 'here', name: 'On the parcel' },
  { key: 'neighborhood', name: 'In the same neighborhood' },
  { key: 'muni', name: 'Elsewhere in the Muni' },
  { key: 'alaska', name: 'Elsewhere in Alaska' },
  { key: 'outside', name: 'Outside Alaska' },
  { key: 'unknown', name: 'Not known' },
];

const Payers: FC<{ cells: TaxCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, others } = areas;
  const places = shareRows(cells, areas, PLACES, (c) => ({ [c.place]: c.taxable }), { amount: big, of: 'taxable value' });
  const { rows: top } = useStock(topParcelsSql(here.where));
  const live = places.find((p) => p.key === 'here');
  const outside = places.find((p) => p.key === 'outside');
  const muni = places.find((p) => p.key === 'muni');
  return (
    <Part
      id="payers"
      title="Who pays it?"
      lead="How much of the tax do people who live here pay, and how much comes from landlords, businesses and owners who live elsewhere?"
      info={
        <>
          <p>An owner lives there if they claim the homeowner exemption, are registered to vote there, or have the tax bill sent there. Otherwise this is where their own home in the Muni is, or else where the tax bill goes. A company based elsewhere can have its bill sent to an office here.</p>
          <p>Owners who rent a building out may pass its tax on to their tenants, so who pays in the end can differ from who gets the bill.</p>
        </>
      }
      answer={
        <p>
          {live && `In ${here.name}, ${live.marks[0].text} of the taxable value belongs to owners who live on the parcel.${compared(others, theirTexts(live))}`}
          {muni && ` Another ${muni.marks[0].text} belongs to owners who live elsewhere in the Muni.`}{outside && ` Owners who live outside Alaska have ${outside.marks[0].text} of the taxable value in ${here.name}.${compared(others, theirTexts(outside))}`} The report on{' '}
          <Link to={OWNERSHIP_REPORT_PAGE} search={searchOf(picksIn({ here, others }))} className="text-foreground underline underline-offset-2">
            who owns the housing
          </Link>{' '}
          says more about them. It counts dwellings, while this counts dollars, and includes shops, hotels and land.
        </p>
      }
    >
      <Chart title="Share of the taxable value, by where the owner lives">
        <Bars rows={places} series={namesOf(areas)} />
      </Chart>
      {top.length > 0 && (
        <Chart title={`The most valuable taxable parcels in ${here.name}, other than housing`} note={`The percent is each one's share of the taxable value in ${here.name}. Together these ${top.length} hold ${share(total(top, (t) => t.share))} of it. One business can own several parcels.`}>
          <ol className="text-sm">
            {top.map((t) => (
              <li key={t.parcel_id}>
                <button type="button" onClick={() => openRecord('parcel', t.parcel_id)} className="hover:bg-foreground/5 grid w-full grid-cols-[minmax(0,1fr)_5rem_3.5rem] gap-3 border-b py-1.5 text-left sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_3.5rem]">
                  <span className="underline underline-offset-2">{t.address ?? `No street address (${t.parcel_id})`}</span>
                  <span className="text-muted-foreground order-last col-span-full sm:order-none sm:col-span-1">{t.land_use}</span>
                  <span className="text-right tabular-nums">{money(t.taxable, true)}</span>
                  <span className="text-right tabular-nums">{share(t.share)}</span>
                </button>
              </li>
            ))}
          </ol>
        </Chart>
      )}
    </Part>
  );
};

const Change: FC<{ cells: TaxCell[]; areas: Areas; year: number }> = ({ cells, areas, year }) => {
  const { here, others } = areas;
  const { mine, theirs } = cellsIn(cells, areas);
  const [kind, setKind] = useState<'Houses' | 'Condos'>('Houses');
  const { mine: homes, theirs: theirHomes } = useStocks(areas, (area) => homeValuesSql(area.where));
  const { rows: councils } = useStock(COUNCIL_HOMES_SQL);
  const all = changeOf(mine);
  const from = year - 2;
  const totals = ([['before_2', from], ['before_1', year - 1], ['now', year]] as const).map(([key, at]): BarRow => {
    const amount = total(mine, (c) => c[key]);
    return { key, name: String(at), marks: [{ value: amount, text: big(amount), tip: `What the property in ${here.name} that belongs to no exempt institution was appraised at in ${at}, by the parcels there are now.` }] };
  });
  const classes = TAX_CLASSES.flatMap((name): BarRow[] => {
    const markOf = (cells: TaxCell[], area: Area): Bar | null => {
      const some = cells.filter((c) => c.class === name);
      const change = changeOf(some);
      // A few parcels say little about a kind.
      if (total(some, (c) => c.parcels) < FEWEST || !(change.before > 0)) return null;
      return {
        value: change.all,
        text: signed(change.all),
        note: `to ${big(change.now)}`,
        tip: `In ${area.name}, from ${big(change.before)} in ${from} to ${big(change.now)} in ${year}. New buildings and parcels added ${share(change.built)}, and what was there before is appraised ${moreOrLess(change.reappraised)}.`,
      };
    };
    const marks = [markOf(mine, here), ...others.map((area, i) => markOf(theirs[i]!, area))];
    return marks.some(Boolean) ? [{ key: name, name, marks }] : [];
  });
  const house = houseIn(homes);
  const condo = homes.find((h) => h.class === 'Condos' && h.homes >= FEWEST);
  const isPicked = (council: string) => [here, ...others].some((a) => a.id === council);
  const bars = ranked(
    councils
      .filter((c) => c.class === kind && c.homes >= FEWEST && c.change !== null)
      .map((c): BarRow => ({
        key: c.council,
        name: c.council,
        isPicked: isPicked(c.council),
        marks: [
          {
            value: c.change,
            text: signed(c.change),
            note: `to ${money(c.value, true)}`,
            tip: `The middle change of ${int(c.homes)} ${lower(kind)} in ${c.council} from ${from} to ${year}, to ${money(c.value, true)}. The middle half changed between ${signed(c.change_low)} and ${signed(c.change_high)}.`,
          },
        ],
      })),
  );
  return (
    <Part
      id="change"
      title={`How have values changed since ${from}?`}
      lead="Did your appraisal jump, or did everyone’s? A higher appraisal doesn’t always mean a higher bill: if every value rises by about the same, your share of the total stays the same. The bill still rises if the schools, the Muni or your service area collect more."
      info={
        <>
          <p>The Muni's record of each parcel gives its appraised value this year and in the two years before. We compare the parcels there are now, so one that was divided, joined or removed is not in the earlier totals, and the growth can look a little larger than it was.</p>
          <p>Exempt institutions are left out, because the earlier values of their property are not in the records. Exemptions that people get for their homes are not taken off here.</p>
          <p>A building counts as new if its parcel had none in {from}, or did not exist. The change of the middle dwelling leaves those out.</p>
          <p>A higher value does not by itself mean higher taxes. The Muni's charter caps the total tax, so when all values rise together the rates tend to fall, and a tax bill grows mostly when a value rises faster than others.</p>
        </>
      }
      answer={
        <>
          <p>
            From {from} to {year}, the <AppraisedTip word="appraised value" /> of property in {here.name} {rose(all.all)}, to {big(all.now)}.{compared(others, theirs.map((some) => `it ${rose(changeOf(some).all)}`), '')} In {here.name}, new buildings added {share(all.built)} to the total, and what was already there is appraised {moreOrLess(all.reappraised)} than it was.
          </p>
          {house && (
            <p>
              The value of the <MiddleTip /> house in {here.name} {rose(house.change)}.{compared(others, theirHomes.map((rows) => { const h = houseIn(rows); return h && `it ${rose(h.change)}`; }), '')}
              {house.land_change !== null && ` Its two parts moved differently: the value of the land ${rose(house.land_change)}, and of the building ${rose(house.building_change)}.`}{condo && ` The value of the middle condo ${rose(condo.change)}.`}
            </p>
          )}
        </>
      }
    >
      <Chart title={`Appraised value of taxable property in ${here.name}`}>
        <Bars rows={totals} />
      </Chart>
      <Chart title={`Change in appraised value from ${from} to ${year}, by kind of property`}>
        <Bars rows={classes} series={namesOf(areas)} />
      </Chart>
      <Chart title={`Change in the appraised value of the middle dwelling in each neighborhood, ${from} to ${year}`}>
        <div className="mb-3 text-sm">
          <Segmented value={kind} options={['Houses', 'Condos'] as const} onChange={setKind} />
        </div>
        <Bars rows={bars} />
      </Chart>
    </Part>
  );
};

const MEASURES = [
  { value: 'land', label: 'Land', title: 'How much more or less the land under houses is worth than the average for lots of the same size in the Muni', says: 'This is how much more or less the land under a house here is worth than the average for lots of its size in the whole Muni' },
  { value: 'building', label: 'Building', title: 'How much more or less houses are worth, without their land, than the average for houses of the same age in the Muni', says: 'This is how much more or less a house here is worth, without its land, than the average for houses of its age in the whole Muni' },
] as const;

const Why: FC<{ areas: Areas }> = ({ areas: { here, others } }) => {
  // The gap is between two areas, so it is the first of those compared.
  const there = others[0] ?? null;
  const [by, setBy] = useState<'land' | 'building'>('land');
  const { rows: a } = useStock(averageHouseSql(here.where));
  const { rows: b } = useStock(there && averageHouseSql(there.where));
  const { rows: councils } = useStock(COUNCIL_AVERAGES_SQL);
  const mine = a[0] && a[0].houses >= FEWEST ? a[0] : null;
  const theirs = there && b[0] && b[0].houses >= FEWEST ? b[0] : null;
  const steps = useMemo((): BarRow[] => {
    if (!mine || !theirs || !there) return [];
    const gap = gapOf(mine, theirs);
    let at = theirs.value;
    const step = (key: string, name: string, amount: number, tip: string): BarRow => {
      const from = at;
      at += amount;
      return { key, name, color: amount < 0 ? ORANGE : BLUE, marks: [{ from, value: at, text: signedMoney(amount), tip }] };
    };
    return [
      { key: 'there', name: `Average house in ${there.name}`, color: GREY, marks: [{ value: theirs.value, text: money(theirs.value, true), tip: `The average over ${int(theirs.houses)} houses.` }] },
      step('lot', 'Size of the lots', gap.lot, 'What the difference in lot sizes would be worth at the average price of each size of lot across the Muni.'),
      step('place', 'Price of the land', gap.place, 'What is left of the difference in land value: what a lot costs here beyond others of its size. This is the closest the records come to how much people want to live in a place.'),
      step('age', 'Age of the buildings', gap.age, 'What the difference in age would be worth at the average for each decade across the Muni.'),
      step('building', 'Size and quality of the buildings', gap.building, 'What is left of the difference in building value. The buildings may be larger or better finished, or the Muni may put the same building at more here because dwellings sell for more.'),
      { key: 'here', name: `Average house in ${here.name}`, color: GREY, marks: [{ value: mine.value, text: money(mine.value, true), tip: `The average over ${int(mine.houses)} houses.` }] },
    ];
  }, [mine, theirs, here, there]);
  const gap = mine && theirs ? gapOf(mine, theirs) : null;
  const measure = MEASURES.find((m) => m.value === by)!;
  const bars = ranked(
    councils
      .filter((c) => c.houses >= FEWEST)
      .map((c): BarRow => {
        const premium = (by === 'land' ? c.land / c.usual_land : c.building / c.usual_building) - 1;
        return { key: c.council, name: c.council, isPicked: [here, ...others].some((a) => a.id === c.council), marks: [{ value: premium, text: signed(premium), note: `${int(c.houses)} houses`, tip: `${measure.says}. It is the average over ${int(c.houses)} houses in ${c.council}.` }] };
      }),
  );
  if (bars.length === 0) return <section id="why" />;
  return (
    <Part
      id="why"
      title={here.id === ALL ? 'Why are some places worth more?' : `Why are houses in ${here.name} worth more or less?`}
      lead="Is a house worth more because it is bigger, newer or on more land, or because more people want to live there?"
      info={
        <>
          <p>A house can be worth more because it is on more land, is newer, larger or better built, or because more people want to live where it is. To tell these apart, we compare each house with the average across the Muni for lots of about the same size, and for buildings from the same decade.</p>
          <p>
            <b className="font-semibold">What this can't tell.</b> The Muni doesn't publish the floor area of houses, so a larger house and one in a sought-after place look alike in “size and quality of the buildings”. The Muni may also raise the value of buildings, not only land, where dwellings sell for more. The price of land is the cleaner sign of how wanted a place is, but views, water and sewer,
            slopes and zoning are in it too.
          </p>
          <p>This covers single-family houses on lots of 1,000 square feet to 5 acres. Condos have no land of their own to compare.</p>
        </>
      }
      answer={
        gap && mine && theirs && there ? (
          <>
            <p>
              The average house in {here.name}, with its land, is <AppraisedTip /> at {money(mine.value, true)}.{compared([there], [money(theirs.value, true)])} Two parts of that difference are about the land: the size of the lots {adds(gap.lot)}, and the price of land, for a lot of the same size, {adds(gap.place)}. Two are about the buildings: their age {adds(gap.age)}, and whatever else
              is different about them, such as size and quality, {adds(gap.building)}.
            </p>
            <p>
              The price of land is one clue to how much people want to live somewhere, because it doesn't depend on the house. Land under houses in {here.name} is appraised {moreOrLess(mine.land / mine.usual_land - 1)} than the average for lots of the same size in the whole Muni.
            </p>
          </>
        ) : here.id === ALL ? (
          <p>
            For a lot of the same size, the land under a house is worth the most in {councilsTop(councils)}. Pick a neighborhood at the top to see how much of its difference comes from land, lot size and buildings.
          </p>
        ) : (
          <p>{mine ? 'Pick an area to compare with at the top to see where the difference comes from.' : `There are too few houses in ${here.name} to compare.`}</p>
        )
      }
    >
      {steps.length > 0 && (
        <Chart title={`From the average house in ${there!.name} to the average house in ${here.name}`} note="Read it from the top. Each bar starts where the one above it ended, and shows how much one difference adds or takes off.">
          <Bars rows={steps} />
        </Chart>
      )}
      <Chart title={measure.title}>
        <div className="mb-3 text-sm">
          <Segmented value={by} options={MEASURES.map(({ value, label }) => ({ value, label }))} onChange={setBy} />
        </div>
        <Bars rows={bars} />
      </Chart>
    </Part>
  );
};
const councilsTop = (councils: { council: string; houses: number; land: number; usual_land: number }[]) =>
  councils
    .filter((c) => c.houses >= FEWEST)
    .sort((a, b) => b.land / b.usual_land - a.land / a.usual_land)
    .slice(0, 3)
    .map((c) => c.council)
    .join(', ')
    .replace(/, ([^,]*)$/, ' and $1');

const Source: FC<{ href: string; children: string }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">
    {children}
  </a>
);

const Bills: FC<{ cells: TaxCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here, others } = areas;
  const { mine, theirs } = cellsIn(cells, areas);
  const { rows: homes } = useStock(homeValuesSql(here.where));
  const { rows: councils } = useStock(COUNCIL_HOMES_SQL);
  const every = levied(cells);
  const levies = levied(mine);
  // Nearly all of some neighborhoods is in one tax district, whose rates are then the ones people there know.
  const ratesOf = (some: TaxCell[]) => {
    const main = mainDistrict(some);
    return { main, mills: new Map(levied(some).map((l) => [l.key, main ? LEVIES.find((k) => k.key === l.key)!.mills(main) : l.mills])) };
  };
  const rates = [mine, ...theirs].map(ratesOf);
  const main = rates[0]!.main;
  const allMills = rates.map((r) => total([...r.mills.values()], (n) => n));
  const mills = allMills[0]!;
  const house = houseIn(homes);
  const district = house?.district ? DISTRICTS[house.district] : undefined;
  const paid = total(levies, (l) => l.dollars);
  const taxedPart = house && homeBill(house.value, 1);
  // Girdwood pays for its local services with one levy. Beside it, other places' levies for them are added up.
  const isJoined = rates.some((r) => r.main !== null && r.main.girdwood > 0);
  const LOCAL: string[] = ['police', 'fire', 'roads', 'parks', 'girdwood'];
  const kinds = [
    ...levies.filter((l) => !isJoined || !LOCAL.includes(l.key)).map((l) => ({ key: l.key as string, name: l.name, help: undefined as string | undefined, parts: [l.key as string] })),
    ...(isJoined ? [{ key: 'local', name: 'Police, fire, roads and parks', help: 'Girdwood pays for these with one levy of its own, the Girdwood Valley Service Area’s. Other places pay a levy for each, added up here.', parts: LOCAL }] : []),
  ];
  const rows = kinds.flatMap(({ key, name, help, parts }): BarRow[] => {
    const paidIn = (some: Levied[]) => total(some.filter((l) => parts.includes(l.key)), (l) => l.dollars);
    const marks = rates.map((r, i): Bar => {
      const rate = total([...r.mills].filter(([k]) => parts.includes(k)), ([, n]) => n);
      const area = [here, ...others][i]!;
      const dollars = paidIn(levied([mine, ...theirs][i]!));
      const bill = i === 0 && taxedPart ? `${money(rate * taxedPart)} a year` : undefined;
      return {
        value: rate,
        text: `${rate.toFixed(2)} mills`,
        note: i === 0 ? (bill ?? big(dollars)) : undefined,
        tip: `${bill ? `The middle house in ${area.name} pays ${bill}. ` : ''}Property in ${area.name} pays ${rate.toFixed(2)} mills, about ${big(dollars)} a year for this${area.id === ALL ? '' : `, which is ${share(dollars / paidIn(every))} of what all property in the Muni pays for it`}.`,
      };
    });
    return marks.every((m) => m.value < 0.005) ? [] : [{ key, name, help, marks }];
  });
  const bars = ranked(
    councils.flatMap((c): BarRow[] => {
      const district = c.district === null ? undefined : DISTRICTS[c.district];
      if (c.class !== 'Houses' || c.homes < FEWEST || !district) return [];
      const bill = homeBill(c.value, districtMills(district));
      return [
        {
          key: c.council,
          name: c.council,
          isPicked: [here, ...others].some((a) => a.id === c.council),
          marks: [
            {
              value: bill,
              text: money(bill),
              note: `${districtMills(district).toFixed(2)} mills`,
              tip: `The middle house in ${c.council} is appraised at ${money(c.value)}. Most houses there are in tax district ${c.district}, which pays ${districtMills(district).toFixed(2)} mills.`,
            },
          ],
        },
      ];
    }),
  );
  return (
    <Part
      id="bills"
      title="What is a typical tax bill?"
      lead="What does a typical homeowner pay in a year, and what does that money pay for?"
      info={
        <>
          <p>A mill is a dollar of tax a year for each $1,000 of taxable value. Everyone in the Muni pays for schools. The other rates depend on which services a place gets, and the Muni sets them for about 50 tax districts.</p>
          <p>
            The rates are for {LEVY_YEAR}, from <Source href={MILL_LEVY_TABLE}>the Muni's table</Source>. For an area with several districts we show the average over its taxable value. If nearly all of it is in one district, we show that district's rates.
          </p>
          <p>The bills are for a house whose owner lives in it and claims the homeowner exemption, but no other. A fee charged to a few streets, for paving or a sewer, is not included.</p>
        </>
      }
      answer={
        <p>
          {house && district && <>In {here.name}, the tax on the <MiddleTip /> house is about {money(homeBill(house.value, districtMills(district)))} a year, if its owner lives there. It is appraised at {money(house.value)}. Owners 65 or older and disabled veterans can pay much less, if they have claimed the exemption for it. </>}
          {main ? 'The tax rate in' : 'The average tax rate in'} {here.name} is {mills.toFixed(2)} <MillTip /> in {LEVY_YEAR}, which is {money(100 * mills)} a year for each $100,000 of taxable value.{compared(others, others.map((_, i) => `${allMills[i + 1]!.toFixed(2)} mills, or ${money(100 * allMills[i + 1]!)}`))} All property in {here.name} together pays about {big(paid)} a year
          {here.id !== ALL && `, which is ${share(paid / total(every, (l) => l.dollars))} of the property tax in the Muni`}.
        </p>
      }
    >
      <Chart title="What the tax pays for, and the rate for each" note={taxedPart ? `The dollar amounts, which show when you tap a bar on a small screen, are what the middle house in ${here.name} pays, if its owner lives there.` : `The dollar amounts, which show when you tap a bar on a small screen, are what all property in ${here.name} pays.`}>
        <Bars rows={rows} series={namesOf(areas)} />
      </Chart>
      <Chart title={`A year's tax on the middle house in each neighborhood, if its owner lives there, ${LEVY_YEAR}`}>
        <Bars rows={bars} />
      </Chart>
    </Part>
  );
};

const STEP = 100_000;

const Budget: FC<{ cells: TaxCell[]; areas: Areas }> = ({ cells, areas }) => {
  const { here } = areas;
  const { mine } = cellsIn(cells, areas);
  const { rows: homes } = useStock(homeValuesSql(here.where));
  const base = total(mine, taxable);
  const mill = base / 1000;
  const house = houseIn(homes);
  // Girdwood's levy is on its own district, which is nearly all of the council's area.
  const service = total(cells.filter((c) => c.district !== null && (DISTRICTS[c.district]?.girdwood ?? 0) > 0), taxable) / 1000;
  const rate = Math.max(...Object.values(DISTRICTS).map((d) => d.girdwood));
  return (
    <Part
      id="budget"
      title="What would more spending cost?"
      lead="If the community wanted to spend more on something, such as a park or another police officer, what would it cost each dwelling?"
      info={
        <>
          <p>This is what a levy on this area alone would raise. Most levies are shared more widely: schools by the whole Muni, and police, fire, roads and parks by service areas that take in many neighborhoods. Girdwood, and some road service areas on the Hillside and in Eagle River, set their own.</p>
          <p>It counts land and buildings only. Business equipment and other movable property add a few percent to the tax base, so the real cost to each dwelling is a little lower. The Muni's cap on taxes and the limits of each service area can keep a levy from rising.</p>
          <p>
            The school district's own arithmetic, over the whole Muni, is in <Source href={SCHOOL_TAX_CALCULATION}>its tax calculation</Source>.
          </p>
        </>
      }
      answer={
        <>
          <p>
            Suppose property in {here.name} alone paid for something that costs {money(STEP)} a year. {house && <>The <MiddleTip /> house there would pay {homeBill(house.value, STEP / mill) < 1 ? 'less than $1' : `about ${money(homeBill(house.value, STEP / mill))}`} of it a year, if its owner lives there. </>}
            The tax rate would go up by {(STEP / mill).toFixed(STEP / mill < 0.01 ? 4 : 3)} <MillTip />, because one whole mill raises {big(mill)} a year.
          </p>
          {here.id === 'Girdwood' && (
            <p>
              Girdwood has a <ServiceAreaTip /> of its own, which pays for its police, fire department, roads and parks. Its <LevyTip /> is {rate.toFixed(2)} mills in {LEVY_YEAR}, which raises about {big(rate * service)}. The Muni's code (27.30.020) lets it go no higher than {GIRDWOOD_MAX_MILLS} mills, which at these values would raise about {big((GIRDWOOD_MAX_MILLS - rate) * service)} more.
            </p>
          )}
        </>
      }
    >
      <Stats>
        <Stat value={big(mill)} label={<>a year from one <MillTip word="mill" /> on everything taxable in {here.name}</>} />
        {house && <Stat value={money(homeBill(house.value, 1))} label="a year is what the middle house pays for each mill" note="If its owner lives in it" />}
        {house && <Stat value={money(house.value / 1000)} label="a year for each mill on the same house" note="If its owner lives somewhere else" />}
      </Stats>
    </Part>
  );
};
