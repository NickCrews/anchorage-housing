import type { FC, ReactNode } from 'react';

import { InfoTip } from '../components/InfoTip';

/** The word "dwelling", in the form the sentence needs, which explains itself on hover, focus or a tap. */
export const DwellingTip: FC<{ word?: string }> = ({ word = 'dwellings' }) => (
  <InfoTip
    label="Dwelling"
    word={word}
    text="A dwelling is a house, apartment, cabin or accessory unit that someone could live in long term, with its own place to sleep, eat, cook and wash. We count each one once, however many listings it has, even if only a room in it is listed."
  />
);

/** The word "people", which explains who is counted in a group. */
export const PeopleTip: FC<{ word?: string }> = ({ word = 'people' }) => (
  <InfoTip label="Who is counted in a group" word={word}>
    <p>A group includes every person or company who owns or runs at least one of its dwellings, even if the rest of their dwellings are somewhere else.</p>
    <p className="mt-1.5">
      <b className="font-medium">Example:</b> someone with one dwelling in Girdwood and two in Spenard counts once under Girdwood and once under Spenard. Because the same person can be in several columns, the
      columns don't add up to a total.
    </p>
  </InfoTip>
);

/** The word "operator". */
export const OperatorTip: FC<{ word?: string }> = ({ word = 'operator' }) => (
  <InfoTip label="Operator" word={word}>
    <p>An operator is a person or company that runs a listing, either as its host or as a co-host that Airbnb names on it. That can be the owner, a relative, a friend or a property management company.</p>
  </InfoTip>
);

/** A made-up case that shows how something is counted. */
export const Example: FC<{ children: ReactNode }> = ({ children }) => (
  <p className="bg-muted/50 rounded-md border p-3">
    <b className="font-semibold">Example:</b> {children}
  </p>
);
