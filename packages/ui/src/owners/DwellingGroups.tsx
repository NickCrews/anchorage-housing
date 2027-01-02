import { useNavigate } from '@tanstack/react-router';
import { useMemo, type FC, type ReactNode } from 'react';

import { InfoDialog } from '../components/InfoDialog';
import { Estimated } from '../estimates/Estimated';
import { SERIES_COLORS } from '../reports/colors';
import { GroupPicker } from '../reports/GroupPicker';
import type { EARNINGS_REPORT_PAGE, OWNERS_REPORT_PAGE, RULES_REPORT_PAGE } from '../reports/paths';
import { ALL, type Data, FEWEST, formatPick, type Group, groupFor, KINDS, LARGE_AREAS, neighborhoods, parsePick, type Pick } from './figures';
import { DwellingTip, PeopleTip } from './Tips';

/** The reports that compare groups of listed dwellings. */
export type GroupsPage = typeof OWNERS_REPORT_PAGE | typeof RULES_REPORT_PAGE | typeof EARNINGS_REPORT_PAGE;

/** The groups in the URL, as `area` or `area~kind`, with commas between. */
export interface GroupsSearch {
  groups?: string;
}
export const validateGroupsSearch = (search: Record<string, unknown>): GroupsSearch => (typeof search.groups === 'string' ? { groups: search.groups } : {});
const toSearch = (picks: Pick[]): GroupsSearch => ({ groups: picks.map(formatPick).join(',') });

export const pick = (area: string, kind = ALL): Pick => ({ area, kind });
const NEIGHBORHOODS = [pick(ALL), pick('Downtown'), pick('Girdwood')];
/** What a new group shows: the first of these not there yet. */
const NEXT = [...NEIGHBORHOODS, pick('Spenard'), pick('South Addition')];

/** Groups to pick in one step, in place of the ones there are. */
const PRESETS: { name: string; picks: Pick[] }[] = [
  { name: 'Whole Muni', picks: [pick(ALL)] },
  { name: 'Neighborhoods', picks: NEIGHBORHOODS },
  { name: 'Booked often or occasionally', picks: [pick(ALL, 'often'), pick(ALL, 'occasional')] },
  { name: 'Top and bottom half of earners', picks: [pick(ALL, 'top-half'), pick(ALL, 'bottom-half')] },
  { name: 'Listed whole or by the room', picks: [pick(ALL, 'whole'), pick(ALL, 'rooms')] },
];

/** The groups a link asks for, or `start`. */
export function useGroups(search: GroupsSearch, data: Data | null, start = NEIGHBORHOODS): Group[] {
  const picks = (search.groups ?? '').split(',').flatMap((text) => parsePick(text) ?? []).slice(0, SERIES_COLORS.length);
  const key = (picks.length ? picks : start).map(formatPick).join(',');
  return useMemo(() => (data ? key.split(',').map((text) => groupFor(data, parsePick(text)!)) : []), [data, key]);
}

/** Picks the groups of listed dwellings a report compares: where, and which dwellings there. */
export const DwellingGroupPicker: FC<{ page: GroupsPage; data: Data; groups: Group[]; children?: ReactNode }> = ({ page, data, groups, children }) => {
  const navigate = useNavigate();
  const places = useMemo(() => neighborhoods(data), [data]);
  const picks = groups.map((g) => g.pick);
  const go = (next: Pick[]) => void navigate({ to: page, search: toSearch(next), replace: true, resetScroll: false });
  const change = (i: number, part: Partial<Pick>) => go(picks.with(i, { ...picks[i]!, ...part }));
  const areasFor = ({ area }: Pick) => [
    { heading: '', options: LARGE_AREAS.map((a) => ({ value: a.id, label: a.label })) },
    {
      heading: 'Neighborhoods (community councils)',
      // One from the URL may have too few dwellings to be offered.
      options: [...(places.includes(area) || LARGE_AREAS.some((a) => a.id === area) ? [] : [area]), ...places].map((p) => ({ value: p, label: p })),
    },
  ];
  const kinds = KINDS.map(({ group, kinds }) => ({ heading: group, options: kinds.map((k) => ({ value: k.id, label: k.label })) }));
  return (
    <GroupPicker
      groups={groups.map(({ label, pick: value }, i) => ({
        label,
        choices: [
          { name: 'Where', value: value.area, options: areasFor(value), onChange: (area) => change(i, { area }) },
          { name: 'Which dwellings', value: value.kind, options: kinds, onChange: (kind) => change(i, { kind }) },
        ],
        onRemove: picks.length > 1 ? () => go(picks.toSpliced(i, 1)) : undefined,
      }))}
      onAdd={() => go([...picks, NEXT.find((n) => !picks.some((p) => formatPick(p) === formatPick(n))) ?? NEXT[0]!])}
      presets={PRESETS.map((preset) => ({ name: preset.name, onPick: () => go(preset.picks) }))}
    >
      <InfoDialog title="How the groups are made">
        <GroupsMade />
      </InfoDialog>
      {children}
    </GroupPicker>
  );
};

/** How a group's dwellings are chosen, and the people who come with them. */
const GroupsMade: FC = () => (
  <ul className="list-disc space-y-1.5 pl-5">
    <li>
      A group is a set of dwellings, together with the <PeopleTip word="people" /> who own or run them. Anyone who owns or runs at least one dwelling in the group is counted in it.
    </li>
    <li>The neighborhoods are the Muni's community councils. A council with fewer than {FEWEST} listed dwellings with a known owner can't be chosen by itself, but its dwellings still count in the larger areas.</li>
    <li>
      <Estimated>Nights booked and earnings are estimates</Estimated> for the finished months since we started collecting data in September 2026. They don't yet cover a summer, when a dwelling may be booked and earn very
      differently.
    </li>
    <li>The top and bottom halves rank <DwellingTip />, not people, across the whole Muni, so in one neighborhood the two halves can differ in size. Someone with a dwelling in each half is in both groups.</li>
    <li>When a group is chosen by how many dwellings an owner has, we count all of their listed dwellings in the Muni, wherever they are.</li>
    <li>Dwellings with fewer than 30 nights on record are left out of the groups based on bookings or earnings, because that is too little to judge by.</li>
  </ul>
);
