import type { FC } from 'react';

import { B, Figure, Part } from '../components/Explainer';
import { int, pct1 } from '../format';
import { REGISTRATION_MIX_SQL, type Mix } from '../queries/coverage';
import { REGISTRATIONS_SQL } from '../queries/dwellings';
import { useQuery } from '../records/sql';
import { Bars, Key } from '../reports/charts';
import { BLUE, GREY } from '../reports/colors';
import { Stat } from '../reports/Report';
import { REPO_URL } from '../site/links';
import { AIRBNB_WHOLE_HOMES, airbnbShare, SAMPLE, SAMPLE_DATES, SAMPLED, SHARE_RANGE, VRBO_LISTINGS } from './evidence';

const BOTH = SAMPLE.now.count / SAMPLED;
const MISSING = { count: SAMPLED - SAMPLE.now.count, withId: SAMPLE.earlier.withId + SAMPLE.never.withId };

/** How much of the short-term rental market the Airbnb data covers, and what it can stand in for. */
export const CoverageMethod: FC = () => {
  const [registered] = useQuery(REGISTRATIONS_SQL).previous;
  const share = registered ? 1 - Number(registered.elsewhere) / Number(registered.active) : null;
  return (
    <article className="mx-auto max-w-3xl">
      <p className="text-muted-foreground text-lg leading-relaxed">
        We read every short-term rental we can find on Airbnb. We don't read Vrbo or other sites, and can't see rentals booked directly.
        Nobody has a full list to check against, but two partial ones give an idea of what we miss.
      </p>
      <dl className="mt-8 grid gap-6 sm:grid-cols-2">
        <Stat value={`About ${pct1(airbnbShare(BOTH))}`} label="of the listings on Airbnb or Vrbo are on Airbnb" note={`Could be ${SHARE_RANGE}`} />
        <Stat value={pct1(share)} label="of the Muni's active registrations are on Airbnb" note="Some of the rest are probably not being rented" />
      </dl>
      <p className="text-muted-foreground mt-4 text-sm">These measure different things: the first is of listings on two sites, the second of registered rentals. Neither is a share of all short-term rentals.</p>

      <Part n={1} title="What our data can and can't tell you">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <B>Reasonable for broad patterns among registered rentals</B>, such as which parts of the Muni have the most. Less so for small areas, large apartment buildings, or how many owners
            live on the parcel. We have not compared Vrbo's listings directly.
          </li>
          <li>
            <B>Too low for totals.</B> Our counts leave out the short-term rentals that are only elsewhere, with their guests and earnings.
            But don't simply scale them up: many Vrbo listings are also on Airbnb, where a night booked on Vrbo shows as closed.
          </li>
          <li>
            <B>Poor for registration.</B> Whether Airbnb listings show a registration id says little about listings on other sites.
          </li>
          <li>
            <B>Untested for prices and nights booked.</B> We could not read those from Vrbo.
          </li>
        </ul>
      </Part>

      <Part n={2} title="About half of the Vrbo listings we checked are on Airbnb too">
        <p>
          Vrbo is the next largest site we know of, with about {int(VRBO_LISTINGS)} listings in and around Anchorage by its own count. We read {SAMPLED} of them, found with a web search,
          and looked for each on Airbnb by its registration id, title, host and place.
        </p>
        <Figure>
          <Bars
            max={SAMPLED}
            rows={[
              { key: 'now', name: 'On Airbnb now', marks: [told(SAMPLE.now.count, 'An active Airbnb listing shows the same registration id, or has the same host and place.')] },
              { key: 'earlier', name: 'On Airbnb earlier', marks: [told(SAMPLE.earlier.count, 'We once saw it on Airbnb, but it was gone when we read the sample.')] },
              { key: 'never', name: 'Not found', marks: [told(SAMPLE.never.count, 'We never found an Airbnb listing of it. Some may be there under another name.')] },
            ]}
          />
        </Figure>
        <p>
          If {pct1(BOTH)} of all Vrbo's listings are on Airbnb too, <B>Airbnb has about {pct1(airbnbShare(BOTH))} of the listings on either site</B>, or about{' '}
          {pct1(airbnbShare(BOTH, AIRBNB_WHOLE_HOMES))} counting only those of a whole dwelling, which are all Vrbo has. These are listings, not dwellings: one dwelling can have several.
        </p>
        <p>
          It is a rough figure. The sample is small and was not drawn at random, we may have missed matches, some Vrbo listings may no longer take guests, and Vrbo's count may
          include places outside the Muni. Allowing for a small sample and an uncertain count, the share could be {SHARE_RANGE}.
        </p>
        <p>
          <B>The Vrbo listings we miss rarely show a registration id</B>: {MISSING.withId} of these {MISSING.count} does. A rental can be registered and not show it, so this is no count of rentals
          breaking the rules.
        </p>
      </Part>

      <Part n={3} title="Most registered rentals are on Airbnb">
        <p>
          Every short-term rental must be registered with the Muni, whichever site it uses.
          {registered && (
            <>
              {' '}
              Of {int(Number(registered.active))} active registrations, <B>{int(Number(registered.active) - Number(registered.elsewhere))} are on an active Airbnb listing</B>, because the listing shows the
              id or we matched it. The other {int(Number(registered.elsewhere))} may be on another site, booked directly, on Airbnb with no id or a wrong one, or not being rented.
            </>
          )}{' '}
          We can't tell which. This says nothing about rentals that never registered.
        </p>
      </Part>

      <Part n={4} title="Are registered rentals off Airbnb like those on it?">
        <p>Broadly, but not in every way. This is the share of each group that is:</p>
        <Figure>
          <MixTable />
        </Figure>
        <p>
          Those not on Airbnb are not a sample of Vrbo: some are not being rented, and most of the Vrbo listings we miss show no registration, so they may not be here at all.
        </p>
      </Part>

      <div className="mt-12 border-t pt-6 text-sm">
        <a href={`${REPO_URL}/tree/main/docs/research/vrbo`} className="underline" target="_blank" rel="noreferrer">
          The Vrbo sample, and how it was matched
        </a>
      </div>
      <p className="text-muted-foreground mt-4 text-xs">The Vrbo sample was read {SAMPLE_DATES}. The registration figures are the latest.</p>
    </article>
  );
};

const told = (count: number, means: string) => ({ value: count, text: `${count} of ${SAMPLED}`, note: pct1(count / SAMPLED), tip: `${pct1(count / SAMPLED)} of the sample. ${means}` });

const KINDS: { key: Exclude<keyof Mix, 'on_airbnb' | 'n'>; name: string }[] = [
  { key: 'girdwood', name: 'In Girdwood' },
  { key: 'downtown', name: 'In Downtown' },
  { key: 'fairview', name: 'In Fairview' },
  { key: 'house', name: 'A house on a parcel of its own' },
  { key: 'condo', name: 'A condo' },
  { key: 'apartments', name: 'On a parcel with 5 or more dwellings' },
  { key: 'owner_home', name: 'On a parcel its owner claims as their primary residence' },
  { key: 'owner_away', name: 'Owned by someone whose mail goes outside Alaska' },
];

const MixTable: FC = () => {
  const groups = useQuery(REGISTRATION_MIX_SQL).previous as unknown as Mix[];
  const [on, off] = [groups.find((g) => g.on_airbnb), groups.find((g) => !g.on_airbnb)];
  if (!on || !off) return null;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-muted-foreground border-b text-left text-xs">
          <th className="py-2 font-normal">Registrations with a known parcel</th>
          <th className="w-28 py-2 text-right font-normal">
            <Key mark={<span className="h-2.5 w-2.5 rounded-sm" style={{ background: BLUE }} />}>On Airbnb</Key>
          </th>
          <th className="w-28 py-2 text-right font-normal">
            <Key mark={<span className="h-2.5 w-2.5 rounded-sm" style={{ background: GREY }} />}>Not on Airbnb</Key>
          </th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {KINDS.map(({ key, name }) => (
          <tr key={key} className="border-b">
            <td className="py-2 pr-3">{name}</td>
            <td className="py-2 text-right font-semibold">{pct1(on[key])}</td>
            <td className="py-2 text-right font-semibold">{pct1(off[key])}</td>
          </tr>
        ))}
        <tr className="text-muted-foreground">
          <td className="py-2">Registrations</td>
          <td className="py-2 text-right">{int(on.n)}</td>
          <td className="py-2 text-right">{int(off.n)}</td>
        </tr>
      </tbody>
    </table>
  );
};
