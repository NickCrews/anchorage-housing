import type { FC } from 'react';

import { DEFAULT_SETTINGS } from '@anchorage-housing/price-model/settings';

import { int, longDate, money, monthName } from '../../format';
import { MethodLink } from '../../methods/MethodLink';
import type { PostsRead } from '../../queries/offers';
import { Bars } from '../charts';
import { Chart, Part } from '../Report';
import type { Steps } from './figures';

const [LOWEST, HIGHEST] = DEFAULT_SETTINGS.rentRange;

/** Where the ads come from, and how posts become the figures above. */
export const Method: FC<{ read: PostsRead; steps: Steps }> = ({ read, steps }) => (
  <Part
    id="method"
    title="Where do these rents come from?"
    answer={
      <>
        <p>
          I'm Nick Crews, and I make this site. No public record shows what each home rents for, so I joined {int(read.group_count)} Facebook groups across the state where people advertise housing. Some are only for housing, and others are for a town's news or for buying and selling.
          I collected their posts with a scraper{read.since !== null && `, going back to ${monthName(read.since)}`}, and the housing ads that searches of Facebook Marketplace found.
          {read.until !== null && ` The latest were collected on ${longDate(read.until)}.`}
        </p>
        <p>
          That came to {int(read.posts)} posts, {int(read.marketplace)} of them from Marketplace. A post shared to several groups is counted in each.
        </p>
      </>
    }
  >
    <ol className="max-w-3xl list-decimal space-y-3 pl-5 leading-relaxed">
      <li>
        <b>Read each post.</b> Everyone writes an ad their own way, so an AI model reads each one and notes what is offered, the rent, the bedrooms, the kind of building and the place. It is told to leave out what the post doesn't say, not to guess. {int(read.wordless)} posts have no words we could read, such as a
        photo of a flyer, and are left out.
      </li>
      <li>
        <b>Keep the places for rent.</b> Homes for sale, people looking for a place, and posts about other things are left out. One post can offer several places.
      </li>
      <li>
        <b>Keep the rents we can believe.</b> An ad needs a monthly rent from {money(LOWEST)} to {money(HIGHEST)}. Many give no rent, and one outside that range is probably a mistake or another kind of offer.
      </li>
      <li>
        <b>Keep the Municipality of Anchorage.</b> An ad belongs to the town it names, or else to the town its group is for. The groups elsewhere matter because people post Anchorage homes in them too.
      </li>
      <li>
        <b>Count each home once.</b> The same ad is often posted in several groups, week after week. Ads with the same words, or the same place, rent and size, count once, at the latest rent. Some repeats still get through.
      </li>
      <li>
        <b>Find it on the map.</b> When an ad has a street address, the Muni's address search gives its location and community council.
      </li>
    </ol>
    <Chart title="Places offered for rent, after each step">
      <Bars
        rows={[
          { key: 'offered', name: 'Offered for rent', value: steps.offered, text: int(steps.offered), tip: 'Every home or room offered for rent in the posts, anywhere in Alaska.' },
          { key: 'priced', name: 'With a rent we can believe', value: steps.priced, text: int(steps.priced), tip: `Those that ask from ${money(LOWEST)} to ${money(HIGHEST)} a month.` },
          { key: 'muni', name: 'In the Municipality', value: steps.inMuni, text: int(steps.inMuni), tip: `Those in the Municipality of Anchorage. The few posted before ${DEFAULT_SETTINGS.postedSince?.slice(0, 4)} are left out here too.` },
          { key: 'counted', name: 'Each home once', value: steps.counted, text: int(steps.counted), tip: 'The ads this page shows, homes and rooms together.' },
        ]}
      />
    </Chart>
    <div className="max-w-3xl space-y-3 leading-relaxed">
      <p>
        The collection has gaps. I can't be sure that Facebook showed the scraper every post in a group, and Marketplace shows only the ads that are up when it is searched, mostly without the date they were posted. So these are many of the ads, not all of them.
      </p>
      <p>
        The database has what was read in each post, a few words of it as evidence and a link to it, but not its full text, its photos, or who wrote it. The same ads are used to <MethodLink method="prices">estimate the rent at any address</MethodLink>.
      </p>
    </div>
  </Part>
);
