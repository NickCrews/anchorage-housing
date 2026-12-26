/** The cases as rows for a spreadsheet, and the search that picks which. */
import { toIsoDate } from '@anchorage-housing/utils/dates';
import { caseText, PROBLEM_LABEL, PROBLEM_NEXT, PROBLEMS, rented, rentedLabel, title, type Case, type Problem } from './problems.ts';

/** A case and its place in the full list, which filtering does not change. */
export type Numbered = readonly [c: Case, index: number];

/** The cases of one kind, renting one thing, whose names, ids or addresses hold `search`. */
export function filterCases(cases: Case[], { problem, rents, search }: { problem: Problem | 'all'; rents: string; search: string }): Numbered[] {
  const needle = search.trim().toLowerCase();
  return cases
    .map((c, i) => [c, i] as const)
    .filter(
      ([c]) =>
        (problem === 'all' || c.problem === problem) &&
        (rents === 'all' || rented(c).what === rents) &&
        (!needle ||
          [c.listing_name, rentedLabel(c), c.host_name, c.registration_id, c.business_name, c.registered_address, c.place_address, c.listing_id].some((v) =>
            v?.toLowerCase().includes(needle),
          )),
    );
}

const isoDate = (epochMs: number) => toIsoDate(new Date(epochMs));

export const pinLabel = (exact: boolean) => (exact ? 'Exact' : 'Approximate');

/** Every row carries it, so a row copied out of the file keeps it. */
const EXPORT_NOTE = 'A lead to check, not a finding of non-compliance. Only the Muni decides that.';

const EXPORT_COLUMNS: [string, (c: Case, i: number) => unknown][] = [
  ['Case', (_c, i) => i + 1],
  ['To check', (c) => PROBLEM_LABEL[c.problem]],
  ['Registration shown', (c) => c.registration_id],
  ['Registration status', (c) => c.registration_status],
  ['Registered business name', (c) => title(c.business_name)],
  ['Registered address', (c) => title(c.registered_address)],
  ['Mapped at', (c) => title(c.place_address)],
  ['Mapped from', (c) => c.place_source ?? ''],
  ['Registered lat', (c) => c.registered_lat],
  ['Registered lng', (c) => c.registered_lng],
  ['License page', (c) => c.license_url],
  ['Airbnb listing ID', (c) => c.listing_id],
  ['Airbnb listing title', (c) => title(c.listing_name)],
  ['Guest rents', (c) => rented(c).what],
  ['Building', (c) => rented(c).building ?? ''],
  ['Airbnb URL', (c) => c.listing_url],
  ['Airbnb host', (c) => title(c.host_name)],
  ['Airbnb host ID', (c) => c.host_id],
  ['Listing last read', (c) => (c.listing_seen_date == null ? '' : isoDate(c.listing_seen_date))],
  ['Airbnb pin', (c) => pinLabel(c.listing_pin_is_exact)],
  ['Airbnb lat', (c) => c.listing_lat],
  ['Airbnb lng', (c) => c.listing_lng],
  ['Distance (m)', (c) => c.distance_m],
  ['Listings showing this id', (c) => (c.registration_id ? c.listings_on_registration.length : '')],
  ["Host's Anchorage listings", (c) => c.host_listings.length || ''],
  ["Host's listings that say Exempt", (c) => (c.host_listings.length ? c.host_listings.filter((o) => o.claims_exempt).length : '')],
  ['Matching registrations near the listing', (c) => c.suggested_registrations.map((r) => `${r.registration_id} ${title(r.business_name)}`).join('; ')],
  ['What the records show', (c) => caseText(c)],
  ['What may explain it', (c) => PROBLEMS.find((p) => p.key === c.problem)?.explanations],
  ['What would clear it up', (c) => PROBLEM_NEXT[c.problem]],
  ['Note', () => EXPORT_NOTE],
];

/** A header row, then a row for each case. */
const exportRows = (cases: readonly Numbered[], licenseDate: number | null): string[][] => [
  [...EXPORT_COLUMNS.map(([header]) => header), 'Registrations as of'],
  ...cases.map(([c, i]) => [...EXPORT_COLUMNS.map(([, value]) => String(value(c, i) ?? '')), licenseDate === null ? '' : isoDate(licenseDate)]),
];

/** Tab-separated, to paste into a spreadsheet. */
export const casesTsv = (cases: readonly Numbered[], licenseDate: number | null): string =>
  exportRows(cases, licenseDate)
    .map((row) => row.map((v) => v.replace(/[\t\n\r]+/g, ' ')).join('\t'))
    .join('\n');

export const casesCsv = (cases: readonly Numbered[], licenseDate: number | null): string =>
  exportRows(cases, licenseDate)
    .map((row) => row.map((v) => `"${v.replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
