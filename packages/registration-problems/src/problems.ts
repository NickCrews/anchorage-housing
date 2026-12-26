/**
 * Sorts each case into a problem and explains it in plain sentences. The name
 * matching follows docs/research/registration-location-mismatch/build.mjs.
 */
import {
  FAR_METERS,
  ID_LEEWAY,
  NEAR_METERS,
  PIN_OFFSET_METERS,
  SHORT_TERM_NIGHTS,
  STALE_PAGE_DAYS,
  type CaseRow,
  type HostListing,
  type LeftOut,
  type ListingOnRegistration,
  type NearbyRegistration,
} from './sql.ts';

export type Problem = 'not-shown' | 'no-id' | 'doubtful-exemption' | 'not-on-file' | 'lapsed' | 'wrong-id' | 'second-place' | 'not-at-address';

/** A registration near the listing, why it may be the listing's, and how strong that is (0 is none). */
export type Suggestion = NearbyRegistration & { reasons: string[]; strength: number };

export type Case = Omit<CaseRow, 'host_listings' | 'host_business_names' | 'listings_on_registration' | 'registrations_near_listing'> & {
  problem: Problem;
  /** Every active listing of the host's, for a doubtful exemption claim; else empty. */
  host_listings: HostListing[];
  listings_on_registration: ListingOnRegistration[];
  registrations_near_listing: Suggestion[];
  suggested_registrations: Suggestion[];
  listings_at_registered_address: number;
  business_name_is_address: boolean;
};

/** Feet up to about a fifth of a mile, then miles. */
export const distance = (m: number | null | undefined) =>
  m == null ? '' : m > 320 ? `${(m / 1609.344).toFixed(1)} mi` : `${Math.max(10, Math.round((m * 3.28084) / 10) * 10)} ft`;

const FAR_TEST = `The listing's map pin is more than ${distance(FAR_METERS)} from the address on the registration whose id it shows, after allowing ${distance(PIN_OFFSET_METERS)} for pins Airbnb marks as approximate.`;

/**
 * The kinds of problem. Every text says what the records show and what may
 * explain it, never that a host broke a rule: only the Muni decides that.
 */
export const PROBLEMS: {
  key: Problem;
  label: string;
  /** What the records show, in one sentence. */
  meaning: string;
  /** Ways it can come about, the innocent ones included. */
  explanations: string;
  /** The test that puts a listing in this kind. */
  detection: string;
  /** How to settle it. */
  next: string;
  /** The registration whose case is the card's example. Without it, or when it has no case, the kind's first case is. */
  example?: string;
}[] = [
  {
    key: 'wrong-id',
    label: 'May need a different id',
    meaning: "The listing's map pin is far from the address on its registration, and another registration near the pin may be the match.",
    explanations: "A host with several rentals may have pasted one rental's id on another's listing. The map pin or the name match can also be wrong.",
    detection: `${FAR_TEST} A registration within ${distance(NEAR_METERS)} of the pin matches the business name, the host's name, the listing's title, or the business name on the host's other listings.`,
    next: "The host or the Muni's licensing office can say which registration covers this rental.",
    example: 'STR20261641',
  },
  {
    key: 'second-place',
    label: 'Same id, two places',
    meaning: 'Listings with map pins far apart show the same id, and only the other pin is near the registered address.',
    explanations: 'The host may have a second registration and shown the wrong id, or mistyped it. The map pin can also be wrong.',
    detection: `${FAR_TEST} Another listing with the same id is within ${distance(FAR_METERS)} of that address.`,
    next: 'The host or the licensing office can say whether this rental has its own registration.',
    example: 'STR20262172',
  },
  {
    key: 'not-at-address',
    label: "Addresses don't match",
    meaning: "The listing's map pin is far from the address on its registration.",
    explanations:
      "The registration may give an office or mailing address instead of the rental's own, the id may belong to another rental, or the map pin may be wrong.",
    detection: `${FAR_TEST} No other listing with the id is near that address, and no registration near the pin matches by name.`,
    next: 'The host or the licensing office can say whether this registration covers this rental.',
  },
  {
    key: 'not-shown',
    label: 'Likely registered, id not shown',
    meaning: 'The listing shows no id on file, or one for another dwelling, but we found an active registration that seems to be for the same place.',
    explanations:
      'The host may have registered and not added the id to the listing, or mistyped it. Our match can also be wrong: it rests on how near the two are and on names.',
    detection:
      "The listing shows no id on file, or one for another dwelling. We compared it with nearby registrations that no listing shows, by place, names and titles, and recorded the one that fits.",
    next: 'The host can say whether the registration is theirs. If it is, showing its id on the listing clears this up.',
  },
  {
    key: 'no-id',
    label: 'No id shown',
    meaning: 'The listing shows neither a registration id nor “Exempt”, and we found no sign that it is a hotel or similar lodging.',
    explanations: 'The rental may be registered without its id on the listing, not registered, or exempt for a reason the listing leaves out.',
    detection: "The listing's registration field is empty, Airbnb does not type it as a hotel or hostel, and it is not in lodging we identified.",
    next: 'The host can say whether the rental is registered or exempt.',
  },
  {
    key: 'doubtful-exemption',
    label: 'Exemption to confirm',
    meaning: 'The listing says “Exempt” where the id goes. The host wrote that, and the public records we have don\'t show the reason.',
    explanations:
      "It may belong to an inn, rooming house or vacation camp, or be rented only for 30 days or more. The host may have a registration they don't show. Or they may have misread the rule: a room in your own home or a bed and breakfast is not exempt.",
    detection: `The listing says “Exempt”, Airbnb types it as a house, apartment or other home, it is not in lodging we identified, and property records show a home at or near its pin.`,
    next: 'The host can say why it is exempt. The licensing office can say whether that reason counts, though the Muni publishes no list of exempt rentals.',
  },
  {
    key: 'not-on-file',
    label: 'Id not found',
    meaning: "The id is far past the newest number in the Muni's published registrations.",
    explanations: 'It is most likely a typing mistake.',
    detection:
      'No published license page has the id, and its number is hundreds past the newest one for its year. Ids that could be new or on a hidden page are left out.',
    next: 'The host can compare the id with their registration certificate.',
  },
  {
    key: 'lapsed',
    label: 'Registration not current',
    meaning: "The registration's published status is neither Active nor Issued.",
    explanations: 'A renewal may be in progress, or the host may have a newer registration.',
    detection: "The Muni's license page for the id shows the status.",
    next: 'The license page shows the latest status. The licensing office can say whether a renewal is in progress.',
  },
];

/** The order the problems are tested in: a listing that fits several gets the first. */
export const TEST_ORDER: Problem[] = ['not-shown', 'no-id', 'doubtful-exemption', 'not-on-file', 'lapsed', 'wrong-id', 'second-place', 'not-at-address'];

/** Why each listing was left out, for the reader. */
export const LEFT_OUT: { reason: LeftOut; what: string }[] = [
  {
    reason: 'lodging',
    what: "appear to be in a hotel, motel, inn, hostel or similar lodging, which generally doesn't register.",
  },
  { reason: 'maybe-lodging', what: 'are typed as a serviced apartment on Airbnb, which may be extended-stay lodging.' },
  {
    reason: 'hidden-page',
    what: `show an id with no published license page. The Muni hides some pages, and the number is no more than ${ID_LEEWAY} past the newest for its year, so we assume it is real.`,
  },
  {
    reason: 'not-a-home',
    what: 'say “Exempt” at a place where property records show no home but another use, such as a hall or outbuildings, so it may be a camp or lodge.',
  },
  {
    reason: 'pin-moved',
    what: "have a map pin that was near the registered address and has since moved, so the pin may be what is wrong.",
  },
  {
    reason: 'other-street',
    what: "show a registration whose street looks mistyped: the same business has registrations at the same house number on the listing's own street.",
  },
  { reason: 'unmapped', what: "show a registration whose address the Muni's map could not place, so we can't compare locations." },
  { reason: 'maybe-near', what: `are over ${distance(FAR_METERS)} from the registered address only by the ${distance(PIN_OFFSET_METERS)} Airbnb moves pins.` },
  { reason: 'long-stay', what: `take only stays of ${SHORT_TERM_NIGHTS} nights or more, which are not short-term rentals.` },
  { reason: 'unread', what: `have details we have not read, or not in the last ${STALE_PAGE_DAYS} days.` },
];

const RENTED: Record<string, string> = {
  entire_home: 'Entire home',
  private_room: 'Private room',
  shared_room: 'Shared room',
  hotel_room: 'Hotel room',
};

/** What the guest rents, and the kind of building when the host gave one: 'Entire home' and 'apartment'. */
export const rented = (c: Pick<Case, 'listing_type' | 'building_type'>) => ({
  what: c.listing_type ? (RENTED[c.listing_type] ?? c.listing_type.replaceAll('_', ' ')) : 'Not given',
  building: c.building_type ? buildingLabel(c.building_type) : null,
});

/** 'Entire home, apartment'. */
export const rentedLabel = (c: Pick<Case, 'listing_type' | 'building_type'>) => {
  const { what, building } = rented(c);
  return building ? `${what}, ${building}` : what;
};

const BUILDING_LABEL: Record<string, string> = { BNB: 'bed and breakfast', PRIVATE_SUITE: 'guest suite', CONDOMINIUM: 'condo' };

/** 'BOUTIQUE_HOTEL' reads as 'boutique hotel'. */
export const buildingLabel = (type: string) => BUILDING_LABEL[type] ?? type.toLowerCase().replaceAll('_', ' ');

/** 'a hotel', 'an apartment'. */
const withArticle = (noun: string) => `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`;

export const PROBLEM_LABEL = Object.fromEntries(PROBLEMS.map((p) => [p.key, p.label])) as Record<Problem, string>;
export const PROBLEM_NEXT = Object.fromEntries(PROBLEMS.map((p) => [p.key, p.next])) as Record<Problem, string>;

// Business names are typed by registrants, so compare them loosely: case,
// punctuation and company suffixes are ignored.
const SUFFIXES = new Set(['llc', 'inc', 'the', 'co', 'ltd', 'd', 'b', 'a']);
function norm(text: string | null | undefined) {
  return (text ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t && !SUFFIXES.has(t))
    .join(' ');
}

function namesMatch(a: string | null, b: string | null) {
  const na = norm(a);
  const nb = norm(b);
  if (na.length < 5 || nb.length < 5) return false;
  // 'Stay Right' and 'StayRight LLC' are one name.
  if (na.replaceAll(' ', '') === nb.replaceAll(' ', '')) return true;
  return na.length >= 8 && nb.length >= 8 && (na.startsWith(nb) || nb.startsWith(na));
}

/** 'RUBY 1' and 'RUBY 17': one name with a number for each rental. */
function numberedAlike(a: string | null, b: string | null) {
  const name = (text: string | null) => norm(text).replace(/\d+/g, '#');
  return /[a-z]{3,} #/.test(name(a)) && name(a) === name(b);
}

function commonPrefixLength(a: string, b: string) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** A listing title and a business name match when one starts with the other for 15+ characters. */
function titleMatches(title: string | null, businessName: string | null) {
  const nt = norm(title);
  const nb = norm(businessName);
  if (nb.length < 8) return false;
  return nt === nb || commonPrefixLength(nt, nb) >= Math.min(15, nb.length);
}

const STREET_WORDS = new Set([
  'street', 'avenue', 'drive', 'circle', 'court', 'place', 'road', 'lane', 'loop', 'boulevard',
  'north', 'south', 'east', 'west', 'anchorage', 'girdwood', 'eagle', 'river', 'chugiak', 'alaska',
  'unit', 'apartment',
]);

/** Distinctive words of an address's street name: '3907 PYRENEAN CIR, ...' gives ['pyrenean']. */
function streetWords(address: string | null) {
  const street = norm((address ?? '').split(',')[0]);
  return street.split(' ').filter((t) => t.length >= 5 && !/\d/.test(t) && !STREET_WORDS.has(t));
}

function titleNamesStreet(title: string | null, address: string | null) {
  const words = new Set(norm(title).split(' '));
  return streetWords(address).some((w) => words.has(w));
}

/** '1327 Medfra Street': a business name that is a street address. */
const looksLikeAddress = (businessName: string | null) => /^\s*\d+\s+[A-Za-z]/.test(businessName ?? '');

/** How many characters differ between two ids of one length. */
function digitsApart(a: string, b: string) {
  if (a.length !== b.length) return Infinity;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  return diff;
}

/** Sorts a case into its problem, and finds the registrations near it that may be its own. */
export function classify(row: CaseRow): Case {
  const listings = row.listings_on_registration ?? [];
  const hostNames = row.host_business_names ?? [];
  const near = (row.registrations_near_listing ?? []).map((n) => {
    const reasons: string[] = [];
    let strength = 0;
    if (n.registration_id === row.matched_registration_id) {
      return { ...n, reasons: [row.match_note ?? 'matched in review'], strength: 4 };
    }
    if (row.business_name && namesMatch(n.business_name, row.business_name)) {
      reasons.push(`same business name as ${row.registration_id}`);
      strength = 1;
    } else if (n.listings_showing === 0 && hostNames.some((name) => namesMatch(n.business_name, name) || numberedAlike(n.business_name, name))) {
      reasons.push("same business name as on the host's other listings");
      strength = 1;
    }
    if (namesMatch(n.business_name, row.host_name)) {
      reasons.push("business name matches the host's name");
      strength = 2;
    }
    if (titleMatches(row.listing_name, n.business_name)) {
      reasons.push("business name matches the listing's title");
      strength = 3;
    }
    // Other registrations on the same street are common, so a street named in
    // the title only supports a name match.
    if (reasons.length > 0 && titleNamesStreet(row.listing_name, n.address)) {
      reasons.push("listing's title names its street");
    }
    // Ids a digit or two off are common by chance, so they count only for an id
    // that is on no license page, and only toward one no listing shows.
    const digits = row.base_problem === 'not-on-file' && row.registration_id ? digitsApart(n.registration_id, row.registration_id) : Infinity;
    if (reasons.length === 0 && n.listings_showing === 0 && digits <= 2) {
      reasons.push(`no listing shows it, and it is ${digits === 1 ? 'one digit' : 'two digits'} from ${row.registration_id}, so that may be a typing mistake`);
      strength = 1;
    }
    return { ...n, reasons, strength };
  });
  // A match made in review stands in for the rest.
  const suggested = near
    .filter((n) => (row.base_problem === 'not-shown' ? n.registration_id === row.matched_registration_id : n.reasons.length > 0))
    .sort((a, b) => b.strength - a.strength || Number(a.listings_showing > 0) - Number(b.listings_showing > 0) || a.distance_m - b.distance_m || a.registration_id.localeCompare(b.registration_id));
  // One digit apart is only telling for a single candidate: a registrant who
  // registered several dwellings at once has consecutive ids.
  const [only] = suggested;
  if (row.registration_id && suggested.length === 1 && only && digitsApart(only.registration_id, row.registration_id) === 1) {
    only.reasons.push(`id differs from ${row.registration_id} by one digit`);
  }
  const atRegistered = listings.filter((o) => o.distance_m != null && o.distance_m <= FAR_METERS);

  let problem: Problem;
  if (row.base_problem !== 'far') problem = row.base_problem;
  else if (suggested.length > 0) problem = 'wrong-id';
  else if (atRegistered.length > 0) problem = 'second-place';
  else problem = 'not-at-address';

  return {
    ...row,
    problem,
    host_listings: row.host_listings ?? [],
    listings_on_registration: listings,
    registrations_near_listing: near,
    suggested_registrations: suggested,
    listings_at_registered_address: atRegistered.length,
    business_name_is_address: looksLikeAddress(row.business_name),
  };
}

const ORDER = Object.fromEntries(PROBLEMS.map((p, i) => [p.key, i])) as Record<Problem, number>;

/** Cases in the order of the problem cards, each problem in the query's order. */
export const sortCases = (cases: Case[]) =>
  cases.map((c, i) => [c, i] as const).sort(([a, i], [b, j]) => ORDER[a.problem] - ORDER[b.problem] || i - j).map(([c]) => c);

export const title = (text: string | null | undefined) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** '6605 STELLA PL, ANCHORAGE, AK 99507' reads as '6605 Stella Pl'. */
export const street = (address: string | null | undefined) =>
  (title(address).split(',')[0] ?? '').trim().toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase());

const quoted = (text: string | null | undefined) => `“${title(text)}”`;

/** '00314240000' reads as '003-142-40-000', the Muni's style. */
export const parcelId = (id: string | null | undefined) =>
  title(id).replace(/^(\d{3})(\d{3})(\d{2})(\d{3})$/, '$1-$2-$3-$4');

/**
 * The registration's address in a sentence. A license that gives only a
 * parcel id reads as the parcel's street and id.
 */
export const registeredPlace = (c: Case) =>
  c.place_source === 'parcel'
    ? c.place_address
      ? `${street(c.place_address)} (parcel ${parcelId(c.place_parcel_id)})`
      : `parcel ${parcelId(c.place_parcel_id)}, which has no street address`
    : street(c.registered_address) || street(c.place_address);

const longDate = (epochMs: number) =>
  new Date(epochMs).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Where the registration's map place came from, for the registration card and the map. */
export function placeNote(c: Case): string {
  switch (c.place_source) {
    case 'parcel':
      return (
        `The license gives only a parcel id, ${title(c.registered_address)}. This is the center of that parcel` +
        `${c.place_parcel_land_use ? ` (${c.place_parcel_land_use})` : ''}.`
      );
    case 'geocoder':
      return "The license's address, as placed by the Muni's address lookup.";
    case 'layer': {
      const when = c.layer_date == null ? '' : ` on ${longDate(c.layer_date)}`;
      const sameAddress = title(c.layer_address).toLowerCase() === title(c.registered_address).toLowerCase();
      return (
        `The Muni's address lookup could not place the license's address. ` +
        `This is its place on the Muni's registration map${when}` +
        `${c.layer_address && !sameAddress ? `, where the address was ${quoted(c.layer_address)}` : ''}.`
      );
    }
    default:
      return 'The Muni has not mapped this address.';
  }
}

const registeredAs = (c: Case) =>
  `${c.registration_id}, registered${c.business_name ? ` to ${quoted(c.business_name)}` : ''} at ${registeredPlace(c)}`;

const describeSuggestion = (r: Suggestion) =>
  `${r.registration_id}, ${quoted(r.business_name)} at ${street(r.address)}, ` +
  `${distance(r.distance_m)} away (${r.reasons.join('; ')}${r.listings_showing > 0 ? '; another listing already shows it' : ''})`;

function suggestionText(s: Suggestion[]) {
  const [first] = s;
  if (!first) return '';
  if (s.length === 1) return ` A nearby registration may match: ${describeSuggestion(first)}.`;
  return (
    ` ${s.length} nearby registrations may match: ` +
    `${s.slice(0, 3).map(describeSuggestion).join('; ')}${s.length > 3 ? `; and ${s.length - 3} more` : ''}.`
  );
}

/** How many of the host's Anchorage listings claim an exemption, as a sentence. */
export function hostClaims(c: Case): string {
  const total = c.host_listings.length;
  const claims = c.host_listings.filter((o) => o.claims_exempt).length;
  if (total <= 1) return "It is the host's only Anchorage listing.";
  if (claims === total && total === 2) return "Both of the host's Anchorage listings say “Exempt”.";
  if (claims === total) return `All ${total} of the host's Anchorage listings say “Exempt”.`;
  return `${claims} of the host's ${total} Anchorage listings ${claims === 1 ? 'says' : 'say'} “Exempt”.`;
}

/** Explains one case in plain sentences. */
export function caseText(c: Case): string {
  const n = c.listings_on_registration.length;
  const s = c.suggested_registrations;
  const name = quoted(c.listing_name);
  switch (c.problem) {
    case 'wrong-id':
      return `${name} shows ${registeredAs(c)}, ${distance(c.distance_m)} away.${suggestionText(s)}`;
    case 'second-place': {
      const at = c.listings_at_registered_address;
      return (
        `${name} shows ${registeredAs(c)}, ${distance(c.distance_m)} away. ` +
        `${at} other ${at === 1 ? 'listing' : 'listings'} with this id ${at === 1 ? 'has its pin' : 'have pins'} near that address.` +
        suggestionText(s)
      );
    }
    case 'not-at-address':
      return (
        `${name} shows ${registeredAs(c)}, ${distance(c.distance_m)} away. ` +
        (n === 1 ? 'No other listing shows this id.' : `${n} listings show this id, none near that address.`) +
        suggestionText(s) +
        (c.business_name_is_address ? ' The business name is a street address, different from the registered one.' : '')
      );
    case 'doubtful-exemption':
      return (
        `${name} says “Exempt” where the id goes. Its host lists it as ${withArticle(buildingLabel(c.building_type ?? 'home'))}.` +
        ` ${hostClaims(c)}` +
        suggestionText(s)
      );
    case 'not-shown': {
      const [match] = s;
      return (
        `${name} ${c.registration_id ? `shows ${c.registration_id}, which is ${c.registered_address ? 'for another dwelling' : 'not on file'}` : c.claims_exempt ? 'says “Exempt” where the id goes' : 'shows no registration id'}. ` +
        `It may be registered as ${c.matched_registration_id}` +
        (match ? `, ${quoted(match.business_name)} at ${street(match.address)}, ${distance(match.distance_m)} away` : '') +
        `.${c.match_note ? ` Why we think so: ${c.match_note}.` : ''}`
      );
    }
    case 'no-id': {
      const near = c.registrations_near_listing.length;
      return (
        `${name} shows neither a registration id nor “Exempt”.` +
        (s.length > 0
          ? suggestionText(s)
          : near === 0
            ? ` No registration is within ${distance(NEAR_METERS)}.`
            : ` None of the ${near === 1 ? 'registrations' : `${near} registrations`} within ${distance(NEAR_METERS)} matches it.`)
      );
    }
    case 'not-on-file':
      return (
        `${name} shows ${c.registration_id}, which is on no license page the Muni publishes. ` +
        `The newest id on file is ${c.newest_registration_id}.` +
        suggestionText(s)
      );
    case 'lapsed':
      return (
        `${name} shows ${registeredAs(c)}. Its STR Certificate's status is ` +
        `${c.registration_status ?? 'neither Active nor Issued'}.`
      );
  }
}
