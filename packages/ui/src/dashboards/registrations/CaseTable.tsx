import { casesCsv, casesTsv, filterCases } from '@anchorage-housing/registration-problems/export';
import { distance, PROBLEMS, registeredPlace, rented, title, type Case, type Problem } from '@anchorage-housing/registration-problems/problems';
import { useMemo, useState, type FC } from 'react';
import { int, isoDate } from '../../format';
import { Select } from '../../story/ui';
import { HostLink, ListingLink, ProblemTag, RegistrationLink } from './parts';

const BUTTON = 'hover:bg-muted rounded-md border px-2.5 py-1';
const HEADERS = ['#', 'Airbnb listing', 'Guest rents', 'What to check', 'Registration shown', 'Pin to registered address', 'Nearby registration that may match'];

/** Every case, to filter, copy and download. Picking one shows its records. */
export const CaseTable: FC<{
  cases: Case[];
  current: number;
  onPick: (index: number) => void;
  listingDate: number | null;
  licenseDate: number | null;
}> = ({ cases, current, onPick, listingDate, licenseDate }) => {
  const [problem, setProblem] = useState<Problem | 'all'>('all');
  const [rents, setRents] = useState('all');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const shown = useMemo(() => filterCases(cases, { problem, rents, search }), [cases, problem, rents, search]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(casesTsv(shown, licenseDate));
      setStatus('Copied. Paste into a spreadsheet.');
    } catch {
      setStatus('Copy was blocked by the browser; use Download CSV.');
    }
    setTimeout(() => setStatus(''), 4000);
  };
  const download = () => {
    // The byte order mark tells Excel the file is UTF-8.
    const url = URL.createObjectURL(new Blob([`\uFEFF${casesCsv(shown, licenseDate)}`], { type: 'text/csv;charset=utf-8' }));
    const name = `anchorage-registrations-to-check${listingDate === null ? '' : `-${isoDate(listingDate)}`}.csv`;
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <p className="text-muted-foreground">Select a row to see its records and a map below. “Guest rents” is what the host chose on Airbnb.</p>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Select
          label="To check"
          value={problem}
          options={[{ value: 'all', label: 'Everything' }, ...PROBLEMS.filter((p) => cases.some((c) => c.problem === p.key)).map((p) => ({ value: p.key, label: p.label }))]}
          onChange={setProblem}
        />
        <Select
          label="Guest rents"
          value={rents}
          options={[{ value: 'all', label: 'Homes and rooms' }, ...[...new Set(cases.map((c) => rented(c).what))].sort().map((what) => ({ value: what, label: what }))]}
          onChange={setRents}
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search listing, host, id, business name or address"
          aria-label="Search"
          className="bg-background min-w-0 flex-[1_1_16rem] rounded-md border px-2 py-1"
        />
        <button type="button" className={BUTTON} onClick={copy}>
          Copy table
        </button>
        <button type="button" className={BUTTON} onClick={download}>
          Download CSV
        </button>
        <span className="text-muted-foreground">
          {int(shown.length)} {shown.length === 1 ? 'listing' : 'listings'}
        </span>
        <span role="status">{status}</span>
      </div>
      <div className="max-h-[80vh] overflow-auto rounded-lg border">
        <table className="w-full min-w-[62rem] text-left text-xs">
          <thead className="bg-muted sticky top-0 z-[1]">
            <tr>
              {HEADERS.map((h) => (
                <th key={h} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(([c, i]) => (
              <CaseRow key={c.listing_id} c={c} index={i} current={i === current} onPick={() => onPick(i)} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

const CaseRow: FC<{ c: Case; index: number; current: boolean; onPick: () => void }> = ({ c, index, current, onPick }) => {
  const { what, building } = rented(c);
  const matches = c.suggested_registrations;
  return (
    <tr
      className={`cursor-pointer border-t align-top ${current ? 'bg-blue-100' : 'hover:bg-blue-50'}`}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a, button')) onPick();
      }}
    >
      <td className="px-3 py-2 text-right tabular-nums">{index + 1}</td>
      <td className="max-w-72 space-y-1 px-3 py-2">
        <ListingLink id={c.listing_id} name={c.listing_name} url={c.listing_url} />
        <div>
          <HostLink id={c.host_id} name={c.host_name} />
        </div>
        <button type="button" className="text-primary underline" onClick={onPick}>
          See records and map
        </button>
      </td>
      <td className="px-3 py-2 whitespace-nowrap">
        {what}
        {building && <div className="text-muted-foreground">{building}</div>}
      </td>
      <td className="px-3 py-2">
        <ProblemTag problem={c.problem} />
      </td>
      <td className="max-w-64 px-3 py-2">
        {c.registration_id === null ? (
          <span className="text-muted-foreground">{c.claims_exempt ? 'Says “Exempt”' : 'none'}</span>
        ) : c.license_url ? (
          <RegistrationLink id={c.registration_id} url={c.license_url} />
        ) : (
          <>
            {c.registration_id} <span className="text-muted-foreground">not on file</span>
          </>
        )}
        {c.business_name && <div>{title(c.business_name)}</div>}
        {(c.registered_address || c.place_address) && <div className="text-muted-foreground">{registeredPlace(c)}</div>}
      </td>
      <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{distance(c.distance_m) || '—'}</td>
      <td className="max-w-64 space-y-1 px-3 py-2">
        {matches.length === 0 && <span className="text-muted-foreground">—</span>}
        {matches.slice(0, 2).map((r) => (
          <div key={r.registration_id}>
            {r.registration_id}{' '}
            <span className="text-muted-foreground">
              {title(r.business_name)}
              {r.listings_showing > 0 && ' (on another listing)'}
            </span>
          </div>
        ))}
        {matches.length > 2 && <span className="text-muted-foreground">+{matches.length - 2} more</span>}
      </td>
    </tr>
  );
};
