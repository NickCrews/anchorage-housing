/**
 * What probably happened to each case, and the records behind it, in plain
 * sentences. The text is hedged, and never says that a host broke a rule.
 */
import { digitsOff, distance, quoted, sharing, street, unitOf, type Case, type Suggestion } from './problems.ts';
import { FAR_METERS, PIN_OFFSET_METERS } from './sql.ts';

/** How sure a story is. */
export type Confidence = 'likely' | 'possible' | 'unknown';
export const CONFIDENCE: Record<Confidence, string> = { likely: 'Fairly sure', possible: 'Possible', unknown: "Can't tell" };

export interface Story {
  confidence: Confidence;
  text: string;
}

const BUILDING_LABEL: Record<string, string> = { BNB: 'bed and breakfast', PRIVATE_SUITE: 'guest suite', CONDOMINIUM: 'condo' };
/** 'BOUTIQUE_HOTEL' reads as 'a boutique hotel'. */
function buildingLabel(type: string | null): string {
  if (type === 'RV') return 'an RV';
  if (type === 'OTHER') return 'another kind of place';
  const noun = type ? (BUILDING_LABEL[type] ?? type.toLowerCase().replaceAll('_', ' ')) : 'dwelling';
  return `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`;
}

const withUnit = (place: string, unit: string) => [place, unit].filter(Boolean).join(unit.startsWith('#') ? ' ' : ', ');

/** Where a nearby registration is: '3741 Richmond Ave #10'. */
export const placeOf = (r: Suggestion) => withUnit(street(r.address), unitOf(r.license_address) || unitOf(r.address));

/** Where the registration the listing shows is. A license can give only a parcel id. */
export function registeredPlace(c: Case): string {
  if (c.place_source !== 'parcel') return withUnit(street(c.place_address) || street(c.registered_address) || 'an unknown address', unitOf(c.registered_address));
  return c.place_address ? street(c.place_address) : 'a parcel with no street address';
}

const away = (c: Case) => distance(c.distance_m);

function bestText(best: Suggestion): string {
  return `${best.registration_id}, for ${placeOf(best)}${best.listings_showing === 0 ? ', which no listing shows' : ''}`;
}

const COUNT: Record<number, string> = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five' };

/** The story of a listing that shows another place's number, whether or not its own registration is known. */
function wrongNumber(c: Case): Story {
  const { mineAt, theirsAt, mineElsewhere } = sharing(c);
  const { best } = c;
  const free = c.suggested_registrations.filter((r) => r.free);
  const oneOf = free.length > 1 ? ' It may belong to one of the registrations below.' : '';
  // With another registration that fits, already used, the listing could share it.
  const sure: Confidence = best && c.suggested_registrations.every((r) => r === best || r.free) ? 'likely' : 'possible';
  const place = registeredPlace(c);

  if (mineAt.length > 0) {
    return {
      confidence: sure,
      text:
        `This host seems to have used one registration number on more than one listing. ${c.registration_id} is for ${place}, where the host's listing ${quoted(mineAt[0]!.name)} is. ` +
        `This rental is ${away(c)} away.` +
        (best ? ` It probably has its own number: ${bestText(best)}.` : oneOf || " We found no registration that is clearly this rental's."),
    };
  }
  if (mineElsewhere.length > 0) {
    const n = mineElsewhere.length + 1;
    return {
      confidence: free.length > 0 ? 'possible' : 'unknown',
      text:
        `${COUNT[n] ?? n} listings of this host show ${c.registration_id}, and none of them is near its registered address, ${place}. ` +
        (theirsAt.length > 0 ? `The number seems to belong to a different host's listing, ${quoted(theirsAt[0]!.name)}. ` : '') +
        `The host may have copied one wrong number to all of them.` +
        (best ? ` This rental's own may be ${bestText(best)}.` : oneOf),
    };
  }
  if (theirsAt.length > 0 && free.length > 0) {
    return {
      confidence: best ? sure : 'possible',
      text:
        `The number shown, ${c.registration_id}, seems to belong to a different host's rental, ${quoted(theirsAt[0]!.name)}, at ${place}, ${away(c)} away.` +
        (best ? ` This listing may have meant ${bestText(best)}.${digitsOff(c) === 1 ? ' The two numbers differ by one digit, so it may be a typing mistake.' : ''}` : oneOf),
    };
  }
  if (free.length > 0) {
    return {
      confidence: best ? sure : 'possible',
      text:
        `The number shown is for ${place}, but Airbnb shows this rental ${away(c)} away. ` +
        (best
          ? `${best.reasons[0]!.includes('business as the number shown') ? `${quoted(best.business_name)} has registered more than one place. ` : ''}This rental's own number may be ${bestText(best)}.`
          : `${quoted(free[0]!.business_name)} has ${free.length} registrations close to this listing that no listing shows. The listing may show the wrong one of the business's numbers.`),
    };
  }
  return {
    confidence: 'unknown',
    text:
      `The number shown is for ${place}, but Airbnb shows this rental ${away(c)} away. ` +
      (theirsAt.length > 0
        ? `A different host's listing there, ${quoted(theirsAt[0]!.name)}, shows the same number, so it may be that one's. We can't tell which number this rental should show.`
        : "We can't tell why."),
  };
}

/** What probably happened, or that the records don't say. */
export function story(c: Case): Story {
  const { best } = c;
  switch (c.problem) {
    case 'far':
      return wrongNumber(c);
    case 'not-shown': {
      if (!best) return { confidence: 'possible', text: `This rental may be registered as ${c.matched_registration_id}, but the listing doesn't show that number.` };
      if (c.registration_id && c.distance_m !== null && c.distance_m > FAR_METERS) return wrongNumber(c);
      if (c.registration_id && c.license_url) {
        return {
          confidence: 'possible',
          text: `The listing shows ${c.registration_id}${c.registration_status ? `, whose status is ${c.registration_status}` : ''}. This rental may now be registered as ${bestText(best)}.`,
        };
      }
      if (c.registration_id) {
        return {
          confidence: 'likely',
          text:
            `No registration the Muni publishes has the number shown, ${c.registration_id}. ` +
            `This rental seems to be registered as ${bestText(best)}.${digitsOff(c) <= 2 ? ' The two numbers are nearly the same, so it may be a typing mistake.' : ''}`,
        };
      }
      // An owner's first name near an approximate place can be chance.
      const sure = c.listing_pin_is_exact || best.reasons.some((r) => r.includes("listing's name")) || best.distance_m <= 50;
      return {
        confidence: sure ? 'likely' : 'possible',
        text:
          `This rental ${sure ? 'seems to' : 'may'} be registered already, as ${bestText(best)}. ` +
          (c.claims_exempt ? 'But the listing says “Exempt” where the number goes. The host may not have known which to enter.' : "But the listing doesn't show the number."),
      };
    }
    case 'doubtful-exemption':
      return {
        confidence: 'unknown',
        text:
          "The listing says “Exempt” where a registration number goes. Some lodging, such as hotels, doesn't have to register, but we couldn't see from public records why this rental would be exempt." +
          (c.listing_type === 'private_room' ? ' It is a private room, and rooms in the host\'s own home generally do need a registration.' : '') +
          (best ? ` It may also be registered already, as ${bestText(best)}.` : ''),
      };
    case 'no-id':
      return {
        confidence: best ? 'possible' : 'unknown',
        text: "The listing shows no registration number. " + (best ? `It may be registered as ${bestText(best)}.` : "We can't tell whether the rental is registered."),
      };
    case 'not-on-file':
      return {
        confidence: 'possible',
        text:
          (c.registration_id!.length !== c.newest_registration_id.length
            ? `${c.registration_id} has too ${c.registration_id!.length < c.newest_registration_id.length ? 'few' : 'many'} digits to be a registration number. `
            : c.registration_id! > c.newest_registration_id
            ? `The Muni numbers registrations in order. The highest ${c.newest_registration_id.slice(3, 7)} number we have seen is ${c.newest_registration_id}, so ${c.registration_id} hasn't come up yet. `
            : `${c.registration_id} is not a number the Muni has published. `) +
          (best ? `It is probably a typing mistake, and may have been meant to be ${bestText(best)}.` : "It is probably a typing mistake. We can't tell what was meant."),
      };
    case 'lapsed':
      return {
        confidence: 'unknown',
        text: `The Muni's site gives the status of ${c.registration_id} as ${c.registration_status ?? 'neither Active nor Issued'}. ${best ? `The host may have a newer registration: ${bestText(best)}.` : 'A renewal may be in progress, or the host may have a newer registration.'}`,
      };
  }
}

/** The case in a few words, beside its kind. */
export function brief(c: Case): string {
  switch (c.problem) {
    case 'far':
      return `Airbnb shows it ${away(c)} from the registered address`;
    case 'not-shown':
      return c.best?.business_name ? `May be registered as ${quoted(c.best.business_name)}` : 'May be registered nearby';
    case 'doubtful-exemption':
      return `Listed as ${buildingLabel(c.building_type)}`;
    case 'no-id':
      return 'Nothing where the number goes';
    case 'not-on-file':
      return `Shows ${c.registration_id}`;
    case 'lapsed':
      return `${c.registration_id} is ${c.registration_status ?? 'not active'}`;
  }
}

/** Registrations near the listing that fit it equally: one, or several units of one business at one address. */
export interface Candidate {
  registrations: Suggestion[];
  best: boolean;
  place: string;
  /** Who shows them now. */
  shown: string;
  reasons: string[];
}

function shownBy(c: Case, r: Suggestion): string {
  const [first, ...rest] = r.shown_by ?? [];
  if (!first) return `No listing shows it.${r.matched_elsewhere ? ' It also seems to fit another listing.' : ''}`;
  const whose = first.host_id !== null && first.host_id === c.host_id ? "this host's" : "another host's";
  return `Already shown by ${whose} listing ${quoted(first.name)}${rest.length > 0 ? ` and ${rest.length} more` : ''}.`;
}

/** The nearby registrations that may be the listing's, the likeliest first. */
export function candidates(c: Case): Candidate[] {
  const groups = new Map<string, Suggestion[]>();
  for (const r of c.suggested_registrations) {
    const key = r === c.best ? 'best' : [street(r.address), r.free, r.reasons.join()].join('|');
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups].map(([key, registrations]) => {
    const [first] = registrations;
    const many = registrations.length > 1;
    return {
      registrations,
      best: key === 'best',
      place: many ? street(first!.address) : placeOf(first!),
      shown: !many ? shownBy(c, first!) : first!.free ? 'No listing shows any of them.' : 'Other listings already show them.',
      reasons: first!.reasons,
    };
  });
}

/** One record the story rests on. */
export interface Fact {
  title: string;
  text: string;
  /** Whether it is about the listing itself. */
  listing?: true;
  /** The registration it is about. */
  registration?: { id: string; url: string };
}

const hostClaims = (claims: number, total: number) =>
  claims === total
    ? `${total === 2 ? 'Both' : `All ${total}`} of the host's Anchorage listings say “Exempt”.`
    : `${claims} of the host's ${total} Anchorage listings ${claims === 1 ? 'says' : 'say'} “Exempt”.`;

/** What the listing and the Muni's records say, and how far apart they are. */
export function facts(c: Case): Fact[] {
  const out: Fact[] = [
    {
      title: 'The listing',
      text: c.registration_id ? `It shows the registration number ${c.registration_id}.` : c.claims_exempt ? 'It says “Exempt” where a registration number goes.' : 'It shows nothing where a registration number goes.',
      listing: true,
    },
  ];
  if (c.registration_id && c.license_url) {
    out.push({
      title: 'The number it shows',
      text: `${c.registration_id} is registered${c.business_name ? ` to ${quoted(c.business_name)}` : ''} at ${registeredPlace(c)}.${c.problem === 'lapsed' ? ` Its status is ${c.registration_status ?? 'neither Active nor Issued'}.` : ''}`,
      registration: { id: c.registration_id, url: c.license_url },
    });
    if (c.distance_m !== null && c.distance_m > FAR_METERS) {
      out.push({
        title: 'The distance',
        text:
          `Airbnb's map shows the rental ${away(c)} from that address. ` +
          (c.listing_pin_is_exact ? "Airbnb gives this as the rental's exact location." : `For privacy, the map can be off by up to ${distance(PIN_OFFSET_METERS)}, but not by that much.`),
      });
    }
  }
  if (c.problem === 'doubtful-exemption') {
    const claims = c.host_listings.filter((o) => o.claims_exempt).length;
    out.push({
      title: 'What we looked for',
      text:
        `The host lists it as ${buildingLabel(c.building_type)}. We found no hotel, hostel or similar lodging here.` +
        (c.host_listings.length > 1 ? ` ${hostClaims(claims, c.host_listings.length)}` : ''),
    });
  }
  return out;
}

/** The nearby registrations nothing ties to the listing, in a sentence; empty when there are none. */
export function unrelated(c: Case): string {
  const n = c.registrations_near_listing.length - c.suggested_registrations.length;
  const more = c.suggested_registrations.length > 0 ? 'other ' : '';
  return n === 0 ? '' : `${n} ${more}${n === 1 ? 'registration is' : 'registrations are'} nearby. We found no link between ${n === 1 ? 'it' : 'them'} and this listing.`;
}
