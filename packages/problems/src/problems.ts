/**
 * Sorts each case into a problem and explains it in plain sentences. The name
 * matching follows docs/research/registration-location-mismatch/build.mjs.
 */
import { longDate } from './format';
import { FAR_METERS, NEAR_METERS, type CaseRow, type HostListing, type ListingOnRegistration, type NearbyRegistration } from './sql';

export type Problem = 'not-shown' | 'no-id' | 'doubtful-exemption' | 'not-on-file' | 'lapsed' | 'wrong-id' | 'second-place' | 'not-at-address';

export type Suggestion = NearbyRegistration & { reasons: string[] };

export type Case = Omit<CaseRow, 'host_listings' | 'listings_on_registration' | 'registrations_near_listing'> & {
  problem: Problem;
  /** Every active listing of the host's, for a doubtful exemption claim; else empty. */
  host_listings: HostListing[];
  listings_on_registration: ListingOnRegistration[];
  registrations_near_listing: Suggestion[];
  suggested_registrations: Suggestion[];
  listings_at_registered_address: number;
  business_name_is_address: boolean;
};

export const distance = (m: number | null | undefined) =>
  m == null ? '' : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`;

export const PROBLEMS: {
  key: Problem;
  label: string;
  /** The likely way the problem came about. */
  story: string;
  /** The test that puts a listing in this kind. */
  detection: string;
  fix: string;
  /** The registration whose case is the card's example. Without it, or when it has no case, the kind's first case is. */
  example?: string;
}[] = [
  {
    key: 'wrong-id',
    label: 'Should show a different id',
    story: "The host has several rentals, each with its own registration, and put one rental's id on another's listing.",
    detection:
      `The listing is more than ${distance(FAR_METERS)} from its id's registered address. A different registration within ${NEAR_METERS} m of it matches the shown registration's business name, the host's name or the listing's title.`,
    fix: "Ask the host to show the matching registration's id. If that registration is for a different dwelling or room, this rental needs its own.",
    example: 'STR20261641',
  },
  {
    key: 'second-place',
    label: 'Id reused for another rental',
    story: 'The host registered one rental, then used its id on the listing for another rental somewhere else.',
    detection:
      `The listing is more than ${distance(FAR_METERS)} from its id's registered address, and another listing with the same id is within ${distance(FAR_METERS)} of that address.`,
    fix: 'Ask the host to register the second rental and show its id.',
    example: 'STR20262172',
  },
  {
    key: 'not-at-address',
    label: "Addresses don't match",
    story: "The registration has the wrong address, or the host used another rental's id.",
    detection:
      `The listing is more than ${distance(FAR_METERS)} from its id's registered address. No other listing with the id is near that address, and no registration near the listing matches it.`,
    fix: 'Ask the registrant where the rental is. Correct the registered address if it is wrong. If the listing is a different rental, it needs its own registration.',
    example: 'STR20260610',
  },
  {
    key: 'not-shown',
    label: "Registered, but id not shown",
    story: 'The host registered the rental, but the listing leaves out the id, says “Exempt” or mistypes the id.',
    detection:
      'The listing shows no id on file. We compared it with the registrations no listing shows, by place, names and titles, and recorded the one that matches.',
    fix: "Confirm the match with the host, and ask them to show the registration's id on the listing.",
  },
  {
    key: 'no-id',
    label: 'No id shown',
    story: "The host hasn't registered the rental, or hasn't added its id to the listing.",
    detection:
      "The listing shows no id and doesn't claim an exemption, and the host doesn't list it on Airbnb as a hotel, hostel or similar lodging.",
    fix: "Ask the host to show the rental's registration id, or to register it.",
  },
  {
    key: 'doubtful-exemption',
    label: 'Doubtful exemption claim',
    story: 'The host claims an exemption meant for hotels, inns, hostels and similar lodging. Dwellings and bed and breakfasts rented for under 30 days must register.',
    detection:
      'The listing says “Exempt” in place of an id, but the host lists it on Airbnb as a house, apartment or other non-hotel type.',
    fix: "Ask the host why the rental is exempt. If it isn't, it must be registered and show its id.",
  },
  {
    key: 'not-on-file',
    label: 'Id not on file',
    story: 'The host mistyped the id, or it is too new for our data or on a license page the Muni hides.',
    detection:
      'The id is on no license page the Muni publishes.',
    fix: "Ask the host for the rental's registration, and to correct the id on the listing.",
  },
  {
    key: 'lapsed',
    label: 'Registration lapsed',
    story: 'The registrant let the registration lapse and is still listing the rental.',
    detection:
      "The id's STR Certificate is neither Active nor Issued.",
    fix: 'Ask the registrant to renew the registration, or the host to stop renting.',
  },
];

/** 'BOUTIQUE_HOTEL' reads as 'boutique hotel'. */
export const buildingLabel = (type: string) => type.toLowerCase().replaceAll('_', ' ');

/** 'a hotel', 'an apartment'. */
const withArticle = (noun: string) => `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`;

export const PROBLEM_LABEL = Object.fromEntries(PROBLEMS.map((p) => [p.key, p.label])) as Record<Problem, string>;
export const PROBLEM_FIX = Object.fromEntries(PROBLEMS.map((p) => [p.key, p.fix])) as Record<Problem, string>;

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
  if (na === nb) return true;
  return na.length >= 8 && nb.length >= 8 && (na.startsWith(nb) || nb.startsWith(na));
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

function oneDigitApart(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  return diff === 1;
}

/** Arrow lists and structs as plain arrays and objects. */
function plain<T>(value: unknown): T {
  if (value == null) return value as T;
  if (typeof value === 'bigint') return Number(value) as T;
  if (typeof value === 'object' && 'toArray' in value && typeof value.toArray === 'function') {
    return [...(value.toArray() as unknown[])].map((v) => plain(v)) as T;
  }
  if (typeof value === 'object' && 'toJSON' in value && typeof value.toJSON === 'function') {
    return Object.fromEntries(Object.entries(value.toJSON() as object).map(([k, v]) => [k, plain(v)])) as T;
  }
  return value as T;
}

export function classify(row: CaseRow): Case {
  const listings = plain<ListingOnRegistration[] | null>(row.listings_on_registration) ?? [];
  const near = (plain<NearbyRegistration[] | null>(row.registrations_near_listing) ?? []).map((n) => {
    const reasons: string[] = [];
    if (n.registration_id === row.matched_registration_id) reasons.push(row.match_note ?? 'matched in review');
    if (row.business_name && namesMatch(n.business_name, row.business_name)) {
      reasons.push(`same business name as ${row.registration_id}`);
    }
    if (namesMatch(n.business_name, row.host_name)) {
      reasons.push("business name matches the host's name");
    }
    if (titleMatches(row.listing_name, n.business_name)) {
      reasons.push("business name matches the listing's title");
    }
    // Other registrations on the same street are common, so a street named in
    // the title only supports a name match.
    if (reasons.length > 0 && titleNamesStreet(row.listing_name, n.address)) {
      reasons.push("listing's title names its street");
    }
    return { ...n, reasons };
  });
  const suggested = near.filter((n) => n.reasons.length > 0);
  // One digit apart is only telling for a single candidate: a registrant who
  // registered several dwellings at once has consecutive ids.
  const [only] = suggested;
  if (row.registration_id && suggested.length === 1 && only && oneDigitApart(only.registration_id, row.registration_id)) {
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
    host_listings: plain<HostListing[] | null>(row.host_listings) ?? [],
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

/** Where the registration's map place came from, for the registration card and the map. */
export function placeNote(c: Case): string {
  switch (c.place_source) {
    case 'parcel':
      return (
        `The license gives only a parcel id, ${title(c.registered_address)}. This is the center of that parcel` +
        `${c.place_parcel_land_use ? ` (${c.place_parcel_land_use})` : ''}.`
      );
    case 'geocoder':
      return "The license's address, as placed by the Muni's geocoder.";
    case 'layer': {
      const when = c.layer_date == null ? '' : ` on ${longDate(c.layer_date)}`;
      const sameAddress = title(c.layer_address).toLowerCase() === title(c.registered_address).toLowerCase();
      return (
        `The Muni's geocoder could not place the license's address. ` +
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
  `${distance(r.distance_m)} away (${r.reasons.join('; ')})`;

function suggestionText(s: Suggestion[]) {
  const [first] = s;
  if (!first) return '';
  if (s.length === 1) return ` A nearby registration matches: ${describeSuggestion(first)}.`;
  return (
    ` ${s.length} nearby registrations match: ` +
    `${s.slice(0, 3).map(describeSuggestion).join('; ')}${s.length > 3 ? `; and ${s.length - 3} more` : ''}.`
  );
}

/** How many of the host's Anchorage listings claim an exemption, as a sentence. */
export function hostClaims(c: Case): string {
  const total = c.host_listings.length;
  const claims = c.host_listings.filter((o) => o.claims_exempt).length;
  if (total <= 1) return "It is the host's only Anchorage listing.";
  if (claims === total) return `All ${total} of the host's Anchorage listings claim an exemption.`;
  return `${claims} of the host's ${total} Anchorage listings ${claims === 1 ? 'claims' : 'claim'} an exemption.`;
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
        `${at} other ${at === 1 ? 'listing' : 'listings'} with this id ${at === 1 ? 'is' : 'are'} at that address.`
      );
    }
    case 'not-at-address':
      return (
        `${name} shows ${registeredAs(c)}, ${distance(c.distance_m)} away. ` +
        (n === 1 ? 'No other listing shows this id.' : `${n} listings show this id, none at that address.`) +
        (c.business_name_is_address ? ' The business name is a street address, different from the registered one.' : '')
      );
    case 'doubtful-exemption':
      return (
        `${name} says it is exempt, but its host lists it as ${withArticle(buildingLabel(c.building_type ?? 'dwelling'))}.` +
        ` ${hostClaims(c)}` +
        suggestionText(s)
      );
    case 'not-shown':
      return (
        `${name} ${c.registration_id ? `shows ${c.registration_id}, which is not on file` : c.claims_exempt ? 'says it is exempt' : 'shows no registration id'},` +
        ` but it seems to be registered as ${c.matched_registration_id}` +
        `${c.match_note ? `: ${c.match_note}` : ''}.`
      );
    case 'no-id': {
      const near = c.registrations_near_listing.length;
      return (
        `${name} shows no registration id.` +
        (s.length > 0
          ? suggestionText(s)
          : near === 0
            ? ' No registration is within 200 m.'
            : ` None of the ${near === 1 ? 'registrations' : `${near} registrations`} within 200 m matches it.`)
      );
    }
    case 'not-on-file':
      return (
        `${name} shows ${c.registration_id}, which is on no license page the Muni publishes.` +
        (c.newer_than_newest
          ? ' It is higher than any id on file, so it may be newer than our data.'
          : ' It is lower than the newest id on file, so it is likely a typo or on a hidden page.') +
        suggestionText(s)
      );
    case 'lapsed':
      return (
        `${name} shows ${registeredAs(c)}. Its STR Certificate's status is ` +
        `${c.registration_status ?? 'neither Active nor Issued'}.`
      );
  }
}
