import { useEffect, useMemo, useRef, type FC } from 'react';

import { RENT_ADS } from '../prices/offerSources';
import { useRoute } from '../records/route';
import { sqlLiteral } from '@anchorage-housing/utils/sql';
import type { Column, RecordType } from '../records/types';
import { Grid } from '../workspace/Grid';
import { RECORD_SOURCES } from '../workspace/sources';
import { useView, type Source } from '../workspace/view';

/** The records behind one figure. */
export interface List {
  /** Whose records they are, and how many. */
  title: string;
  /** What the figure says, in a sentence. */
  text: string;
  of: 'dwelling' | 'listing' | 'person' | 'ad';
  ids: string[];
}

/** What sort of owner someone is, by `who_people.sort`. */
const SORT = { person: 'Person', trust: 'Trust', small_company: 'Person, through a company', company: 'Company', not_owner: 'Owns none of them' };

const PLACE = { property: 'At a listed dwelling of theirs', muni: 'In the Muni', alaska: 'Elsewhere in Alaska', outside: 'Outside Alaska', unknown: 'Not known' };
const EVIDENCE = { exemption: 'Tax exemption', voter_reviewed: 'Voter record, matched by AI review', voter_unchecked: 'Voter record, matched by rule', license: 'Business license only', bill: 'Tax bill only' };
const OPERATED_BY = { owner: 'The owner', owner_small: 'The owner and a small operator', owner_large: 'The owner and a large operator', small: 'A small operator', large: 'A large operator', unknown: 'Owner not known' };
const evidence: Column = {
  key: 'evidence', label: 'How we know', kind: 'tag', width: 190, values: Object.keys(EVIDENCE), names: EVIDENCE, ordered: true,
  help: "What the place rests on, best first. A tax exemption is the owner's own claim to live there. A voter record was matched to them by an AI that compared the records, or by a rule that compares name and address. Either could be someone else's. A business license or tax bill only shows an office or where mail goes.",
  empty: 'We have no place for them.',
};

const PEOPLE_COLUMNS: Column[] = [
  { key: 'label', label: 'Name', kind: 'text', width: 260, help: "An owner's name as the Muni's property records spell it, or a host's or co-host's name on Airbnb." },
  {
    key: 'sort', label: 'Sort of owner', kind: 'tag', width: 190, values: Object.keys(SORT), names: SORT,
    help: "Whose name their listed dwellings are in. A company counts as its people if its State filing names one to four people and no other organization, and says one of them owns it, or if we joined it to a person's own property. Someone who owns none runs dwellings for others, or is an owner we could not match.",
  },
  {
    key: 'place', label: 'Lives or is based', kind: 'tag', width: 210, values: Object.keys(PLACE), names: PLACE,
    help: 'This is our best estimate from public records, and it can be wrong. For someone with several dwellings, it is the place nearest to any of them, whether or not that one is in this group.',
  },
  evidence,
  { key: 'owns', label: 'Owns', kind: 'int', width: 90, help: 'Listed dwellings they own in the Muni, in this group or not.' },
  { key: 'runs', label: 'Runs', kind: 'int', width: 90, help: 'Listed dwellings they run in the Muni as the host or a co-host, their own or not, in this group or not.' },
  { key: 'dwelling_ids', label: 'Which dwellings', kind: 'links', to: 'dwelling', width: 320, help: 'All they own or run in the Muni, in this group or not.' },
  { key: 'host_ids', label: 'Hosts on Airbnb', kind: 'links', to: 'host', width: 220, help: 'The Airbnb accounts that host or co-host the dwellings they own, or an operator’s own accounts.', empty: 'No listed dwelling of theirs names a host.' },
  { key: 'company_people', label: 'People in the State filing', kind: 'text', width: 240, help: 'For a small company, everyone its filing with the State names.', empty: 'Only small companies have these here.' },
  { key: 'linked_ids', label: 'Matched to', kind: 'links', to: 'person_or_org', width: 300, help: 'The people, companies and trusts this name is matched to, by an AI reviewer or because it can be only one.', empty: 'Not matched to anyone yet.' },
  { key: 'owner_names', label: 'All names on property records', kind: 'text', width: 320, help: 'Where one owner has several names on the records, such as their own and their company’s.', empty: 'The name shown first is the only one.' },
];

const PEOPLE: Source = {
  table: 'who_people',
  needs: 'owners',
  noun: 'people and companies',
  opens: (row) => ({ type: row.opens_type as RecordType, id: String(row.opens_id) }),
  idKey: 'id',
  labelKey: 'label',
  columns: PEOPLE_COLUMNS,
  mapped: false,
  defaultSort: { key: 'runs', desc: true },
};

const SOURCES: Record<List['of'], { source: Source; columns?: string[]; hint: string }> = {
  dwelling: {
    source: {
      ...RECORD_SOURCES.dwelling,
      table: '(SELECT r.*, w.place, w.evidence, w.operated_by, w.cohost_ids FROM records_dwellings r JOIN who_dwellings w ON w.dwelling_id = r.id)',
      needs: 'owners',
      mapped: false,
      columns: [
        ...RECORD_SOURCES.dwelling.columns,
        {
          key: 'place', label: 'Owner lives or is based', kind: 'tag', width: 210, values: Object.keys(PLACE), names: { ...PLACE, property: 'On the property', muni: 'Elsewhere in the Muni' },
          help: 'This is our best estimate from public records, and it can be wrong.',
        },
        evidence,
        {
          key: 'operated_by', label: 'Who operates it', kind: 'tag', width: 220, values: Object.keys(OPERATED_BY), names: OPERATED_BY,
          help: 'From the host and co-hosts its listings name. The owner includes anyone close to them. A large operator runs 5 or more listed dwellings in the Muni.',
        },
        { key: 'cohost_ids', label: 'Co-hosts', kind: 'links', to: 'host', searchNames: true, width: 320, help: 'Others its listings name as helping run them. Airbnb gives only a first name or a business name.', empty: 'Its listings name no co-host.' },
      ],
    },
    columns: ['label', 'owned_by', 'place', 'evidence', 'operated_by', 'host_ids', 'cohost_ids', 'listing_ids', 'dwelling_type', 'community_council', 'bedrooms', 'parcel_id'],
    hint: 'Click a row to open the dwelling.',
  },
  listing: {
    source: { ...RECORD_SOURCES.listing, mapped: false },
    columns: ['label', 'host_id', 'cohost_ids', 'dwelling_ids', 'owned_by', 'listing_kind', 'bedrooms', 'registration', 'url'],
    hint: 'Click a row to open the listing.',
  },
  person: { source: PEOPLE, hint: "Click a row to open an owner's property record or a host's profile, or a badge to open what it names." },
  ad: { source: RENT_ADS, columns: ['label', 'rent', 'offer', 'building_kind', 'bedrooms', 'bathrooms', 'sqft', 'community_council', 'parcel_id', 'posted_on', 'url'], hint: 'The last column opens the post on Facebook.' },
};

/** The records behind a figure, in a dialog under any record opened from it. Esc, the close button or a click outside closes it. */
export const RecordList: FC<{ list: List; onClose: () => void }> = ({ list, onClose }) => {
  const { hint, columns } = SOURCES[list.of];
  const source = useMemo<Source>(() => {
    const { source } = SOURCES[list.of];
    return { ...source, table: `(SELECT * FROM ${source.table} WHERE id IN (${list.ids.map(sqlLiteral).join(', ')})) AS listed` };
  }, [list]);
  const view = useView(source);
  const { open } = useRoute();
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    dialog.current?.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    // A record over the list, or a menu in it, takes the key first.
    if (open.length > 0) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open.length, onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={list.title}
        tabIndex={-1}
        className="bg-background relative flex h-[calc(100dvh-3rem)] w-[min(80rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border shadow-2xl outline-none"
      >
        <header className="flex items-start gap-3 border-b px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{list.title}</h2>
            <p className="text-sm">{list.text}</p>
            <p className="text-muted-foreground mt-0.5 text-xs">{hint}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)" className="text-muted-foreground hover:text-foreground px-2 text-xl leading-none">
            ×
          </button>
        </header>
        <div className="min-h-0 flex-1">
          <Grid view={view} columns={columns} />
        </div>
      </div>
    </div>
  );
};
