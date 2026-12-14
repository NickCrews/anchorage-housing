import { SpinnerPane } from '@sqlrooms/ui';
import { useEffect, useState, type FC, type ReactNode } from 'react';
import { DataStatusGate } from '../components/DataStatusGate';
import { useRoomStore } from '../store';
import { prepareLinkage } from './prepare';
import { int, isoDate, pct1 } from '../format';
import { useRows } from '../lib/query';
import { Select } from '../story/ui';

/**
 * The admin page for party linkage, at `#/linkage` and in no menu. It reads
 * the party views of the attached database (schema `str`) to show how much
 * of each source is linked to a party, what the review backlog holds, and
 * the links most likely to be wrong. Decisions are made with
 * `pnpm parties`; the page prints the command for each proposal.
 */
export const Linkage: FC = () => (
  <DataStatusGate>
    <PreparedGate>
      <Dashboard />
    </PreparedGate>
  </DataStatusGate>
);

let preparing: Promise<void> | null = null;

const PreparedGate: FC<{ children: ReactNode }> = ({ children }) => {
  const getConnector = useRoomStore((s) => s.db.getConnector);
  const [state, setState] = useState<{ ready: boolean; error: string | null }>({
    ready: false,
    error: null,
  });
  useEffect(() => {
    preparing ??= getConnector().then(prepareLinkage);
    preparing.then(
      () => setState({ ready: true, error: null }),
      (err: unknown) =>
        setState({
          ready: false,
          error: err instanceof Error ? err.message : String(err),
        }),
    );
  }, [getConnector]);
  if (state.error) return <pre className="text-destructive p-6 text-xs whitespace-pre-wrap">{state.error}</pre>;
  if (!state.ready) return <SpinnerPane className="h-full" />;
  return <>{children}</>;
};

const Dashboard: FC = () => {
  const [council, setCouncil] = useState('Girdwood');
  const [partyId, setPartyId] = useState<string | null>(null);
  return (
    <main className="bg-background h-full overflow-y-auto">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 p-6 text-sm">
        <header className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Party linkage</h1>
            <p className="text-muted-foreground">
              Mentions of owners, registrants, licensees and hosts, and the parties they are linked to. Decide with{' '}
              <code>pnpm parties</code>; see <code>docs/tables.md</code> for the views.
            </p>
          </div>
          <CouncilSelect value={council} onChange={setCouncil} />
        </header>
        <LoadRuns />
        <SourceStats />
        <CouncilCoverage />
        <PartyLookup partyId={partyId} setPartyId={setPartyId} />
        <Proposals council={council} />
        <Conflicts setPartyId={setPartyId} />
        <WidestParties council={council} setPartyId={setPartyId} />
        <SharedKeys setPartyId={setPartyId} />
        <UnmatchedDecisions />
        <MailDropProposals />
        <DecisionLog />
      </div>
    </main>
  );
};

const lit = (s: string) => `'${s.replaceAll("'", "''")}'`;
const shell = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

const ALL = '(all)';

const CouncilSelect: FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const { rows } = useRows<{ council: string }>(`
    SELECT DISTINCT community_council AS council FROM party_mentions
    WHERE str_active AND community_council IS NOT NULL ORDER BY 1`);
  return (
    <Select
      label="Community council"
      value={value}
      options={[{ value: ALL, label: ALL }, ...rows.map((r) => ({ value: r.council, label: r.council }))]}
      onChange={onChange}
    />
  );
};

const councilWhere = (council: string, column = 'community_council') =>
  council === ALL ? 'true' : `${column} = ${lit(council)}`;

const Section: FC<{ title: string; note?: ReactNode; children: ReactNode }> = ({ title, note, children }) => (
  <section className="flex flex-col gap-2">
    <h2 className="text-base font-semibold">{title}</h2>
    {note && <p className="text-muted-foreground max-w-4xl">{note}</p>}
    {children}
  </section>
);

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
  if (isLoading) return <SpinnerPane className="h-24" />;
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

const PartyLink: FC<{ id: unknown; setPartyId: (id: string) => void }> = ({ id, setPartyId }) =>
  typeof id === 'string' ? (
    <button className="text-primary font-mono hover:underline" onClick={() => setPartyId(id)}>
      {id}
    </button>
  ) : null;

const Command: FC<{ text: string }> = ({ text }) => (
  <button
    title="Copy"
    className="hover:bg-muted max-w-md truncate rounded px-1 text-left font-mono text-[11px]"
    onClick={() => void navigator.clipboard.writeText(text)}
  >
    {text}
  </button>
);

const LoadRuns: FC = () => (
  <Section title="Curated files" note="The last load of parties/ into the database.">
    <Table
      query={`SELECT loaded_at::VARCHAR AS loaded_at, git_commit, parties, decisions, relations, mail_drops
              FROM curated_load_runs ORDER BY loaded_at DESC LIMIT 1`}
      columns={[
        { key: 'loaded_at', label: 'Loaded' },
        { key: 'git_commit', label: 'Commit' },
        { key: 'parties', label: 'Parties', numeric: true },
        { key: 'decisions', label: 'Decisions', numeric: true },
        { key: 'relations', label: 'Relations', numeric: true },
        { key: 'mail_drops', label: 'Mail drops', numeric: true },
      ]}
      empty="parties/ has not been loaded into this database."
    />
  </Section>
);

type StatRow = {
  source: string;
  role: string;
  mentions: number;
  linked: number;
  conflict: number;
  not_a_party: number;
  unlinked: number;
  str_mentions: number;
  str_linked: number;
  str_unlinked: number;
};

const share = (part: number, whole: number) => (whole ? pct1(part / whole) : '');

const SourceStats: FC = () => (
  <Section
    title="By source"
    note="A mention is one appearance of a name in a source. STR mentions are those on a parcel, registration or host with an active STR."
  >
    <Table<StatRow>
      query={`SELECT * FROM party_linkage_stats ORDER BY source, role`}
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
        { key: 'conflict', label: 'Conflict', numeric: true },
        { key: 'not_a_party', label: 'Not a party', numeric: true },
        { key: 'str_mentions', label: 'STR mentions', numeric: true },
        { key: 'str_linked', label: 'STR linked', numeric: true },
        {
          key: 'str_share',
          label: '%',
          numeric: true,
          render: (r) => share(r.str_linked, r.str_mentions),
        },
      ]}
    />
  </Section>
);

const CouncilCoverage: FC = () => (
  <Section
    title="STR mentions by community council"
    note="Share of each role's active-STR mentions that are linked or marked not a party."
  >
    <Table<Record<string, number | string>>
      query={`
        SELECT community_council,
          count(*) FILTER (role = 'owner') AS owners,
          count(*) FILTER (role = 'owner' AND status IN ('linked', 'not_a_party')) AS owners_done,
          count(*) FILTER (role = 'registrant') AS registrants,
          count(*) FILTER (role = 'registrant' AND status IN ('linked', 'not_a_party')) AS registrants_done,
          count(*) FILTER (role = 'host') AS hosts,
          count(*) FILTER (role = 'host' AND status IN ('linked', 'not_a_party')) AS hosts_done,
          count(*) FILTER (status = 'conflict') AS conflicts
        FROM party_mentions_resolved
        WHERE str_active
        GROUP BY ALL
        ORDER BY owners + registrants + hosts DESC`}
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
  party_id: string | null;
  party_name: string | null;
  shares_word: boolean | null;
  related_keys: string[] | null;
};

function decideCommand(r: ProposalRow): string {
  const address = r.address_key ? `--address-key ${shell(r.address_key)}` : '--any-address';
  const party = r.party_id
    ? `--party ${r.party_id}`
    : `--new-kind KIND --new-name ${shell(r.example_name ?? r.name_key)}`;
  return `pnpm parties decide --name-key ${shell(r.name_key)} ${address} ${party} --by YOU`;
}

const Proposals: FC<{ council: string }> = ({ council }) => (
  <Section
    title="Review backlog"
    note={
      <>
        Unlinked evidence keys with a proposed party, STR mentions first. <code>same_name</code> and{' '}
        <code>same_address</code> point at a party already linked to the same name or address;{' '}
        <code>owner_of_hosted</code> at the owner of a host&apos;s listings; <code>new</code> means no party yet. Click
        a command to copy it.
      </>
    }
  >
    <Table<ProposalRow>
      query={`
        SELECT * FROM party_link_proposals
        WHERE ${council === ALL ? 'true' : `list_contains(str_community_councils, ${lit(council)})`}
        ORDER BY priority DESC, name_key, address_key, rule
        LIMIT 200`}
      columns={[
        { key: 'example_name', label: 'Name' },
        { key: 'example_address', label: 'Address' },
        { key: 'roles', label: 'Roles' },
        { key: 'str_mentions', label: 'STR', numeric: true },
        { key: 'rule', label: 'Rule' },
        {
          key: 'party_name',
          label: 'Proposed party',
          render: (r) => (r.party_id ? `${r.party_id} ${r.party_name}` : ''),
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

const Conflicts: FC<{ setPartyId: (id: string) => void }> = ({ setPartyId }) => (
  <Section
    title="Conflicts"
    note="Evidence keys with decisions for more than one party at the same specificity. Settle each with an is_not for the wrong party."
  >
    <Table<Record<string, unknown>>
      query={`
        SELECT name_key, address_key, any_value(name) AS example_name, any_value(address) AS example_address,
          count(*) AS mentions, any_value(conflict_party_ids) AS party_ids
        FROM party_mentions_resolved WHERE status = 'conflict'
        GROUP BY name_key, address_key ORDER BY mentions DESC`}
      columns={[
        { key: 'example_name', label: 'Name' },
        { key: 'example_address', label: 'Address' },
        { key: 'mentions', label: 'Mentions', numeric: true },
        {
          key: 'party_ids',
          label: 'Parties',
          render: (r) => (
            <span className="flex gap-2">
              {asArray(r.party_ids).map((id) => (
                <PartyLink key={String(id)} id={id} setPartyId={setPartyId} />
              ))}
            </span>
          ),
        },
      ]}
    />
  </Section>
);

const WidestParties: FC<{
  council: string;
  setPartyId: (id: string) => void;
}> = ({ council, setPartyId }) => (
  <Section
    title="Widest parties"
    note="Parties linked to the most distinct names and addresses. An over-merged party shows unrelated example names or mailing places here."
  >
    <Table<Record<string, unknown>>
      query={`
        SELECT p.* FROM parties p
        WHERE p.party_id <> 'P000000' AND (${
          council === ALL
            ? 'true'
            : `p.party_id IN (
          SELECT party_id FROM party_mentions_resolved WHERE str_active AND ${councilWhere(council)})`
        })
        ORDER BY p.name_keys + p.address_keys DESC, p.mentions DESC
        LIMIT 50`}
      columns={[
        {
          key: 'party_id',
          label: 'Party',
          render: (r) => <PartyLink id={r.party_id} setPartyId={setPartyId} />,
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

const SharedKeys: FC<{ setPartyId: (id: string) => void }> = ({ setPartyId }) => (
  <Section
    title="Addresses shared by several parties"
    note="Non-mail-drop address keys whose mentions link to more than one party group. Often a household and its LLC that lack a relation, or a mail drop not yet recorded."
  >
    <Table<Record<string, unknown>>
      query={`
        SELECT r.address_key, count(DISTINCT g.group_id) AS groups, list(DISTINCT r.party_id ORDER BY r.party_id) AS party_ids,
          list(DISTINCT r.name ORDER BY r.name)[:6] AS example_names
        FROM party_mentions_resolved r
        JOIN party_groups g USING (party_id)
        WHERE r.status = 'linked' AND r.address_key <> '' AND r.party_id <> 'P000000'
          AND r.address_key NOT IN (SELECT address_key FROM curated_mail_drops)
        GROUP BY r.address_key HAVING count(DISTINCT g.group_id) > 1
        ORDER BY groups DESC, r.address_key LIMIT 100`}
      columns={[
        { key: 'address_key', label: 'Address key' },
        { key: 'groups', label: 'Groups', numeric: true },
        {
          key: 'party_ids',
          label: 'Parties',
          render: (r) => (
            <span className="flex flex-wrap gap-2">
              {asArray(r.party_ids).map((id) => (
                <PartyLink key={String(id)} id={id} setPartyId={setPartyId} />
              ))}
            </span>
          ),
        },
        { key: 'example_names', label: 'Names' },
      ]}
    />
  </Section>
);

const UnmatchedDecisions: FC = () => (
  <Section
    title="Decisions matching no mention"
    note="A source changed its spelling, or the key functions changed. These decisions do nothing until a mention has their evidence key again."
  >
    <Table<Record<string, unknown>>
      query={`SELECT * FROM party_decisions_unmatched ORDER BY seq DESC LIMIT 200`}
      columns={[
        { key: 'seq', label: 'Seq', numeric: true },
        { key: 'decided_by', label: 'By' },
        { key: 'name_key', label: 'Name key' },
        { key: 'address_key', label: 'Address key' },
        { key: 'verdict', label: 'Verdict' },
        { key: 'party_id', label: 'Party' },
        { key: 'example_name', label: 'Example' },
      ]}
    />
  </Section>
);

const MailDropProposals: FC = () => (
  <Section
    title="Possible mail drops"
    note="Addresses shared by many unrelated surnames: mailbox stores, offices, apartment buildings without unit numbers. Record one with pnpm parties mail-drop so it stops joining names."
  >
    <Table<Record<string, unknown>>
      query={`SELECT * FROM party_mail_drop_proposals ORDER BY surnames DESC LIMIT 50`}
      columns={[
        { key: 'address_key', label: 'Address key' },
        { key: 'surnames', label: 'Surnames', numeric: true },
        { key: 'mentions', label: 'Mentions', numeric: true },
        { key: 'example_names', label: 'Example names' },
        {
          key: 'command',
          label: 'Command',
          render: (r) => (
            <Command text={`pnpm parties mail-drop ${shell(String(r.address_key))} --by YOU --note ''`} />
          ),
        },
      ]}
    />
  </Section>
);

const DecisionLog: FC = () => (
  <Section title="Decision log" note="Decisions in force, by who made them and their verdict.">
    <Table<Record<string, unknown>>
      query={`
        SELECT decided_by, verdict, address_key = '' AS any_address, count(*) AS decisions,
          max(decided_on) AS last_decided
        FROM party_decisions GROUP BY ALL ORDER BY decisions DESC`}
      columns={[
        { key: 'decided_by', label: 'By' },
        { key: 'verdict', label: 'Verdict' },
        { key: 'any_address', label: 'Any address' },
        { key: 'decisions', label: 'Decisions', numeric: true },
        {
          key: 'last_decided',
          label: 'Last',
          render: (r) => (r.last_decided ? isoDate(Number(r.last_decided)) : ''),
        },
      ]}
    />
  </Section>
);

const PartyLookup: FC<{
  partyId: string | null;
  setPartyId: (id: string | null) => void;
}> = ({ partyId, setPartyId }) => {
  const [search, setSearch] = useState('');
  const term = search.trim();
  return (
    <Section title="Look up" note="Search mentions by name or address, or open a party by id.">
      <div className="flex gap-2">
        <input
          className="bg-background w-96 rounded-md border px-2 py-1"
          placeholder="Name, address, or P000123"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && /^P\d{6}$/.test(term)) setPartyId(term);
          }}
        />
        {partyId && (
          <button className="text-muted-foreground hover:text-foreground" onClick={() => setPartyId(null)}>
            close {partyId}
          </button>
        )}
      </div>
      {term.length >= 3 && !/^P\d{6}$/.test(term) && (
        <Table<Record<string, unknown>>
          query={`
            SELECT source, role, name, address, name_key, address_key, status, party_id, str_active
            FROM party_mentions_resolved
            WHERE name ILIKE ${lit(`%${term}%`)} OR address ILIKE ${lit(`%${term}%`)}
            ORDER BY str_active DESC, name LIMIT 100`}
          columns={[
            { key: 'source', label: 'Source' },
            { key: 'role', label: 'Role' },
            { key: 'name', label: 'Name' },
            { key: 'address', label: 'Address' },
            { key: 'str_active', label: 'STR' },
            { key: 'status', label: 'Status' },
            {
              key: 'party_id',
              label: 'Party',
              render: (r) => <PartyLink id={r.party_id} setPartyId={setPartyId} />,
            },
          ]}
        />
      )}
      {partyId && <PartyDetail partyId={partyId} setPartyId={setPartyId} />}
    </Section>
  );
};

const PartyDetail: FC<{
  partyId: string;
  setPartyId: (id: string) => void;
}> = ({ partyId, setPartyId }) => (
  <div className="flex flex-col gap-3 rounded-md border p-3">
    <Table<Record<string, unknown>>
      query={`SELECT * EXCLUDE (note, example_names, roles) FROM parties WHERE party_id = ${lit(partyId)}`}
      columns={[
        { key: 'party_id', label: 'Party' },
        {
          key: 'group_id',
          label: 'Group',
          render: (r) => <PartyLink id={r.group_id} setPartyId={setPartyId} />,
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
      empty={`${partyId} is not in parties.csv.`}
    />
    <Table<Record<string, unknown>>
      query={`
        SELECT party_id, relation, other_party_id, decided_by, note FROM party_relations
        WHERE party_id = ${lit(partyId)} OR other_party_id = ${lit(partyId)}`}
      columns={[
        {
          key: 'party_id',
          label: 'Party',
          render: (r) => <PartyLink id={r.party_id} setPartyId={setPartyId} />,
        },
        { key: 'relation', label: 'Relation' },
        {
          key: 'other_party_id',
          label: 'Of',
          render: (r) => <PartyLink id={r.other_party_id} setPartyId={setPartyId} />,
        },
        { key: 'decided_by', label: 'By' },
        { key: 'note', label: 'Note' },
      ]}
      empty="No relations."
    />
    <Table<Record<string, unknown>>
      query={`
        SELECT source, role, record_key, name, address, community_council, str_active, linked_by
        FROM party_mentions_resolved WHERE party_id = ${lit(partyId)}
        ORDER BY str_active DESC, role, name LIMIT 500`}
      columns={[
        { key: 'source', label: 'Source' },
        { key: 'role', label: 'Role' },
        { key: 'record_key', label: 'Record' },
        { key: 'name', label: 'Name' },
        { key: 'address', label: 'Address' },
        { key: 'community_council', label: 'Council' },
        { key: 'str_active', label: 'STR' },
        { key: 'linked_by', label: 'Linked by' },
      ]}
      empty="No mentions."
    />
  </div>
);
