import type { FC } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { B, Figure, Part } from '../components/Explainer';
import { axisProps, tooltipProps } from '../components/ui';
import { int, longDate, pct1, shortDate } from '../format';
import { LISTINGS_BY_ID_SQL, REGISTRATION_MIX_SQL, type Mix } from '../queries/coverage';
import { REGISTRATIONS_SQL } from '../queries/dwellings';
import { useQuery } from '../records/sql';
import { Bars, BLUE, GREY, Key, ORANGE } from '../reports/charts';
import { Stat } from '../reports/Report';
import { REPO_URL } from '../site/links';
import { airbnbShare, DROPPED_AFTER, SAMPLE, SAMPLE_DATES, SAMPLED, shareRange, VRBO_LISTINGS } from './evidence';

const BOTH = SAMPLE.now.count / SAMPLED;
const [LEAST, MOST] = shareRange(SAMPLE.now.count, SAMPLED).map(airbnbShare) as [number, number];
const MISSING = { count: SAMPLED - SAMPLE.now.count, withId: SAMPLE.until.withId + SAMPLE.never.withId };

/** How much of the short-term rental market the Airbnb data covers, and what it can stand in for. */
export const CoverageMethod: FC = () => {
  const [registered] = useQuery(REGISTRATIONS_SQL).previous;
  const share = registered ? 1 - Number(registered.elsewhere) / Number(registered.active) : null;
  return (
    <article className="mx-auto max-w-3xl">
      <p className="text-muted-foreground text-lg leading-relaxed">
        We read every short-term rental we can find on Airbnb, and none on Vrbo, other sites or by direct booking. So what do we miss?
        Nobody has a full list to check against, but two partial ones give a good idea.
      </p>
      <dl className="mt-8 grid gap-6 sm:grid-cols-2">
        <Stat value={pct1(share)} label="of the Muni's active registrations are on Airbnb" note="Likely more of those being rented, since some are idle" />
        <Stat value={`About ${pct1(airbnbShare(BOTH))}`} label="of the listings on Airbnb or Vrbo are on Airbnb" note={`Likely ${pct1(LEAST)} to ${pct1(MOST)}, from a small sample`} />
      </dl>

      <Part n={1} title="Against the Muni's registrations">
        <p>
          Every short-term rental must be registered with the Muni, whichever site it uses.
          {registered && (
            <>
              {' '}
              Of {int(Number(registered.active))} active registrations, <B>{int(Number(registered.active) - Number(registered.elsewhere))} are on an active Airbnb listing</B>, by the id it
              shows or a match a reviewer made. The other {int(Number(registered.elsewhere))} may be on another site, booked directly, on Airbnb with no id or a wrong one, or not rented now.
            </>
          )}{' '}
          We can't tell which. This says nothing about rentals that never registered.
        </p>
      </Part>

      <Part n={2} title="Against Vrbo">
        <p>
          Vrbo is the next largest site we know of, with about {int(VRBO_LISTINGS)} rentals in and around Anchorage by its own count. We read {SAMPLED} of them, found with a web search,
          and looked for each on Airbnb by its registration id, title, host and place.
        </p>
        <Figure>
          <Bars
            max={SAMPLED}
            rows={[
              { key: 'now', name: 'On Airbnb now', ...told(SAMPLE.now.count), tip: 'An active Airbnb listing shows the same registration id, or has the same host and place.' },
              { key: 'until', name: 'Until September', ...told(SAMPLE.until.count), tip: 'We saw it on Airbnb until September 30, 2026, and not since.' },
              { key: 'never', name: 'Not found', ...told(SAMPLE.never.count), tip: 'We found no Airbnb listing of it since we began in September 2026. Some may be there under another name.' },
            ]}
          />
        </Figure>
        <p>
          If half of Vrbo's rentals are on Airbnb too, <B>Airbnb has about {pct1(airbnbShare(BOTH))} of the listings on either site</B>. That is rough: the sample is small and was not drawn at
          random, some Vrbo pages may be for rentals that no longer take guests, and Vrbo's count may include places outside the Muni.
        </p>
      </Part>

      <Part n={3} title="Airbnb dropped listings that Vrbo kept">
        <p>
          In one day, after {longDate(Date.parse(DROPPED_AFTER))}, most Airbnb listings that showed no registration id disappeared. We don't know that Airbnb removed them for that, but few others
          went. In the sample, {SAMPLE.until.count} Vrbo listings were on Airbnb until that day, and none of them shows an id on Vrbo.
        </p>
        <Figure>
          <ByRegistrationId />
        </Figure>
        <p>
          So the two sites differ most on registration. Of the {MISSING.count} sampled rentals not on Airbnb now, <B>{MISSING.withId} shows an id</B> on Vrbo. A rental can be registered and not show it, so this
          is no count of rentals breaking the rules.
        </p>
      </Part>

      <Part n={4} title="Are the ones we miss like the ones we see?">
        <p>Mostly. These are active registrations, those on Airbnb against the others, and the share of each that is:</p>
        <Figure>
          <MixTable />
        </Figure>
        <p>
          This compares only registered rentals, and some of those not on Airbnb are idle. Vrbo also rents only whole places, so the rooms on Airbnb have no match there.
        </p>
      </Part>

      <Part n={5} title="What Airbnb can stand in for">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <B>Good for shares and patterns</B>: which neighborhoods have short-term rentals, in what buildings, and who owns them.
          </li>
          <li>
            <B>Too low for totals.</B> Our counts leave out the short-term rentals that are only elsewhere, with their guests and earnings.
            But don't simply scale them up: many Vrbo rentals are also on Airbnb, where a night booked on Vrbo shows as closed.
          </li>
          <li>
            <B>Poor for registration.</B> Nearly every Airbnb listing now shows an id, which says little about rentals on other sites.
          </li>
          <li>
            <B>Poor for change around the start of October 2026.</B> A drop in Airbnb listings then is not a drop in short-term rentals. Some stayed on Vrbo.
          </li>
          <li>
            <B>Untested for prices and nights booked.</B> We could not read those from Vrbo.
          </li>
        </ul>
      </Part>

      <div className="mt-12 border-t pt-6 text-sm">
        <a href={`${REPO_URL}/tree/main/docs/research/vrbo`} className="underline" target="_blank" rel="noreferrer">
          The Vrbo sample, and how it was matched
        </a>
      </div>
      <p className="text-muted-foreground mt-4 text-xs">The Vrbo sample was read {SAMPLE_DATES}. Parts 1 and 4, and the chart in part 3, show the latest data.</p>
    </article>
  );
};

const told = (count: number) => ({ value: count, text: `${count} of ${SAMPLED}`, note: pct1(count / SAMPLED) });

/** Airbnb listings with and without a registration id, on each day we looked. */
const ByRegistrationId: FC = () => {
  const days = useQuery(LISTINGS_BY_ID_SQL).previous;
  return (
    <>
      <div className="text-muted-foreground mb-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
        <Key mark={<span className="h-0.5 w-5" style={{ background: BLUE }} />}>Airbnb listings that show a registration id</Key>
        <Key mark={<span className="h-0.5 w-5" style={{ background: ORANGE }} />}>Those that show none</Key>
      </div>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={days} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="day" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={shortDate} minTickGap={40} {...axisProps} />
            <YAxis tickFormatter={int} width={44} {...axisProps} />
            <Tooltip {...tooltipProps} cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeWidth: 1 }} formatter={(value: number, name: string) => [int(value), name]} labelFormatter={(day: number) => longDate(day)} />
            <Line name="Show an id" dataKey="with_id" stroke={BLUE} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line name="Show none" dataKey="without_id" stroke={ORANGE} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
};

const KINDS: { key: Exclude<keyof Mix, 'on_airbnb' | 'n'>; name: string }[] = [
  { key: 'girdwood', name: 'In Girdwood' },
  { key: 'center', name: 'In Downtown, South Addition or Fairview' },
  { key: 'house', name: 'On a lot with one home' },
  { key: 'condo', name: 'A condo' },
  { key: 'apartments', name: 'On a lot with 5 or more homes' },
  { key: 'owner_home', name: "On a lot its owner claims as their home" },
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
          <th className="py-2 font-normal">Registrations with a known lot</th>
          <th className="w-28 py-2 text-right font-normal">
            <Key mark={<span className="h-2.5 w-2.5 rounded-sm" style={{ background: BLUE }} />}>On Airbnb</Key>
          </th>
          <th className="w-28 py-2 text-right font-normal">
            <Key mark={<span className="h-2.5 w-2.5 rounded-sm" style={{ background: GREY }} />}>Not on it</Key>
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
