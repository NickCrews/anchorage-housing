import { Link, useNavigate } from '@tanstack/react-router';
import { useDeferredValue, useMemo, type FC, type ReactNode } from 'react';

import { prepare } from '@anchorage-housing/price-model/prepare';
import { fitRent } from '@anchorage-housing/price-model/rent';
import { OFFER_ROWS_SQL, type OfferRow } from '@anchorage-housing/price-model/rows';
import { DEFAULT_SETTINGS } from '@anchorage-housing/price-model/settings';

import { InfoTip } from '../../components/InfoTip';
import { Loading } from '../../components/Loading';
import { N } from '../../components/ui';
import { int, money } from '../../format';
import { useRows } from '../../lib/query';
import { MethodLink } from '../../methods/MethodLink';
import { INCENTIVE_DWELLINGS_SQL, type IncentiveDwelling } from '../../queries/incentive';
import { useQuery } from '../../records/sql';
import { INCENTIVE_REPORT_PAGE, OWNERS_REPORT_PAGE } from '../paths';
import { SiteHeader } from '../../site/SiteHeader';
import { CoveredChart, ProfileBars, YearBars } from './Figures';
import { GIRDWOOD_MAX_MILLS, LEVY_YEAR, MILL_LEVY_TABLE, PLACES, SCHOOL_MILLS, SCHOOL_TAX_CALCULATION, totalMills } from './levies';
import {
  addedToHome, benefitOf, calculus, costPerYearHoused, coveredShare, describeDwellings, HORIZON, median, outcome, PEOPLE_PER_DWELLING, qualifies, REACH, SPREAD, STAY_AFTER,
  type Dwelling, type Outcome,
} from './model';
import { DEFAULTS, formatSettings, parseSettings, type IncentiveSearch, type Policy, type Settings } from './settings';
import { Controls } from './Sidebar';

/** Every dwelling listed whole, with the rent the price model gives it. */
function useDwellings(): { dwellings: Dwelling[] | null; error: string | null } {
  const found = useQuery(INCENTIVE_DWELLINGS_SQL);
  const offers = useRows<OfferRow>(OFFER_ROWS_SQL);
  return useMemo(() => {
    const failed = found.error ?? offers.error?.message ?? null;
    if (failed || !found.rows.length || !offers.rows.length) return { dwellings: null, error: failed };
    const rent = fitRent(prepare(offers.rows, 'for_rent', DEFAULT_SETTINGS).examples, DEFAULT_SETTINGS);
    const monthlyRent = (d: IncentiveDwelling) =>
      rent.predict({
        bedrooms: d.bedrooms, area: d.council, furnished: false, landValue: d.land, buildingValue: d.building, livingUnits: d.living_units, yearBuilt: d.year_built, parcelType: d.parcel_type,
      }).estimate;
    return { dwellings: describeDwellings(found.rows as unknown as IncentiveDwelling[], monthlyRent), error: null };
  }, [found.rows, found.error, offers.rows, offers.error]);
}

/** An estimate below ten keeps to whole dwellings, and larger ones to about two digits. */
const about = (n: number) => (n < 1 && n > 0 ? 'fewer than 1' : int(n < 100 ? n : Math.round(n / 10) * 10));
const rough = (n: number) => money(n >= 1000 ? Number(n.toPrecision(2)) : n);
/** A few dollars, or cents of one. */
const small = (n: number) => (n > 0 && n < 0.5 ? 'under $1' : money(n));

interface Results {
  settings: Settings;
  low: Outcome;
  middle: Outcome;
  high: Outcome;
}
const resultsOf = (dwellings: readonly Dwelling[], settings: Settings): Results => ({
  settings,
  low: outcome(dwellings, settings, 'low'),
  middle: outcome(dwellings, settings, 'middle'),
  high: outcome(dwellings, settings, 'high'),
});
const range = ({ low, high }: Results) => `${about(low.added)} to ${about(high.added)}`;

export const IncentivePage: FC<{ search: IncentiveSearch }> = ({ search }) => {
  const navigate = useNavigate();
  const settings = useMemo(() => parseSettings(search.policy), [search.policy]);
  const { dwellings, error } = useDwellings();
  // The sliders stay quick while the figures catch up.
  const shown = useDeferredValue(settings);
  const results = useMemo(() => (dwellings ? resultsOf(dwellings, shown) : null), [dwellings, shown]);
  const change = (next: Partial<Settings>) =>
    void navigate({ to: INCENTIVE_REPORT_PAGE, search: { policy: formatSettings({ ...settings, ...next }) }, replace: true, resetScroll: false });

  return (
    <main className="bg-background relative h-full w-full overflow-y-auto">
      <SiteHeader />
      <div className="mx-auto max-w-6xl lg:flex lg:gap-10 lg:px-8">
        <aside aria-label="The policy and its result" className="bg-background sticky top-0 z-30 border-b lg:max-h-[100dvh] lg:w-72 lg:shrink-0 lg:self-start lg:overflow-y-auto lg:border-0 lg:py-8 lg:pr-2">
          <div className="px-4 py-2 lg:p-0">
            <Summary results={results} />
            <div className="mt-6 hidden lg:block">
              <Controls settings={settings} onChange={change} />
            </div>
            <details className="lg:hidden">
              <summary className="text-primary cursor-pointer py-1 text-sm font-medium">Change the policy</summary>
              <div className="max-h-[60dvh] overflow-y-auto py-3 pr-1">
                <Controls settings={settings} onChange={change} />
              </div>
            </details>
          </div>
        </aside>
        <article className="min-w-0 flex-1 px-4 py-10 lg:px-0">
          <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">Would a tax break turn short-term rentals into long-term homes?</h1>
          <p className="text-muted-foreground mt-5 text-lg leading-relaxed">
            State law lets the Muni exempt a building from property tax when a short-term rental (STR) in it becomes a long-term rental. This report estimates which owners might take that offer, how many long-term rentals it would add, and who would
            pay for it, in Girdwood alone or across the Muni.
          </p>
          {dwellings && results ? (
            <Report dwellings={dwellings} results={results} onTry={change} />
          ) : error ? (
            <pre className="text-destructive mt-8 text-sm whitespace-pre-wrap">{error}</pre>
          ) : (
            <div className="mt-8 h-48">
              <Loading message="Working out each owner’s year" />
            </div>
          )}
        </article>
      </div>
    </main>
  );
};

/** What the policy does, in view while its controls change. */
const Summary: FC<{ results: Results | null }> = ({ results }) => (
  <dl className="bg-muted/60 grid grid-cols-2 gap-x-3 rounded-lg px-3 py-2 lg:grid-cols-1 lg:gap-y-2 lg:p-4" aria-live="polite">
    <div>
      <dt className="text-muted-foreground text-xs">Long-term rentals added</dt>
      <dd className="text-xl font-semibold tabular-nums lg:text-3xl">{results ? `~${about(results.middle.added)}` : '…'}</dd>
      <dd className="text-muted-foreground text-xs">{results ? `perhaps ${range(results)}, of ${int(results.middle.qualify)}` : ' '}</dd>
    </div>
    <div>
      <dt className="text-muted-foreground text-xs">Cost a year</dt>
      <dd className="text-xl font-semibold tabular-nums">{results ? rough(results.middle.cost) : '…'}</dd>
      <dd className="text-muted-foreground text-xs">{results?.middle.costPerAdded ? `${rough(results.middle.costPerAdded)} for each long-term rental added` : ' '}</dd>
    </div>
  </dl>
);

const Section: FC<{ title: string; children: ReactNode }> = ({ title, children }) => (
  <section className="mt-14">
    <h2 className="text-2xl font-semibold tracking-tight text-balance">{title}</h2>
    <div className="text-muted-foreground mt-3 space-y-4 leading-relaxed">{children}</div>
  </section>
);
const Figure: FC<{ title: string; about?: string; children: ReactNode }> = ({ title, about: text, children }) => (
  <figure className="text-foreground py-2">
    <figcaption className="mb-3 flex items-center gap-1.5 font-medium">
      {title}
      {text && <InfoTip label={title} text={text} />}
    </figcaption>
    {children}
  </figure>
);
const A: FC<{ href: string; children: ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer" className="text-foreground underline">
    {children}
  </a>
);

/** A caveat set off from the text. */
const Caveat: FC<{ children: ReactNode }> = ({ children }) => <p className="border-l-2 pl-3 text-[13px] leading-snug">{children}</p>;

const percentOf = (part: number, all: number) => `${all ? Math.round((100 * part) / all) : 0}%`;
const isGirdwood = (d: Dwelling) => d.taxPlace === 'girdwood';
const isDowntown = (d: Dwelling) => d.council === 'Downtown';
const typicalBenefit = (dwellings: Dwelling[], p: Policy) => median(dwellings.filter((d) => d.building !== null).map((d) => benefitOf(d, p)));

const Report: FC<{ dwellings: Dwelling[]; results: Results; onTry: (change: Partial<Settings>) => void }> = ({ dwellings, results, onTry }) => {
  const { settings } = results;
  const girdwood = useMemo(() => dwellings.filter(isGirdwood), [dwellings]);
  const downtown = useMemo(() => dwellings.filter(isDowntown), [dwellings]);
  const rest = useMemo(() => dwellings.filter((d) => !isGirdwood(d) && !isDowntown(d)), [dwellings]);
  const elsewhere = useMemo(() => dwellings.filter((d) => !isGirdwood(d)), [dwellings]);
  const count = (of: Dwelling[], ...profiles: Dwelling['profile'][]) => of.filter((d) => profiles.includes(d.profile)).length;
  const away = girdwood.filter((d) => d.place !== 'property' && d.place !== 'unknown');
  const gaps = (of: Dwelling[]) => of.filter((d) => d.profile !== 'home').flatMap((d) => calculus(d, settings)?.gap ?? []);
  const [gapsHere, gapsThere] = [gaps(girdwood), gaps(elsewhere)];
  const everyone: Policy = { ...settings, scope: 'muni', who: 'all' };
  const [benefitHere, benefitDowntown] = [typicalBenefit(girdwood, everyone), typicalBenefit(downtown, everyone)];
  const target = dwellings.filter((d) => qualifies(d, settings));
  const housed = results.middle.added * PEOPLE_PER_DWELLING;

  return (
    <>
      <section className="border-foreground/20 mt-8 space-y-3 border-l-4 pl-4 leading-relaxed">
        <p>
          <b>With the settings in the controls, this would add about {about(results.middle.added)} long-term rentals, and perhaps {range(results)}.</b> That is out of <N>{int(results.middle.qualify)}</N> dwellings that qualify, and would house about{' '}
          {about(housed)} people. It would cost about <N>{rough(results.middle.cost)}</N> a year, or <N>{results.middle.costPerAdded ? rough(results.middle.costPerAdded) : '—'}</N> for each long-term rental added.
        </p>
        <p>
          <b>Most of Girdwood’s belong to someone who lives elsewhere, but fewer look like a place the owner uses.</b> Owners who live elsewhere have {percentOf(away.length, girdwood.length)}, and{' '}
          {percentOf(count(girdwood, 'getaway'), girdwood.length)} of all the dwellings are second homes with nights held back. Downtown is mostly businesses: owners with three or more have {percentOf(count(downtown, 'fleet'), downtown.length)}.
        </p>
        <p>
          {settings.formula === 'cash' ? (
            <>
              <b>A cash payment is worth the same everywhere, so it reaches owners a tax break does not.</b> An owner Downtown gets as much as one in Girdwood, where buildings are worth more.
            </>
          ) : (
            <>
              <b>A property tax break is worth most where dwellings are expensive, not where owners are most like businesses.</b> At these settings it comes to about {rough(benefitHere ?? 0)} a year for a typical dwelling in Girdwood and{' '}
              {rough(benefitDowntown ?? 0)} for one Downtown.
            </>
          )}
        </p>
      </section>

      <Section title="Who owns the dwellings it is aimed at?">
        <p>
          We sorted every dwelling listed whole on Airbnb by what it seems to be to its owner, from where the owner lives, how many they list, and whether guests can book it nearly every night. An owner who uses the place themselves
          usually holds nights back.
        </p>
        <Figure title="What each short-term rental is to its owner">
          <ProfileBars areas={[{ name: 'Girdwood', dwellings: girdwood }, { name: 'Downtown', dwellings: downtown }, { name: 'Rest of the Muni', dwellings: rest }]} />
        </Figure>
        <p>
          In Girdwood, <N>{int(girdwood.filter((d) => d.place === 'muni').length)}</N> of {int(girdwood.length)} belong to people who live elsewhere in the Muni, and {percentOf(girdwood.filter((d) => d.fleet === 1).length, girdwood.length)} belong to
          someone with no other listed. That fits the picture of an Anchorage family’s ski condo. But <N>{int(count(girdwood, 'single'))}</N> of them are offered to guests nearly every night, so the owner can be there only on nights that go
          unsold. Those owners give up less by taking a tenant, and an incentive could reach them.
        </p>
        <p>
          Downtown, <N>{int(count(downtown, 'fleet'))}</N> of {int(downtown.length)} belong to owners with three or more. These owners likely go by the numbers, but there are few of them, and their dwellings are small, so a tax
          break is small too. The rest of the Muni has the most dwellings by far. Many are a spare apartment on the parcel where the owner lives.
        </p>
        <Caveat>
          A closed night is not always the owner’s own stay. It can be a booking from another site, repairs, or a tenant of a month or more. An owner can also stay on a night that nobody booked, which we can’t see. Where owners live comes from
          tax bills, voter registrations and homeowner exemptions, as the <Link to={OWNERS_REPORT_PAGE} className="text-foreground underline">report on owners and operators</Link> explains.
        </Caveat>
      </Section>

      <Section title="What would change in an owner’s year?">
        <p>
          Each pair of bars is a typical year for one kind of owner: what they keep from guests, and what they would keep from a tenant along with the benefit. Both leave out the mortgage and the taxes the owner pays either way.
        </p>
        <Figure title="Girdwood">
          <YearBars dwellings={girdwood} settings={everyoneSettings(settings)} />
        </Figure>
        <Figure title="Outside Girdwood">
          <YearBars dwellings={elsewhere} settings={everyoneSettings(settings)} />
        </Figure>
        <Caveat>
          Each figure is the middle of its group, so one owner’s own numbers can be far from it. Earnings are for a year, projected from the nights and reviews on record so far. They count <MethodLink method="coverage">Airbnb only</MethodLink>, so an owner who also takes direct bookings
          makes more. Income tax is left out. See <MethodLink method="booking">how we estimate earnings</MethodLink> and <MethodLink method="prices">rents</MethodLink>.
        </Caveat>
      </Section>

      <Section title="How large would the benefit have to be?">
        <p>
          For each dwelling we compared what its owner would give up with a yearly benefit of each size. The lines show the percent of dwellings where the benefit covers it.
        </p>
        <Figure title="Dwellings for which the benefit covers what the owner gives up" about="Leaves out dwellings that are the owner’s own home.">
          <CoveredChart girdwood={girdwood} elsewhere={elsewhere} settings={settings} typical={typicalBenefit(target, settings)} />
        </Figure>
        <p>
          The lines don’t start at zero. By our estimate, <N>{percentOf(gapsHere.filter((g) => g <= 0).length, gapsHere.length)}</N> of Girdwood’s would already do as well with a tenant, and{' '}
          {percentOf(gapsThere.filter((g) => g <= 0).length, gapsThere.length)} elsewhere, and yet their owners rent to guests. So <b className="text-foreground font-medium">money is only part of the choice.</b> Others may want to use the place, to be able
          to sell it, or to avoid a tenant they can’t remove. Some may earn more than we can see.
        </p>
        <p>
          Going from nothing to $5,000 a year brings in {Math.round(coveredShare(gapsHere, 5000) - coveredShare(gapsHere, 0))} more of every 100 in Girdwood, and going on to $15,000 brings in{' '}
          {Math.round(coveredShare(gapsHere, 15000) - coveredShare(gapsHere, 5000))} more. A program that also takes away the risk, by finding and vouching for tenants or covering damage, may do as much as a larger check.
        </p>
        <p>
          Few of these owners would really change. In Truckee, California, 1,129 inquiries over about five years led to 252 dwellings rented long-term, with an average incentive of $7,859 each. We set our middle estimate so that $8,000 a year moves
          about 1 in 20 of the dwellings that qualify, and the low and high at half and two and a half times that.
        </p>
      </Section>

      <Section title="Girdwood alone, or the whole Muni?">
        <p>Here is the same policy both ways, whichever is chosen in the controls.</p>
        <Scopes dwellings={dwellings} settings={settings} />
        <p>
          An exemption does not cut what the Muni collects. Its budget sets the total, and the rate rises a little so that everyone else makes up the difference. School and Muni-wide taxes are spread over the whole Muni, so when a Girdwood dwelling
          is exempt from all its taxes, the {percentOf(totalMills('girdwood') - PLACES.girdwood.localMills, totalMills('girdwood'))} that is not Girdwood’s own is paid almost entirely by people elsewhere. The service area’s part is paid only by property in
          Girdwood, under either policy.
        </p>
        <p>
          With a cash payment, whoever runs the program pays. Girdwood’s service area may levy up to {GIRDWOOD_MAX_MILLS} mills and now levies {PLACES.girdwood.localMills}, which leaves room for about{' '}
          <N>{rough(((GIRDWOOD_MAX_MILLS - PLACES.girdwood.localMills) * PLACES.girdwood.taxable) / 1000)}</N> a year for everything it might add.
        </p>
      </Section>

      <Section title="Which versions look most promising?">
        <p>These are a few ways to do it, all under the assumptions in the controls. Choose one to load it, then adjust it.</p>
        <Ideas dwellings={dwellings} settings={settings} onTry={onTry} />
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b className="text-foreground font-medium">A single payment costs least for each dwelling.</b> In fifteen programs like Truckee’s, {Math.round(100 * STAY_AFTER)}% of dwellings stayed long-term after the payments ended. If that held here, most of what is
            paid in later years would go to owners who would have stayed. We don’t count that a longer benefit may bring in more owners.
          </li>
          <li>
            <b className="text-foreground font-medium">Covering the whole building favors spare apartments.</b> The state law allows it, and it raises the benefit most for an owner who lives on the parcel and loses no home of their own by taking
            a tenant.
          </li>
          <li>
            <b className="text-foreground font-medium">Giving up only the service area’s taxes costs the least in all</b>, and Girdwood would bear all of the cost of its own program, but it is worth less than half as much to the owner.
          </li>
          <li>
            <b className="text-foreground font-medium">A limit on the number of dwellings caps the cost</b> and makes a trial easy to end. At our high estimate {about(results.high.added + results.high.anyway)} dwellings would claim the chosen policy, so a limit above that would
            never be reached.
          </li>
        </ul>
      </Section>

      <Section title="What would need to be settled?">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b className="text-foreground font-medium">New short-term rentals could replace the old ones.</b> Nothing limits how many there can be, so a long-term rental gained in one place can be lost in another. The figures here don’t subtract any.
          </li>
          <li>
            <b className="text-foreground font-medium">Who counts as a short-term rental.</b> A cutoff date, such as being registered and booked for the past year, keeps people from listing a place just to collect.
          </li>
          <li>
            <b className="text-foreground font-medium">What counts as long-term.</b> The state’s line is 31 days, which a run of traveling nurses or ski-season tenants would meet. A one-year lease to someone who lives or works here is a stricter
            test, and the Muni would have to decide whether to ask for it.
          </li>
          <li>
            <b className="text-foreground font-medium">Proof, and paying it back.</b> The registry already asks owners whether they rented long-term in the past year. A lease each year, no active listing, and repayment for leaving early would keep it honest.
          </li>
          <li>
            <b className="text-foreground font-medium">Questions for the Municipal Attorney.</b> Can an exemption apply only in Girdwood, or only to some levies? How would it change the state’s share of school funding? Can the service area pay
            owners directly? The code already exempts new housing from all levies at once, and lets that differ by place.
          </li>
          <li>
            <b className="text-foreground font-medium">Rent limits.</b> Our rents are what the market pays. A rent limit would house people who can’t pay that, but owners would need a larger benefit.
          </li>
        </ul>
      </Section>

      <Section title="How we worked it out">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <b className="text-foreground font-medium">Dwellings.</b> Every dwelling now listed whole on Airbnb. Dwellings listed only on other sites are missing.
          </li>
          <li>
            <b className="text-foreground font-medium">Earnings.</b> We scaled what each listing earned on the nights so far by how much of a year’s earnings usually falls in those months, by AirROI’s averages, and averaged that with an estimate from its
            reviews over the past year. The result runs above AirROI’s own average for a listing, so the controls start at {DEFAULTS.earnings}% of it.
          </li>
          <li>
            <b className="text-foreground font-medium">Tax.</b> The {LEVY_YEAR} levies: {totalMills('girdwood').toFixed(2)} mills in Girdwood and {totalMills('bowl').toFixed(2)} in most of the Anchorage Bowl, {SCHOOL_MILLS} of it for <A href={SCHOOL_TAX_CALCULATION}>schools</A>. The benefit counts only
            the building, not the land. A dwelling’s part of a building is one share of its dwellings, not its square feet. Where the Muni’s split of building and land is not on file, we use what is usual for that type of property. The Hillside’s own
            road districts are counted at the Bowl’s rates.
          </li>
          <li>
            <b className="text-foreground font-medium">Who changes.</b> Every owner here chose short-term rental, so something keeps them there that the money doesn’t show. We assume that it varies among owners, by about {money(SPREAD)} a year, and that a benefit moves
            those it outweighs. Then only {Math.round(100 * REACH.middle)}% of them act on it ({Math.round(100 * REACH.low)}% to {Math.round(100 * REACH.high)}%). These are assumptions, not measurements, and the number of long-term rentals added depends on them more than on
            anything else here.
          </li>
          <li>
            <b className="text-foreground font-medium">Left out.</b> Staff to run it, which came to about 28% on top of the grants in Truckee. Income tax. Any effect on rents or on visitors’ spending, beyond the room tax.
          </li>
        </ul>
        <p className="text-sm">
          Sources: <A href="https://www.akleg.gov/PDF/34/Bills/HB0013Z.PDF">House Bill 13</A>, the state law that allows the exemption. The Muni’s code on <A href="https://ecode360.com/49360322">housing exemptions</A>,{' '}
          <A href="https://ecode360.com/49726765">Girdwood’s service area</A> and the <A href="https://ecode360.com/48977441">tax limit</A>. The Muni’s <A href={MILL_LEVY_TABLE}>{LEVY_YEAR} tax rates by district</A>, set by Assembly Ordinances 2026-43 and 2026-44, and
          its <A href={SCHOOL_TAX_CALCULATION}>calculation of the school tax rate</A>.{' '}
          <A href="https://www.mccmc.org/wp-content/uploads/MCCMC-Deck-Placemate-Lease-to-Locals.pdf">Results of Lease to Locals</A>, in Truckee and elsewhere. AirROI’s figures for{' '}
          <A href="https://airroi.com/airbnb-data/united-states/alaska/girdwood">Girdwood</A> and <A href="https://airroi.com/airbnb-data/united-states/alaska/anchorage">Anchorage</A>.
        </p>
      </Section>
    </>
  );
};

/** The policy open to every dwelling, to show what it would be worth to each kind of owner. */
const everyoneSettings = (settings: Settings): Settings => ({ ...settings, scope: 'muni', who: 'all' });

const Th: FC<{ children?: ReactNode; span?: number }> = ({ children, span }) => (
  <th colSpan={span} scope="col" className="py-1.5 pl-3 text-right align-bottom font-medium">
    {children}
  </th>
);
const Td: FC<{ children: ReactNode }> = ({ children }) => <td className="py-2 pl-3 text-right align-top tabular-nums">{children}</td>;

/** The chosen policy in Girdwood alone and across the Muni. */
const Scopes: FC<{ dwellings: Dwelling[]; settings: Settings }> = ({ dwellings, settings }) => {
  const [here, all] = useMemo(() => (['girdwood', 'muni'] as const).map((scope) => resultsOf(dwellings, { ...settings, scope })) as [Results, Results], [dwellings, settings]);
  const rows: { name: string; about?: string; show: (r: Results) => ReactNode }[] = [
    { name: 'Dwellings that qualify', show: (r) => int(r.middle.qualify) },
    { name: 'Long-term rentals added', show: (r) => <>{about(r.middle.added)} <span className="text-muted-foreground block text-xs">{range(r)}</span></> },
    { name: 'Long-term rentals added in Girdwood', show: (r) => about(r.middle.addedIn.girdwood) },
    { name: 'Collected by owners who would have changed anyway', show: (r) => about(r.middle.anyway) },
    { name: 'Benefits a year', show: (r) => rough(r.middle.cost) },
    { name: `Benefits over ${settings.years === 1 ? 'the 1 year' : `all ${settings.years} years`}`, show: (r) => rough(r.middle.cost * settings.years) },
    { name: 'Benefits for each year a dwelling is rented long-term', about: `Over ${HORIZON} years, when ${Math.round(100 * STAY_AFTER)}% of dwellings stay long-term after the benefit ends.`, show: (r) => { const n = costPerYearHoused(r.middle, settings.years); return n === null ? '—' : rough(n); } },
    { name: 'Added to a typical dwelling’s tax bill, Girdwood', about: `The median owner-occupied dwelling: ${money(PLACES.girdwood.home)} of taxable value in Girdwood and ${money(PLACES.bowl.home)} in the Bowl.`, show: (r) => `${small(addedToHome(r.middle, 'girdwood'))} a year` },
    { name: 'Added to a typical dwelling’s tax bill, Anchorage Bowl', show: (r) => `${small(addedToHome(r.middle, 'bowl'))} a year` },
    { name: 'Room tax no longer collected', about: 'The Muni’s 12% tax on short stays, if half of the guests book somewhere else in the Muni instead.', show: (r) => `${rough(r.middle.roomTax)} a year` },
  ];
  return (
    <div className="text-foreground overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-muted-foreground text-xs">
          <tr className="border-b">
            <th className="sr-only">Figure</th>
            <Th>Girdwood only</Th>
            <Th>The whole Muni</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name} className="border-b">
              <th scope="row" className="py-2 pr-2 text-left align-top font-normal">
                {row.name} {row.about && <InfoTip label={row.name} word="(how)" text={row.about} />}
              </th>
              <Td>{row.show(here)}</Td>
              <Td>{row.show(all)}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** Whole policies to start from. */
const base: Omit<Policy, 'scope'> = {
  formula: DEFAULTS.formula, percent: DEFAULTS.percent, amount: DEFAULTS.amount, levies: DEFAULTS.levies, covers: DEFAULTS.covers, who: DEFAULTS.who, max: DEFAULTS.max, years: DEFAULTS.years,
};
const IDEAS: { name: string; about: string; policy: Omit<Policy, 'scope'> }[] = [
  { name: 'The dwelling’s building value tax-free', about: 'All levies, 3 years', policy: base },
  { name: 'Only the service area’s taxes', about: 'The same, without school and Muni-wide taxes', policy: { ...base, levies: 'local' } },
  { name: 'The whole building tax-free', about: 'All levies, 3 years, even when one apartment in it is converted', policy: { ...base, covers: 'structure' } },
  { name: 'One payment of $8,000', about: 'Like Truckee’s', policy: { ...base, formula: 'cash', amount: 8000, years: 1 } },
  { name: '$15,000 a year', about: 'Cash, 3 years', policy: { ...base, formula: 'cash', amount: 15000 } },
];

const Ideas: FC<{ dwellings: Dwelling[]; settings: Settings; onTry: (change: Partial<Settings>) => void }> = ({ dwellings, settings, onTry }) => {
  const rows = useMemo(
    () => IDEAS.map((idea) => ({ idea, by: (['girdwood', 'muni'] as const).map((scope) => ({ scope, results: resultsOf(dwellings, { ...settings, ...idea.policy, scope }) })) })),
    [dwellings, settings],
  );
  return (
    <div className="text-foreground overflow-x-auto">
      <table className="w-full min-w-[40rem] text-sm">
        <thead className="text-muted-foreground text-xs">
          <tr className="border-b">
            <th scope="col" className="py-1.5 text-left align-bottom font-medium">
              Idea
            </th>
            <th scope="col" className="py-1.5 pl-3 text-left align-bottom font-medium">
              Where
            </th>
            <Th>Long-term rentals added</Th>
            <Th>Benefits in all</Th>
            <Th>For each long-term rental added</Th>
            <Th>On a Girdwood dwelling’s bill, a year</Th>
          </tr>
        </thead>
        {rows.map(({ idea, by }) => (
          <tbody key={idea.name} className="border-b">
            {by.map(({ scope, results }, i) => {
              const { middle } = results;
              return (
                <tr key={scope}>
                  {i === 0 && (
                    <th rowSpan={2} scope="rowgroup" className="max-w-56 py-2 pr-2 text-left align-top font-medium">
                      {idea.name}
                      <span className="text-muted-foreground block text-xs font-normal">{idea.about}</span>
                    </th>
                  )}
                  <td className="py-2 pl-3 align-top">
                    <button type="button" onClick={() => onTry({ ...idea.policy, scope })} title="Load this policy" className="text-primary whitespace-nowrap underline">
                      {scope === 'girdwood' ? 'Girdwood' : 'Muni'}
                    </button>
                  </td>
                  <Td>
                    <span className="whitespace-nowrap">
                      {about(middle.added)} <span className="text-muted-foreground text-xs">({range(results)})</span>
                    </span>
                  </Td>
                  <Td>{rough(middle.cost * idea.policy.years)}</Td>
                  <Td>{middle.costPerAdded === null ? '—' : rough(middle.costPerAdded * idea.policy.years)}</Td>
                  <Td>{small(addedToHome(middle, 'girdwood'))}</Td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
};
