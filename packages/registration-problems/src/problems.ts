/**
 * Explains the kinds of problem, and each case, in plain sentences. The name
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
  type Problem,
} from './sql.ts';

/** A registration near the listing, why it may be the listing's, and how strong that is (0 is none). */
export type Suggestion = NearbyRegistration & { reasons: string[]; strength: number };

export type Case = Omit<CaseRow, 'host_listings' | 'host_business_names' | 'listings_on_registration' | 'registrations_near_listing'> & {
  /** Every active listing of the host's, for a doubtful exemption claim; else empty. */
  host_listings: HostListing[];
  listings_on_registration: ListingOnRegistration[];
  registrations_near_listing: Suggestion[];
  suggested_registrations: Suggestion[];
  listings_at_registered_address: number;
};

/** Feet up to about a fifth of a mile, then miles. */
export const distance = (m: number | null | undefined) =>
  m == null ? '' : m > 320 ? `${(m / 1609.344).toFixed(1)} mi` : `${Math.max(10, Math.round((m * 3.28084) / 10) * 10)} ft`;

/**
 * The kinds of problem, for a reader who knows nothing of the rules. Every
 * text says what the records show and what may explain it, never that a host
 * broke a rule: only the Muni decides that.
 */
export const PROBLEMS: {
  key: Problem;
  label: string;
  /** What the records show. */
  meaning: string;
  /** How a listing is found to be one. */
  found: string;
  /** Ways it can come about, the innocent ones included. */
  explanations: string;
  /** How to settle it. */
  next: string;
}[] = [
  {
    key: 'far',
    label: 'Id may be for another place',
    meaning: 'The listing shows a registration id, but that registration is for an address somewhere else.',
    found: `We measure from the listing's pin on Airbnb's map to the registered address, and look at those more than ${distance(FAR_METERS)} apart. Airbnb moves most pins by up to ${distance(PIN_OFFSET_METERS)} for privacy, so we allow for that.`,
    explanations:
      "A host with several rentals may have put one rental's id on another's listing. The registration may give an office or mailing address. Or the map pin may be wrong.",
    next: "The host or the Muni's licensing office can say which registration covers this rental.",
  },
  {
    key: 'not-shown',
    label: 'Likely registered, id not shown',
    meaning: "The listing doesn't show a registration id of its own, but there is an active registration that seems to be for the same place.",
    found: 'We compare the listing with nearby registrations that no listing shows, by place, names and titles, and record the one that fits.',
    explanations: 'The host may have registered and not added the id to the listing, or mistyped it. Our match can also be wrong.',
    next: 'The host can say whether the registration is theirs. If it is, showing its id on the listing clears this up.',
  },
  {
    key: 'doubtful-exemption',
    label: 'Exemption to confirm',
    meaning: "The listing says “Exempt” instead of giving an id, and the public records we have don't show why.",
    found: 'We take the listings that say “Exempt”, and leave out hotels, hostels and similar lodging, and places where property records show no home.',
    explanations:
      "It may belong to an inn, rooming house or vacation camp, or be rented only for 30 days or more. Or the host may have misread the rule: a room in your own home or a bed and breakfast is not exempt.",
    next: 'The host can say why it is exempt, and the licensing office can say whether that reason counts.',
  },
  {
    key: 'no-id',
    label: 'No id shown',
    meaning: 'The listing shows neither a registration id nor “Exempt”.',
    found: 'We take the listings with nothing where the id goes, and leave out hotels, hostels and similar lodging.',
    explanations: 'The rental may be registered without its id on the listing, not registered, or exempt for a reason the listing leaves out.',
    next: 'The host can say whether the rental is registered or exempt.',
  },
  {
    key: 'not-on-file',
    label: 'Id not found',
    meaning: "The listing shows an id that isn't among the Muni's published registrations.",
    found:
      'The Muni numbers registrations in order. We look for ids far outside the numbers on file, and leave out any that could be new or on a page the Muni hides.',
    explanations: 'It is most likely a typing mistake.',
    next: 'The host can compare the id with their registration certificate.',
  },
  {
    key: 'lapsed',
    label: 'Registration not current',
    meaning: "The listing shows a registration that the Muni's site doesn't list as active.",
    found: "We read the status on the Muni's page for the registration.",
    explanations: 'A renewal may be in progress, or the host may have a newer registration.',
    next: 'The licensing office can say whether a renewal is in progress.',
  },
];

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

const BUILDING_LABEL: Record<string, string> = { BNB: 'bed and breakfast', PRIVATE_SUITE: 'guest suite', CONDOMINIUM: 'condo' };

/** 'BOUTIQUE_HOTEL' reads as 'boutique hotel'. */
const buildingLabel = (type: string) => BUILDING_LABEL[type] ?? type.toLowerCase().replaceAll('_', ' ');

/** 'a hotel', 'an apartment'. */
const withArticle = (noun: string) => `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`;

export const PROBLEM = Object.fromEntries(PROBLEMS.map((p) => [p.key, p])) as Record<Problem, (typeof PROBLEMS)[number]>;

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

/** How many characters differ between two ids of one length. */
function digitsApart(a: string, b: string) {
  if (a.length !== b.length) return Infinity;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  return diff;
}

/** Finds the registrations near a case that may be its own. */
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
    const digits = row.problem === 'not-on-file' && row.registration_id ? digitsApart(n.registration_id, row.registration_id) : Infinity;
    if (reasons.length === 0 && n.listings_showing === 0 && digits <= 2) {
      reasons.push(`no listing shows it, and it is ${digits === 1 ? 'one digit' : 'two digits'} from ${row.registration_id}, so that may be a typing mistake`);
      strength = 1;
    }
    return { ...n, reasons, strength };
  });
  // A match made in review stands in for the rest.
  const suggested = near
    .filter((n) => (row.problem === 'not-shown' ? n.registration_id === row.matched_registration_id : n.reasons.length > 0))
    .sort((a, b) => b.strength - a.strength || Number(a.listings_showing > 0) - Number(b.listings_showing > 0) || a.distance_m - b.distance_m || a.registration_id.localeCompare(b.registration_id));
  // One digit apart is only telling for a single candidate: a registrant who
  // registered several dwellings at once has consecutive ids.
  const [only] = suggested;
  if (row.registration_id && suggested.length === 1 && only && digitsApart(only.registration_id, row.registration_id) === 1) {
    only.reasons.push(`id differs from ${row.registration_id} by one digit`);
  }
  const atRegistered = listings.filter((o) => o.distance_m != null && o.distance_m <= FAR_METERS);

  return {
    ...row,
    host_listings: row.host_listings ?? [],
    listings_on_registration: listings,
    registrations_near_listing: near,
    suggested_registrations: suggested,
    listings_at_registered_address: atRegistered.length,
  };
}

const ORDER = Object.fromEntries(PROBLEMS.map((p, i) => [p.key, i])) as Record<Problem, number>;

/** Cases in the order of `PROBLEMS`, each problem in the query's order. */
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

const describeSuggestion = (r: Suggestion) =>
  `${r.registration_id}, ${quoted(r.business_name)} at ${street(r.address)}, ` +
  `${distance(r.distance_m)} away (${r.reasons.join('; ')}${r.listings_showing > 0 ? '; another listing already shows it' : ''})`;

/** How many of the host's Anchorage listings claim an exemption, as a sentence. */
function hostClaims(c: Case): string {
  const total = c.host_listings.length;
  const claims = c.host_listings.filter((o) => o.claims_exempt).length;
  if (total <= 1) return "It is the host's only Anchorage listing.";
  if (claims === total && total === 2) return "Both of the host's Anchorage listings say “Exempt”.";
  if (claims === total) return `All ${total} of the host's Anchorage listings say “Exempt”.`;
  return `${claims} of the host's ${total} Anchorage listings ${claims === 1 ? 'says' : 'say'} “Exempt”.`;
}

/** The case in a few words, beside its kind. */
export function brief(c: Case): string {
  switch (c.problem) {
    case 'far':
      return `Pin is ${distance(c.distance_m)} from the registered address`;
    case 'not-shown':
      return `Seems to be ${c.matched_registration_id}`;
    case 'doubtful-exemption':
      return `Says “Exempt”, listed as ${withArticle(buildingLabel(c.building_type ?? 'home'))}`;
    case 'no-id':
      return 'Nothing where the id goes';
    case 'not-on-file':
      return `Shows ${c.registration_id}`;
    case 'lapsed':
      return `${c.registration_id} is ${c.registration_status ?? 'not active'}`;
  }
}

/** One step of how a case was found. */
export interface Step {
  title: string;
  text: string;
  /** Whether the step is about the listing itself. */
  listing?: true;
  /** The registrations the step names. */
  registrations?: { id: string; url: string | null }[];
}

const shownText = (c: Case) =>
  c.registration_id ? `It shows the registration id ${c.registration_id}.` : c.claims_exempt ? 'It says “Exempt” where the registration id goes.' : 'It shows nothing where the registration id goes.';

/** What the Muni's records say of the listing's registration, or of the one it seems to be. */
function recordsStep(c: Case): Step {
  const title = "What the Muni's records say";
  const shown = c.registration_id ? [{ id: c.registration_id, url: c.license_url }] : [];
  switch (c.problem) {
    case 'far':
    case 'lapsed':
      return {
        title,
        text:
          `${c.registration_id} is registered${c.business_name ? ` to ${quoted(c.business_name)}` : ''} at ${registeredPlace(c)}.` +
          (c.problem === 'lapsed' ? ` Its status is ${c.registration_status ?? 'neither Active nor Issued'}.` : ''),
        registrations: shown,
      };
    case 'not-on-file':
      return { title, text: `No page the Muni publishes has ${c.registration_id}. The newest id on file is ${c.newest_registration_id}.` };
    case 'not-shown': {
      const [match] = c.suggested_registrations;
      const id = c.matched_registration_id!;
      return {
        title,
        text:
          (c.registration_id ? `${c.registration_id} is ${c.registered_address ? 'for another dwelling' : 'not on file'}. But there` : 'There') +
          ` is an active registration, ${id}` +
          (match ? `, for ${quoted(match.business_name)} at ${street(match.address)}, ${distance(match.distance_m)} from the listing's map pin` : '') +
          '.',
        registrations: [...shown.filter((r) => r.url), { id, url: match?.license_url ?? null }],
      };
    }
    case 'doubtful-exemption':
      return { title, text: "The Muni publishes no list of exempt rentals. We found no hotel, hostel or similar lodging here that would explain it." };
    case 'no-id':
      return { title, text: 'We found no hotel, hostel or similar lodging here that would explain it.' };
  }
}

function mismatchText(c: Case): string {
  switch (c.problem) {
    case 'far': {
      const others = c.listings_on_registration.filter((o) => o.listing_id !== c.listing_id).length;
      const at = c.listings_at_registered_address;
      return (
        `The listing's map pin is ${distance(c.distance_m)} from that address.` +
        (c.listing_pin_is_exact ? ' Airbnb marks this pin as exact.' : ` Airbnb moves pins like this one by up to ${distance(PIN_OFFSET_METERS)} for privacy, which is too little to explain it.`) +
        (at > 0
          ? ` ${at} other ${at === 1 ? 'listing' : 'listings'} with the same id ${at === 1 ? 'is' : 'are'} near that address.`
          : others > 0
            ? ` ${others} other ${others === 1 ? 'listing shows' : 'listings show'} the same id, ${others === 1 ? 'also not' : 'none'} near that address.`
            : '')
      );
    }
    case 'not-shown':
      return `The two seem to be the same place, but the listing doesn't show ${c.matched_registration_id}.${c.match_note ? ` Why we think so: ${c.match_note}.` : ''}`;
    case 'doubtful-exemption':
      return `Homes rented for short stays normally need a registration, and the host lists this one as ${withArticle(buildingLabel(c.building_type ?? 'home'))}. ${hostClaims(c)}`;
    case 'no-id':
      return 'Homes rented for short stays normally need a registration, with its id on the listing.';
    case 'not-on-file':
      return 'The Muni numbers registrations in order, and this number is far outside those on file.';
    case 'lapsed':
      return 'A registration is current when its status is Active or Issued.';
  }
}

/** Registrations beside the listing that may be its own. */
function nearbyStep(c: Case): Step[] {
  if (c.problem === 'not-shown' || c.problem === 'lapsed') return [];
  const s = c.suggested_registrations.slice(0, 3);
  const near = c.registrations_near_listing.length;
  const text =
    s.length > 0
      ? `${s.length === 1 ? 'One may be this listing\'s' : 'These may be this listing\'s'}: ${s.map(describeSuggestion).join('; ')}.`
      : near === 0
        ? `There are none within ${distance(NEAR_METERS)} of the map pin.`
        : `${near === 1 ? 'There is one' : `There are ${near}`} within ${distance(NEAR_METERS)} of the map pin, but nothing ties ${near === 1 ? 'it' : 'them'} to this listing.`;
  return [{ title: 'Other registrations nearby', text, registrations: s.map((r) => ({ id: r.registration_id, url: r.license_url })) }];
}

/** How the case was found, step by step. */
export const walkthrough = (c: Case): Step[] => [
  { title: 'What the listing says', text: shownText(c), listing: true },
  recordsStep(c),
  { title: "What doesn't line up", text: mismatchText(c) },
  ...nearbyStep(c),
];
