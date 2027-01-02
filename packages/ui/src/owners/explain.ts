import { int, pct1 } from '../format';
import { areaOf } from '../reports/areas';
import { ALL, type Group, KINDS, LARGE_AREAS, type Rule } from './figures';

/** What one figure says, in a sentence with its numbers, and a made-up case that would be counted in it. */
export interface Explained {
  text: string;
  example?: string;
}

/** `47% (716)`, as the subject of a sentence. */
const part = (n: number, of: number) => (n === 0 ? 'none' : `${n / of < 0.005 ? 'under 1%' : pct1(n / of)} (${int(n)})`);

/** Where the group's dwellings are, such as `in Girdwood`. */
const placeOf = (g: Group) => LARGE_AREAS.find((a) => a.id === g.pick.area)?.within ?? `in ${g.pick.area}`;
const kindOf = (g: Group) => KINDS.flatMap((k) => k.kinds).find((k) => k.id === g.pick.kind)?.phrase ?? '';

/** The group's dwellings, such as `listed dwellings in Girdwood booked 10 or more nights a month`. */
export const those = (g: Group, known = false) => ['listed dwellings', placeOf(g), kindOf(g), known ? 'with a known owner' : ''].filter(Boolean).join(' ');

/** The group in a sentence, after "in", such as `Girdwood (listed whole)`. */
export const nameOf = (g: Group) => areaOf(g.pick.area).name + (kindOf(g) && ` (${kindOf(g)})`);

/** What a chapter's shares are of. */
export type Grain = 'dwelling' | 'owner' | 'operator';

/** A figure in a chapter: how many of its dwellings, owners or operators `says` is true of. */
export const answer = (g: Group, grain: Grain, n: number, of: number, says: string): string =>
  `Of the ${int(of)} ${grain === 'dwelling' ? those(g, true) : `${grain}s of ${those(g)}`}, ${part(n, of)} ${says}.`;

export const dwellingCount = (g: Group): Explained => ({
  text: `Of the ${int(g.stock)} dwellings ${placeOf(g)}, ${g.stock ? ((100 * g.dwellings.length) / g.stock).toFixed(1) : 0}% (${int(g.dwellings.length)}) are ${
    g.pick.kind === ALL ? 'listed on Airbnb' : `listed dwellings ${kindOf(g)}`
  }.`,
  example: 'A house with two listings, one for the whole house and one for a room, counts once.',
});
export const listingCount = (g: Group, listings: number): Explained => ({
  text: `The ${int(g.dwellings.length)} ${those(g)} have ${int(listings)} listings on Airbnb between them.`,
  example: 'A house listed both whole and by the room has two listings.',
});
export const peopleCount = (g: Group, inMuni: number): Explained => ({
  text: `${int(g.people.length)} people and companies own or run at least one of the ${int(g.dwellings.length)} ${those(g)}. ${int(inMuni)} of them are people who live in the Muni.`,
  example: 'An owner who hosts their own condo is one person. If they hire a company to co-host it, they and the company are two.',
});

export const affected = (g: Group, rule: Rule, n: number, people: number): Explained => ({
  text: `If ${rule.clause}, ${part(n, g.known.length)} of the ${int(g.known.length)} ${those(g, true)} would not be allowed as they are rented today.${
    n ? ` ${int(people)} people and companies own or run one it would affect.` : ''
  }`,
  example: rule.example,
});

/** Who is and is not in what a chapter's shares are of. */
export const whole = (g: Group, grain: Grain): Explained => {
  const unknown = g.dwellings.length - g.known.length;
  if (grain === 'dwelling')
    return {
      text: `We know the owner of ${int(g.known.length)} ${those(g)}, and the shares are of those.${unknown ? ` Another ${int(unknown)} are left out because we don’t know who owns them.` : ''}`,
    };
  const [n, does] = grain === 'owner' ? [g.owners.length, 'own'] : [g.operators.length, 'run'];
  return {
    text: `${int(n)} people and companies ${does} at least one of the ${those(g)}, and the shares are of them, wherever they live. People who live ${placeOf(g)} but ${does} none of these dwellings are not included.`,
    example: `Someone in Seattle who ${does}s a listed dwelling ${placeOf(g)} is included, but their neighbor in Seattle, who rents out nothing, is not.`,
  };
};

export const LISTINGS: Explained = {
  text: 'A listing is one page that a guest can book. Those counted here are all on Airbnb, and a single dwelling can have several.',
  example: 'A house offered whole, and also room by room, is one dwelling with several listings.',
};
