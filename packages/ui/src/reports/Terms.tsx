/** Words the reports on all housing use in a sentence, which explain themselves on hover, focus or a tap. */
import type { FC } from 'react';

import { InfoTip } from '../components/InfoTip';

const term =
  (label: string, usual: string, text: string): FC<{ word?: string }> =>
  ({ word = usual }) => <InfoTip label={label} word={word} text={text} />;

export const MiddleTip = term('The middle one', 'middle', 'Line them all up from the lowest to the highest and take the one in the middle: half are lower and half are higher. Unlike an average, a few very expensive ones don’t pull it up.');

export const ParcelTip = term('Parcel', 'parcel', 'A piece of land with what is built on it, or a single condo, that the Muni records and taxes as one, with one owner and one tax bill. A house and its lot are usually one parcel. An apartment building is one parcel however many apartments it has, and each condo is a parcel of its own.');

export const NeighborhoodTip = term('Neighborhood', 'neighborhoods', 'The neighborhoods here are the areas of the Muni’s community councils, such as Spenard, Fairview or Girdwood.');

export const AppraisedTip = term('Appraised value', 'appraised', 'What the Muni’s appraisers think a parcel would sell for on January 1, land and buildings together. It is an opinion: no public record in Alaska shows what dwellings sell for.');

export const TaxableTip = term('Taxable value', 'taxable value', 'The part of a parcel’s appraised value that is taxed, once exemptions are taken off. A dwelling appraised at $400,000 with a $75,000 exemption has a taxable value of $325,000.');

export const ExemptionTip = term('Exemption', 'exemptions', 'Value the law says is not taxed. Governments, churches and charities usually pay nothing on what they own. People who live in a dwelling they own can take part of its value off, and older people and disabled veterans can take off more.');

export const TaxBaseTip = term('Tax base', 'tax base', 'The taxable value of every parcel in an area, added up. With a larger tax base, the same tax rate raises more money.');

export const MillTip = term('Mill', 'mills', 'The unit tax rates are set in. One mill is $1 of tax a year for each $1,000 of taxable value, so a dwelling with a taxable value of $400,000 pays $400 a year for each mill.');

export const LevyTip = term('Levy', 'levy', 'A property tax charged for one purpose, such as schools or police. A tax bill adds up several.');

export const ServiceAreaTip = term('Service area', 'service area', 'A part of the Muni that gets a service, such as road plowing or fire protection, and pays for it with a levy of its own.');

export const DeedTip = term('Deed', 'deed', 'The document that passes a parcel from one owner to the next. It is recorded when a dwelling is sold, given away, or moved into a trust.');
