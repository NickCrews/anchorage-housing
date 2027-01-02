/**
 * The kinds of problem, and the registrations near a case that may be its own.
 * `story.ts` says what probably happened. The name matching follows
 * docs/research/registration-location-mismatch/build.mjs.
 */
import {
  FAR_METERS,
  ID_LEEWAY,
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
export type Suggestion = NearbyRegistration & {
  /** Whole sentences, without the period. */
  reasons: string[];
  strength: number;
  /** No listing shows it, and none is matched to it. */
  free: boolean;
};

export type Case = Omit<CaseRow, 'host_listings' | 'host_business_names' | 'listings_on_registration' | 'registrations_near_listing'> & {
  /** Every active listing of the host's, for a doubtful exemption claim; else empty. */
  host_listings: HostListing[];
  listings_on_registration: ListingOnRegistration[];
  registrations_near_listing: Suggestion[];
  /** Those with a reason, the likeliest first. */
  suggested_registrations: Suggestion[];
  /** The one of them that stands out as the listing's own. */
  best: Suggestion | null;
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
    label: 'Number may be for another place',
    meaning: 'The listing shows a registration number, but that number is registered to an address somewhere else.',
    found: `We measure how far the registered address is from where Airbnb's map shows the rental, and look at those more than ${distance(FAR_METERS)} apart. For privacy, Airbnb's map can be off by up to ${distance(PIN_OFFSET_METERS)}, so we allow for that.`,
    explanations:
      "A host with several rentals may have put one rental's number on another's listing, or mistyped it. The registration may give an office or mailing address. Or Airbnb's map may show the wrong spot.",
    next: "The host can compare the number with the registration certificate for this rental. The Muni's licensing office can say which registration covers it.",
  },
  {
    key: 'not-shown',
    label: 'Likely registered, number missing or wrong',
    meaning: 'This rental seems to be registered, but its listing shows no number, or a different one.',
    found: "We look for a registration near the listing that no listing shows, and that fits it by place, name, or the host's other listings.",
    explanations: 'The host may have registered and not added the number to the listing, or mistyped it. Our match can also be wrong.',
    next: 'The host can say whether the registration is theirs. If it is, showing its number on the listing clears this up.',
  },
  {
    key: 'doubtful-exemption',
    label: 'Says it is exempt',
    meaning: "The listing says “Exempt” instead of showing a registration number, and we couldn't see why from public records.",
    found: 'We take the listings that say “Exempt”, and leave out hotels, hostels and similar lodging, and places where parcel records show no dwelling.',
    explanations:
      "The rental may be part of an inn, rooming house or vacation camp, or be rented only for 30 days or more at a time. The exemption can also be confusing: it doesn't cover bed and breakfasts, or rooms in the host's own home.",
    next: 'The host can say why it is exempt, and the licensing office can say whether that reason counts.',
  },
  {
    key: 'no-id',
    label: 'No number shown',
    meaning: 'The listing shows neither a registration number nor “Exempt”.',
    found: 'We take the listings with nothing where the number goes, and leave out hotels, hostels and similar lodging.',
    explanations: 'The rental may be registered without its number on the listing, not registered, or exempt for a reason the listing leaves out.',
    next: 'The host can say whether the rental is registered or exempt.',
  },
  {
    key: 'not-on-file',
    label: 'Number not found',
    meaning: "The listing shows a number that isn't among the Muni's published registrations.",
    found:
      'The Muni numbers registrations in order. We look for numbers far outside those published, or with too few or too many digits, and leave out any that could be new or not published yet.',
    explanations: 'It is most likely a typing mistake.',
    next: 'The host can compare the number with their registration certificate.',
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
    what: `show a number with no published registration, but in the range of those published, or no more than ${ID_LEEWAY} past the newest. The Muni leaves some out, so we assume it is real.`,
  },
  {
    reason: 'not-a-home',
    what: 'say “Exempt” at a place where parcel records show no dwelling but another use, such as a hall or outbuildings, so it may be a camp or lodge.',
  },
  {
    reason: 'pin-moved',
    what: "were shown near the registered address on Airbnb's map and have since moved, so the map may be what is wrong.",
  },
  {
    reason: 'other-street',
    what: "show a registration whose street looks mistyped: the same business has registrations at the same house number on the listing's own street.",
  },
  { reason: 'unmapped', what: "show a registration whose address the Muni's map could not place, so we can't compare locations." },
  { reason: 'maybe-near', what: `are over ${distance(FAR_METERS)} from the registered address only by the ${distance(PIN_OFFSET_METERS)} that Airbnb's map can be off.` },
  { reason: 'long-stay', what: `take only stays of ${SHORT_TERM_NIGHTS} nights or more, which are not short-term rentals.` },
  { reason: 'unread', what: `have details we have not read, or not in the last ${STALE_PAGE_DAYS} days.` },
];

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

/** How many digits differ between two ids. One digit left out or added counts as one. */
function digitsApart(a: string, b: string) {
  if (a.length === b.length) return [...a].filter((digit, i) => digit !== b[i]).length;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short) ? 1 : Infinity;
}

/** The unit an address gives: 'Unit:APT 10' gives '#10', and 'ROOM 4' gives 'Room 4'. */
export function unitOf(address: string | null | undefined): string {
  const [, room, unit] = /\bROOM\s+(\w+)|(?:\bUnit:\s*(?:[A-Z]+\s+)?|\b(?:APT|COND|UNIT|DUPLEX)\s+|#\s*)(\w+)/i.exec(address ?? '') ?? [];
  if (room) return `Room ${room.toUpperCase()}`;
  // '3130 LARK ST 7' and '4608 E 7TH AVE B', but not '4011 TURNAGAIN BLVD E'.
  const last = unit ?? /\b(?:ST|AVE|DR|RD|CIR|CT|LN|PL|LOOP|BLVD|WAY)\s+(\d+|[A-DF-MO-RT-VX-Z])$/i.exec(title(address).split(',')[0]!)?.[1];
  return last ? `#${last.toUpperCase()}` : '';
}

/** Finds the registrations near a case that may be its own. */
export function classify(row: CaseRow): Case {
  const shown = row.registration_id;
  const hostNames = row.host_business_names ?? [];
  const near = (row.registrations_near_listing ?? []).map((n): Suggestion => {
    const reasons: string[] = [];
    let strength = 0;
    const free = n.listings_showing === 0 && !n.matched_elsewhere;
    if (row.business_name && namesMatch(n.business_name, row.business_name)) {
      reasons.push('It is registered to the same business as the number shown');
      strength = 1;
    } else if (n.listings_showing === 0 && hostNames.some((name) => namesMatch(n.business_name, name) || numberedAlike(n.business_name, name))) {
      reasons.push("It is registered to the same business as this host's other listings");
      strength = 1;
    }
    if (namesMatch(n.business_name, row.host_name)) {
      reasons.push("It is registered under the host's name");
      strength = 2;
    }
    if (titleMatches(row.listing_name, n.business_name)) {
      reasons.push("It is registered under the listing's name");
      strength = 3;
    }
    // Other registrations on the same street are common, so a street named in
    // the title only supports a name match.
    if (reasons.length > 0 && titleNamesStreet(row.listing_name, n.address)) {
      reasons.push("The listing's title names its street");
    }
    const digits = shown ? digitsApart(n.registration_id, shown) : Infinity;
    if (n.registration_id === row.matched_registration_id) {
      if (reasons.length === 0) reasons.push("Other public records fit this host or dwelling");
      return { ...n, reasons, strength: 4, free };
    }
    const own = n.shown_by?.find((o) => o.host_id !== null && o.host_id === row.host_id);
    if (reasons.length === 0 && own) {
      reasons.push(`This host shows it on another listing, ${quoted(own.name)}`);
      strength = 1;
    }
    // Ids a digit or two off are common by chance, so they count only for an id
    // that is on no license page, and only toward one no listing shows.
    if (row.problem === 'not-on-file' && reasons.length === 0 && free && digits <= 2) {
      reasons.push(`It is ${digits === 1 ? 'one digit' : 'two digits'} off the number shown`);
      strength = 1;
    }
    return { ...n, reasons, strength, free };
  });
  return withSuggestions({
    ...row,
    host_listings: row.host_listings ?? [],
    listings_on_registration: row.listings_on_registration ?? [],
    registrations_near_listing: near,
    suggested_registrations: [],
    best: null,
  });
}

/** Ranks the nearby registrations that have a reason, and picks the one that stands out. */
function withSuggestions(c: Case): Case {
  const suggested_registrations = c.registrations_near_listing
    // A match made in review stands in for the rest.
    .filter((n) => (c.problem === 'not-shown' ? n.registration_id === c.matched_registration_id : n.reasons.length > 0))
    .sort((a, b) => b.strength - a.strength || Number(b.free) - Number(a.free) || a.distance_m - b.distance_m || a.registration_id.localeCompare(b.registration_id));
  let best = bestOf(c, suggested_registrations);
  if (best && c.registration_id && digitsApart(best.registration_id, c.registration_id) === 1 && !namesMatch(best.business_name, c.business_name)) {
    best = { ...best, reasons: [...best.reasons, 'It is one digit off the number shown'] };
  }
  return { ...c, best, suggested_registrations: best ? [best, ...suggested_registrations.filter((r) => r.registration_id !== best.registration_id)] : suggested_registrations };
}

function bestOf(c: Case, fits: Suggestion[]): Suggestion | null {
  if (c.problem === 'not-shown') return fits[0] ?? null;
  const free = fits.filter((r) => r.free);
  const only = (some: Suggestion[]) => (some.length === 1 ? some[0]! : null);
  const unit = unitOf(/#\s*\w+/.exec(c.listing_name ?? '')?.[0]);
  // One digit apart means little between two registrations of one business,
  // which can have consecutive ids.
  const oneDigitOff = (r: Suggestion) =>
    c.registration_id !== null && digitsApart(r.registration_id, c.registration_id) === 1 && !namesMatch(r.business_name, c.business_name);
  return only(free) ?? only(free.filter((r) => r.strength === 3)) ?? (unit ? only(free.filter((r) => unitOf(r.license_address) === unit)) : null) ?? only(free.filter(oneDigitOff));
}

/** How many digits of the listing's id differ from the best match's. */
export const digitsOff = (c: Case): number => (c.best && c.registration_id ? digitsApart(c.best.registration_id, c.registration_id) : Infinity);

/** The listings that show the case's id: at its registered address and elsewhere, the host's own and other hosts'. */
export function sharing(c: Case) {
  const others = c.listings_on_registration.filter((o) => o.listing_id !== c.listing_id);
  const isAt = (o: ListingOnRegistration) => o.distance_m !== null && o.distance_m <= FAR_METERS;
  const isMine = (o: ListingOnRegistration) => o.host_id !== null && o.host_id === c.host_id;
  return {
    mineAt: others.filter((o) => isAt(o) && isMine(o)),
    theirsAt: others.filter((o) => isAt(o) && !isMine(o)),
    mineElsewhere: others.filter((o) => !isAt(o) && isMine(o)),
  };
}

/**
 * Every row as a case, in the order of `PROBLEMS`. When a host shows one id on
 * several listings and none is at its address, a business with unused
 * registrations near every one of them, at more than one address, is probably
 * the host's.
 */
export function classifyAll(rows: CaseRow[]): Case[] {
  const cases = rows.map(classify);
  const sets = new Map<string, Case[]>();
  for (const c of cases) {
    if (c.problem !== 'far' || sharing(c).mineAt.length > 0) continue;
    const key = `${c.host_id} ${c.registration_id}`;
    sets.set(key, [...(sets.get(key) ?? []), c]);
  }
  const businesses = new Map<Case, Set<string>>();
  for (const set of sets.values()) {
    if (set.length < 2) continue;
    const unused = set.map((c) => c.registrations_near_listing.filter((r) => r.free && norm(r.business_name).length >= 5));
    const nearAll = [...new Set(unused[0]!.map((r) => norm(r.business_name)))].filter(
      (name) =>
        unused.every((near) => near.some((r) => norm(r.business_name) === name)) &&
        new Set(unused.flat().filter((r) => norm(r.business_name) === name).map((r) => street(r.address))).size > 1,
    );
    for (const c of set) businesses.set(c, new Set(nearAll));
  }
  return sortCases(
    cases.map((c) => {
      const names = businesses.get(c);
      if (!names?.size) return c;
      return withSuggestions({
        ...c,
        registrations_near_listing: c.registrations_near_listing.map((r) =>
          r.free && r.reasons.length === 0 && names.has(norm(r.business_name))
            ? { ...r, reasons: ["This business has unused registrations near each of the host's listings that show this number"], strength: 1 }
            : r,
        ),
      });
    }),
  );
}

const ORDER = Object.fromEntries(PROBLEMS.map((p, i) => [p.key, i])) as Record<Problem, number>;

/** Cases in the order of `PROBLEMS`, each problem in the query's order. */
const sortCases = (cases: Case[]) =>
  cases.map((c, i) => [c, i] as const).sort(([a, i], [b, j]) => ORDER[a.problem] - ORDER[b.problem] || i - j).map(([c]) => c);

export const title = (text: string | null | undefined) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** '6605 STELLA PL, ANCHORAGE, AK 99507' reads as '6605 Stella Pl'. */
export const street = (address: string | null | undefined) =>
  (title(address).split(',')[0] ?? '').trim().toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase());

export const quoted = (text: string | null | undefined) => `“${title(text)}”`;

