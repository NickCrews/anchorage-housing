import { Link } from '@tanstack/react-router';
import { useEffect, useState, type FC, type ReactNode } from 'react';
import { Loading } from '../components/Loading';
import { useRoomStore } from '../store';
import { Overview } from './Overview';
import { ensureLinkage } from '../lib/siteDatabase';
import { Section } from './Section';
import { int, isoDate, pct1 } from '../format';
import { useRows } from '../lib/query';
import {
  BY_REVIEWER_SQL,
  CONFLICTS_SQL,
  COUNCIL_COVERAGE_SQL,
  COUNCILS_SQL,
  MAIL_DROP_PROPOSALS_SQL,
  mentionsOfSql,
  mentionsSql,
  personSql,
  proposalsSql,
  relationsSql,
  SHARED_ADDRESSES_SQL,
  SOURCE_STATS_SQL,
  UNMATCHED_SQL,
  widestSql,
} from '../queries/linkage';
import { Select } from '../components/ui';

/**
 * The admin page for how the records are linked, at `/admin/linkage` and in no
 * menu. `Overview` shows how much is linked and whether the runs work. Below it,
 * once the name views are ready, is the review of names: what each source has
 * left, the backlog, and the links most likely to be wrong. Links are made
 * with `pnpm names`; the page prints the command for each proposal.
 */
export const Linkage: FC = () => (
  <main className="bg-background h-full overflow-y-auto">
    <div className="mx-auto flex max-w-7xl flex-col gap-8 p-6 text-sm">
      <header>
        <h1 className="text-xl font-semibold">Linkage</h1>
        <p className="text-muted-foreground max-w-4xl">
          How listings, registrations, parcels, hosts, voters and State filings are tied to dwellings, people and organizations. Every record is
          browsable in <Link className="text-primary underline" to="/explore/{-$type}" params={{ type: 'people' }}>the explorer</Link>.
        </p>
      </header>
      <Overview />
      <PreparedGate>
        <Review />
      </PreparedGate>
    </div>
  </main>
);

const PreparedGate: FC<{ children: ReactNode }> = ({ children }) => {
  const load = useRoomStore((s) => s.dataInit.load);
  const getConnector = useRoomStore((s) => s.db.getConnector);
  const [state, setState] = useState<{ ready: boolean; error: string | null }>({
    ready: false,
    error: null,
  });
  useEffect(() => {
    load().then(getConnector).then(ensureLinkage).then(
      () => setState({ ready: true, error: null }),
      (err: unknown) =>
        setState({
          ready: false,
          error: err instanceof Error ? err.message : String(err),
        }),
    );
  }, [load, getConnector]);
  if (state.error) return <pre className="text-destructive text-xs whitespace-pre-wrap">{state.error}</pre>;
  if (!state.ready) return <Loading message="Linking the names" />;
  return <>{children}</>;
};

const Review: FC = () => {
  const [council, setCouncil] = useState(ALL);
  const [linkedId, setLinkedId] = useState<string | null>(null);
  return (
    <>
      <SourceStats />
      <CouncilCoverage />
      <Lookup linkedId={linkedId} setLinkedId={setLinkedId} />
      <Proposals council={council} choose={<CouncilSelect value={council} onChange={setCouncil} />} />
      <Conflicts setLinkedId={setLinkedId} />
      <WidestLinked council={council} setLinkedId={setLinkedId} />
      <SharedKeys setLinkedId={setLinkedId} />
      <UnmatchedFacts />
      <MailDropProposals />
      <ByReviewer />
    </>
  );
};

/** An id of a person or organization. */
const ID = /^(psn|org)(voter|state|manual)\S+$/;

const shell = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

const ALL = '(all)';

const CouncilSelect: FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const { rows } = useRows(COUNCILS_SQL);
  return (
    <Select
      label="Community council"
      value={value}
      options={[{ value: ALL, label: ALL }, ...rows.map((r) => ({ value: r.council, label: r.council }))]}
      onChange={onChange}
    />
  );
};

type Column<Row> = {
  key: string;
  label: string;
  render?: (row: Row) => ReactNode;
  numeric?: boolean;
};

function show(value: unknown): ReactNode {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return asArray(value).join(' · ');
  if (typeof value === 'boolean') return value ? 'yes' : '';
  if (typeof value === 'number') return int(value);
  return String(value);
}

function Table<Row extends Record<string, unknown>>({
  query,
  columns,
  empty = 'None.',
}: {
  query: string;
  columns: Column<Row>[];
  empty?: string;
}) {
  const { rows, isLoading, error } = useRows<Row>(query);
  if (error) return <pre className="text-destructive text-xs whitespace-pre-wrap">{error.message}</pre>;
  if (isLoading) return <Loading />;
  if (rows.length === 0) return <p className="text-muted-foreground">{empty}</p>;
  return (
    <div className="max-h-[32rem] overflow-auto rounded-md border">
      <table className="w-full border-collapse text-xs">
        <thead className="bg-muted sticky top-0">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={'px-2 py-1 font-medium ' + (c.numeric ? 'text-right' : 'text-left')}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t align-top">
              {columns.map((c) => (
                <td key={c.key} className={'px-2 py-1 ' + (c.numeric ? 'text-right tabular-nums' : '')}>
                  {c.render ? c.render(row) : show(row[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object' && 'toArray' in value)
    return [...(value as { toArray: () => unknown[] }).toArray()];
  return [];
}

function firstFew(value: unknown, n = 3): string {
  const items = asArray(value);
  return items.slice(0, n).join(' · ') + (items.length > n ? ` · +${items.length - n}` : '');
}

const IdLink: FC<{ id: unknown; setLinkedId: (id: string) => void }> = ({ id, setLinkedId }) =>
  typeof id === 'string' ? (
    <button className="text-primary font-mono hover:underline" onClick={() => setLinkedId(id)}>
      {id}
    </button>
  ) : null;

const IdLinks: FC<{ ids: unknown; setLinkedId: (id: string) => void }> = ({ ids, setLinkedId }) => (
  <span className="flex flex-wrap gap-2">
    {asArray(ids).map((id) => (
      <IdLink key={String(id)} id={id} setLinkedId={setLinkedId} />
    ))}
  </span>
);

const Command: FC<{ text: string }> = ({ text }) => (
  <button
    title="Copy"
    className="hover:bg-muted max-w-md truncate rounded px-1 text-left font-mono text-[11px]"
    onClick={() => void navigator.clipboard.writeText(text)}
  >
    {text}
  </button>
);

type StatRow = {
  source: string;
  role: string;
  mentions: number;
  linked: number;
  linked_by_rule: number;
  conflict: number;
  ignored: number;
  unlinked: number;
  str_mentions: number;
  str_linked: number;
  str_linked_by_rule: number;
  str_unlinked: number;
};

const share = (part: number, whole: number) => (whole ? pct1(part / whole) : '');

const SourceStats: FC = () => (
  <Section
    title="Names by source"
    note="A mention is one appearance of a name in a source. STR mentions are those on a parcel, registration, host or co-host with an active STR."
  >
    <Table<StatRow>
      query={SOURCE_STATS_SQL}
      columns={[
        { key: 'source', label: 'Source' },
        { key: 'role', label: 'Role' },
        { key: 'mentions', label: 'Mentions', numeric: true },
        { key: 'linked', label: 'Linked', numeric: true },
        {
          key: 'linked_share',
          label: '%',
          numeric: true,
          render: (r) => share(r.linked, r.mentions),
        },
        { key: 'linked_by_rule', label: 'By rule', numeric: true },
        { key: 'conflict', label: 'Conflict', numeric: true },
        { key: 'ignored', label: 'Ignored', numeric: true },
        { key: 'str_mentions', label: 'STR mentions', numeric: true },
        { key: 'str_linked', label: 'STR linked', numeric: true },
        {
          key: 'str_share',
          label: '%',
          numeric: true,
          render: (r) => share(r.str_linked, r.str_mentions),
        },
        { key: 'str_linked_by_rule', label: 'By rule', numeric: true },
      ]}
    />
  </Section>
);

const CouncilCoverage: FC = () => (
  <Section
    title="STR mentions by community council"
    note="Share of each role's active-STR mentions that are linked or ignored."
  >
    <Table<Record<string, number | string>>
      query={COUNCIL_COVERAGE_SQL}
      columns={[
        { key: 'community_council', label: 'Council' },
        { key: 'owners', label: 'Owners', numeric: true },
        {
          key: 'o',
          label: 'linked',
          numeric: true,
          render: (r) => share(Number(r.owners_done), Number(r.owners)),
        },
        { key: 'registrants', label: 'Registrants', numeric: true },
        {
          key: 'r',
          label: 'linked',
          numeric: true,
          render: (r) => share(Number(r.registrants_done), Number(r.registrants)),
        },
        { key: 'hosts', label: 'Hosts', numeric: true },
        {
          key: 'h',
          label: 'linked',
          numeric: true,
          render: (r) => share(Number(r.hosts_done), Number(r.hosts)),
        },
        { key: 'conflicts', label: 'Conflicts', numeric: true },
      ]}
    />
  </Section>
);

type ProposalRow = {
  name_key: string;
  address_key: string;
  example_name: string;
  example_address: string;
  roles: string[];
  str_mentions: number;
  mentions: number;
  rule: string;
  linked_id: string | null;
  linked_name: string | null;
  shares_word: boolean | null;
  related_keys: string[] | null;
};

function decideCommand(r: ProposalRow): string {
  const address = r.address_key ? `--address-key ${shell(r.address_key)}` : '--any-address';
  const who = r.linked_id
    ? `--id ${r.linked_id}`
    : `--new-kind KIND --new-name ${shell(r.example_name ?? r.name_key)}`;
  return `pnpm names decide --name-key ${shell(r.name_key)} ${address} ${who} --by YOU`;
}

const Proposals: FC<{ council: string; choose: ReactNode }> = ({ council, choose }) => (
  <Section
    title="Review backlog"
    aside={choose}
    note={
      <>
        Unlinked evidence keys and who they might be, STR mentions first. <code>same_name</code> and{' '}
        <code>same_address</code> point at someone already linked to the same name or address;{' '}
        <code>owner_of_hosted</code> at the owner of a host&apos;s or co-host&apos;s listings; <code>new</code> means nobody known fits. Click
        a command to copy it.
      </>
    }
  >
    <Table<ProposalRow>
      query={proposalsSql(council === ALL ? null : council)}
      columns={[
        { key: 'example_name', label: 'Name' },
        { key: 'example_address', label: 'Address' },
        { key: 'roles', label: 'Roles' },
        { key: 'str_mentions', label: 'STR', numeric: true },
        { key: 'rule', label: 'Rule' },
        {
          key: 'linked_name',
          label: 'Might be',
          render: (r) => (r.linked_id ? `${r.linked_id} ${r.linked_name}` : ''),
        },
        { key: 'shares_word', label: 'Shares word' },
        { key: 'related_keys', label: 'Related keys', render: (r) => firstFew(r.related_keys) },
        {
          key: 'command',
          label: 'Command',
          render: (r) => <Command text={decideCommand(r)} />,
        },
      ]}
      empty="No unlinked keys with proposals here."
    />
  </Section>
);

const Conflicts: FC<{ setLinkedId: (id: string) => void }> = ({ setLinkedId }) => (
  <Section
    title="Conflicts"
    note="Evidence keys whose links at the same specificity disagree: is for more than one, or is beside includes. Settle each with an is_not for the wrong one, or with includes for each a name lists."
  >
    <Table<Record<string, unknown>>
      query={CONFLICTS_SQL}
      columns={[
        { key: 'example_name', label: 'Name' },
        { key: 'example_address', label: 'Address' },
        { key: 'mentions', label: 'Mentions', numeric: true },
        {
          key: 'linked_ids',
          label: 'Linked to',
          render: (r) => <IdLinks ids={r.linked_ids} setLinkedId={setLinkedId} />,
        },
      ]}
    />
  </Section>
);

const WidestLinked: FC<{
  council: string;
  setLinkedId: (id: string) => void;
}> = ({ council, setLinkedId }) => (
  <Section
    title="Widest"
    note="The people and organizations linked to the most distinct names and addresses. One that is really several shows unrelated example names or mailing places here."
  >
    <Table<Record<string, unknown>>
      query={widestSql(council === ALL ? null : council)}
      columns={[
        {
          key: 'linked_id',
          label: 'Id',
          render: (r) => <IdLink id={r.linked_id} setLinkedId={setLinkedId} />,
        },
        { key: 'kind', label: 'Kind' },
        { key: 'name', label: 'Name' },
        { key: 'name_keys', label: 'Names', numeric: true },
        { key: 'address_keys', label: 'Addresses', numeric: true },
        { key: 'mentions', label: 'Mentions', numeric: true },
        { key: 'example_names', label: 'Example names' },
        { key: 'mailing_places', label: 'Mailing places' },
      ]}
    />
  </Section>
);

const SharedKeys: FC<{ setLinkedId: (id: string) => void }> = ({ setLinkedId }) => (
  <Section
    title="Addresses shared by several"
    note="Non-mail-drop address keys whose mentions link to more than one owner group. Often a couple, or a person and their LLC, without a relation, or a mail drop not yet recorded."
  >
    <Table<Record<string, unknown>>
      query={SHARED_ADDRESSES_SQL}
      columns={[
        { key: 'address_key', label: 'Address key' },
        { key: 'groups', label: 'Groups', numeric: true },
        {
          key: 'linked_ids',
          label: 'Linked to',
          render: (r) => <IdLinks ids={r.linked_ids} setLinkedId={setLinkedId} />,
        },
        { key: 'example_names', label: 'Names' },
      ]}
    />
  </Section>
);

const UnmatchedFacts: FC = () => (
  <Section
    title="Links matching no mention"
    note="A source changed its spelling, or the key functions changed. These links do nothing until a mention has their evidence key again."
  >
    <Table<Record<string, unknown>>
      query={UNMATCHED_SQL}
      columns={[
        { key: 'decided_by', label: 'By' },
        { key: 'name_key', label: 'Name key' },
        { key: 'address_key', label: 'Address key' },
        { key: 'verdict', label: 'Verdict' },
        { key: 'linked_id', label: 'Id' },
        { key: 'example_name', label: 'Example' },
      ]}
    />
  </Section>
);

const MailDropProposals: FC = () => (
  <Section
    title="Possible mail drops"
    note="Addresses shared by many unrelated surnames: mailbox stores, offices, apartment buildings without unit numbers. Record one with pnpm names mail-drop so it stops joining names."
  >
    <Table<Record<string, unknown>>
      query={MAIL_DROP_PROPOSALS_SQL}
      columns={[
        { key: 'address_key', label: 'Address key' },
        { key: 'surnames', label: 'Surnames', numeric: true },
        { key: 'mentions', label: 'Mentions', numeric: true },
        { key: 'example_names', label: 'Example names' },
        {
          key: 'command',
          label: 'Command',
          render: (r) => (
            <Command text={`pnpm names mail-drop ${shell(String(r.address_key))} --by YOU --note ''`} />
          ),
        },
      ]}
    />
  </Section>
);

const ByReviewer: FC = () => (
  <Section title="Links by reviewer" note="Links in the files, by who made them and their verdict.">
    <Table<Record<string, unknown>>
      query={BY_REVIEWER_SQL}
      columns={[
        { key: 'decided_by', label: 'By' },
        { key: 'verdict', label: 'Verdict' },
        { key: 'any_address', label: 'Any address' },
        { key: 'links', label: 'Links', numeric: true },
        {
          key: 'last_decided',
          label: 'Last',
          render: (r) => (r.last_decided ? isoDate(Number(r.last_decided)) : ''),
        },
      ]}
    />
  </Section>
);

const Lookup: FC<{
  linkedId: string | null;
  setLinkedId: (id: string | null) => void;
}> = ({ linkedId, setLinkedId }) => {
  const [search, setSearch] = useState('');
  const term = search.trim();
  return (
    <Section title="Look up" note="Search mentions by name or address, or open one by id.">
      <div className="flex gap-2">
        <input
          className="bg-background w-96 rounded-md border px-2 py-1"
          placeholder="Name, address, psnvoter123 or orgstate123"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ID.test(term)) setLinkedId(term);
          }}
        />
        {linkedId && (
          <button className="text-muted-foreground hover:text-foreground" onClick={() => setLinkedId(null)}>
            close {linkedId}
          </button>
        )}
      </div>
      {term.length >= 3 && !ID.test(term) && (
        <Table<Record<string, unknown>>
          query={mentionsSql(term)}
          columns={[
            { key: 'source', label: 'Source' },
            { key: 'role', label: 'Role' },
            { key: 'name', label: 'Name' },
            { key: 'address', label: 'Address' },
            { key: 'str_active', label: 'STR' },
            { key: 'status', label: 'Status' },
            {
              key: 'linked_ids',
              label: 'Linked to',
              render: (r) => <IdLinks ids={r.linked_ids} setLinkedId={setLinkedId} />,
            },
          ]}
        />
      )}
      {linkedId && <Detail linkedId={linkedId} setLinkedId={setLinkedId} />}
    </Section>
  );
};

const Detail: FC<{
  linkedId: string;
  setLinkedId: (id: string) => void;
}> = ({ linkedId, setLinkedId }) => (
  <div className="flex flex-col gap-3 rounded-md border p-3">
    <Table<Record<string, unknown>>
      query={personSql(linkedId)}
      columns={[
        { key: 'linked_id', label: 'Id' },
        {
          key: 'group_id',
          label: 'Group',
          render: (r) => <IdLink id={r.group_id} setLinkedId={setLinkedId} />,
        },
        { key: 'kind', label: 'Kind' },
        { key: 'name', label: 'Name' },
        { key: 'parcels', label: 'Parcels', numeric: true },
        { key: 'str_parcels', label: 'STR parcels', numeric: true },
        { key: 'listings_hosted', label: 'Listings hosted', numeric: true },
        { key: 'registrations_active', label: 'Registrations', numeric: true },
        { key: 'mailing_places', label: 'Mailing places' },
        {
          key: 'homeowner_exemption_addresses',
          label: 'Homeowner exemption at',
        },
      ]}
      empty={`${linkedId} is not in the files under curated/names/.`}
    />
    <Table<Record<string, unknown>>
      query={relationsSql(linkedId)}
      columns={[
        {
          key: 'linked_id',
          label: 'Id',
          render: (r) => <IdLink id={r.linked_id} setLinkedId={setLinkedId} />,
        },
        { key: 'relation', label: 'Relation' },
        {
          key: 'org_id',
          label: 'Of',
          render: (r) => <IdLink id={r.org_id} setLinkedId={setLinkedId} />,
        },
        { key: 'decided_by', label: 'By' },
        { key: 'note', label: 'Note' },
      ]}
      empty="No relations."
    />
    <Table<Record<string, unknown>>
      query={mentionsOfSql(linkedId)}
      columns={[
        { key: 'source', label: 'Source' },
        { key: 'role', label: 'Role' },
        { key: 'record_key', label: 'Record' },
        { key: 'name', label: 'Name' },
        { key: 'address', label: 'Address' },
        { key: 'community_council', label: 'Council' },
        { key: 'str_active', label: 'STR' },
        { key: 'rule', label: 'Rule' },
        { key: 'ids_named', label: 'Named', numeric: true },
      ]}
      empty="No mentions."
    />
  </div>
);
