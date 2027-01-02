import { useMemo, type FC, type ReactNode } from 'react';

import type { OfferRow } from '@anchorage-housing/price-model/rows';
import { DEFAULT_SETTINGS } from '@anchorage-housing/price-model/settings';

import { B, Figure, Part } from '../../components/Explainer';
import { Loading } from '../../components/Loading';
import { int, longDate, money, monthName } from '../../format';
import { useRows } from '../../lib/query';
import { MethodLink } from '../../methods/MethodLink';
import { GROUPS_READ_SQL, type GroupRead } from '../../queries/offers';
import { Bars } from '../charts';
import { Chart } from '../Report';
import { RENT_ROWS_SQL, stepsOf, totalsOf, type Steps } from './figures';
import { GroupTable } from './GroupTable';

const [LOWEST, HIGHEST] = DEFAULT_SETTINGS.rentRange;

/** Where the rent report's ads come from, and which posts count as one. */
export const AdsMethod: FC = () => {
  const offers = useRows<OfferRow>(RENT_ROWS_SQL);
  const groups = useRows<GroupRead>(GROUPS_READ_SQL);
  const steps = useMemo(() => stepsOf(offers.rows), [offers.rows]);
  const error = offers.error ?? groups.error;
  if (error) return <p className="text-destructive mx-auto max-w-3xl text-sm">{error.message}</p>;
  if (offers.isLoading || groups.isLoading)
    return (
      <div className="h-48">
        <Loading message="Reading the advertisements" />
      </div>
    );
  return <Explained groups={groups.rows} steps={steps} />;
};

const Explained: FC<{ groups: GroupRead[]; steps: Steps }> = ({ groups, steps }) => {
  const read = totalsOf(groups);
  const parts: { title: string; text: ReactNode }[] = [
    {
      title: 'Collect the posts',
      text: (
        <>
          <p>
            Some of the groups are only for housing, and others are for a town's news or for buying and selling. Anyone on Facebook can see the posts in some, and I had to join others to see theirs. I collected their posts with a scraper{read.since !== null && `, going back to ${monthName(read.since)}`}, and the housing ads that searches of Facebook Marketplace found.
            {read.until !== null && ` The latest were collected on ${longDate(read.until)}.`}
          </p>
          <p>
            That came to {int(read.posts)} posts, {int(read.marketplace)} of them from Marketplace. The scraper skips many posts that aren't about housing, and those aren't counted. A post shared to several groups is counted in each.
          </p>
          <Figure>
            <Chart
              title="What we read of each group"
              note="“Read back to” is the earliest date the scraper asked for, and the posts it found can start later. A few posts from before the earliest of those dates turned up too, and the first post leaves them out. Some posts have no date, so a group can go back further than its first post says. Groups where we found no posts aren't listed. Marketplace has no dates here because most of its ads don't show one. Places for rent are counted before leaving any out."
            >
              <GroupTable groups={groups} />
            </Chart>
          </Figure>
        </>
      ),
    },
    {
      title: 'Read each one',
      text: (
        <>
          <p>
            Everyone writes an ad their own way, so an AI model reads each post and notes what is offered, the rent, the bedrooms, the kind of building and the place. It is told to leave out what the post doesn't say, not to guess.
          </p>
          <p>{int(read.wordless)} posts came without any words to read, as a shared post or a photo of a flyer can, and are left out.</p>
        </>
      ),
    },
    {
      title: 'Keep the ads that count',
      text: (
        <>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <B>Places for rent.</B> Dwellings for sale, people looking for a place, and posts about other things are left out. One post can offer several places.
            </li>
            <li>
              <B>Rents we can believe.</B> An ad needs a monthly rent from {money(LOWEST)} to {money(HIGHEST)}. Many give no rent, and one outside that range is probably a mistake or another kind of offer.
            </li>
            <li>
              <B>The Municipality of Anchorage.</B> An ad belongs to the town it names, or else to the town its group is for. The groups elsewhere matter because people post Anchorage dwellings in them too.
            </li>
            <li>
              <B>Each dwelling once.</B> The same ad is often posted in several groups, week after week. Ads with the same words, or the same place, rent, size and kind of building, count once, at the latest rent. Some repeats still get through.
            </li>
          </ul>
          <Figure>
            <Chart title="Places offered for rent, after each step">
              <Bars
                rows={[
                  { key: 'offered', name: 'Offered for rent', marks: [{ value: steps.offered, text: int(steps.offered), tip: 'Every dwelling or room offered for rent in the posts, anywhere in Alaska.' }] },
                  { key: 'priced', name: 'With a rent we can believe', marks: [{ value: steps.priced, text: int(steps.priced), tip: `Those that ask from ${money(LOWEST)} to ${money(HIGHEST)} a month.` }] },
                  { key: 'muni', name: 'In the Muni', marks: [{ value: steps.inMuni, text: int(steps.inMuni), tip: `Those in the Municipality of Anchorage. The few posted before ${DEFAULT_SETTINGS.postedSince?.slice(0, 4)} are left out here too.` }] },
                  { key: 'counted', name: 'Each dwelling once', marks: [{ value: steps.counted, text: int(steps.counted), tip: 'The ads the rent report shows, dwellings and rooms together.' }] },
                ]}
              />
            </Chart>
          </Figure>
        </>
      ),
    },
    {
      title: 'Find them on the map',
      text: <p>When an ad has a street address, the Muni's address search gives its location and community council.</p>,
    },
    {
      title: 'What could be missing',
      text: (
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <B>Posts we never saw.</B> I can't be sure that Facebook showed the scraper every post in a group, and Marketplace shows only the ads that are up when it is searched.
          </li>
          <li>
            <B>Signed rents.</B> A tenant may agree to less than was asked, or more.
          </li>
          <li>
            <B>Current tenants.</B> People who have not moved lately often pay less than a new tenant is asked.
          </li>
          <li>
            <B>Other advertisements.</B> Large landlords and property managers advertise on their own sites or elsewhere, and some dwellings are rented by word of mouth.
          </li>
          <li>
            <B>Condition.</B> The posts rarely say whether a dwelling is new or worn in a way we can count.
          </li>
          <li>
            <B>Mistakes in reading.</B> The AI model misreads a few posts. Some ads may be scams, with rents too low to be true.
          </li>
        </ul>
      ),
    },
    {
      title: 'What we publish',
      text: (
        <p>
          The database has what was read in each post, a few words of it as evidence and a link to it, but not its full text, its photos, or who wrote it. A link to a post in a private group opens only for its members. The same ads are used to <MethodLink method="prices">estimate the rent at any address</MethodLink>.
        </p>
      ),
    },
  ];
  return (
    <article className="mx-auto max-w-3xl">
      <p className="text-muted-foreground text-lg leading-relaxed">
        I'm Nick Crews, and I make this site. No public record shows what each dwelling rents for, so I scraped {int(read.groups)} Facebook groups across the state where people advertise housing, and Facebook Marketplace.
      </p>
      {parts.map(({ title, text }, i) => (
        <Part key={title} n={i + 1} title={title}>
          {text}
        </Part>
      ))}
    </article>
  );
};
