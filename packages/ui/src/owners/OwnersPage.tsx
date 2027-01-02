import { Link } from '@tanstack/react-router';
import { useContext, useMemo, type FC } from 'react';

import { Estimated } from '../estimates/Estimated';
import { int } from '../format';
import { EARNINGS_REPORT_PAGE, OWNERS_REPORT_PAGE } from '../reports/paths';
import { SERIES_COLORS } from '../reports/colors';
import * as explain from './explain';
import { ALL, type Data, type Dwelling, type Group, groupFor, isDocumented, sum } from './figures';
import { type GroupsSearch, pick } from './DwellingGroups';
import { dwellingList, GroupBars, type GroupRow, Groups, GroupsReport, type How, isSmall, personList, recordsOf, Section, share, SmallGroups, Told, WHOLE } from './GroupsReport';
import { InfoTip } from '../components/InfoTip';
import { InfoDialog } from '../components/InfoDialog';
import { type Chapter, chapters, type Question } from './questions';
import { DwellingTip, Example, OperatorTip, PeopleTip } from './Tips';

/**
 * The report on who owns and runs short-term rentals. The first counts sit right
 * under the groups' controls, and then come three chapters, on dwellings, owners and operators (`questions.tsx`).
 */

/** The sections in order, by the short names the bar at the top gives them. */
const SECTIONS = [
  { id: 'dwellings', name: '1. Dwellings' },
  { id: 'owners', name: '2. Owners' },
  { id: 'operators', name: '3. Operators' },
];

/** Those of a group who are people, not companies, and live in the Muni. */
const inMuni = (group: Group) => {
  const local = (p: { sort: string | null; place: string }) => p.sort !== 'company' && (p.place === 'property' || p.place === 'muni');
  return new Set([...group.owners, ...group.operators].filter(local).map((p) => p.id)).size;
};

const ChapterSection: FC<{ chapter: Chapter; muni: Group }> = ({ chapter, muni }) => (
  <Section id={chapter.id} title={chapter.title}>
    {chapter.questions.map((question) => (
      <QuestionBlock key={question.id} question={question} grain={chapter.grain} muni={muni} />
    ))}
  </Section>
);

/** One question, as a chart with a row for each answer and a bar for each group. */
const QuestionBlock: FC<{ question: Question; grain: explain.Grain; muni: Group }> = ({ question, grain, muni }) => {
  const groups = useContext(Groups);
  const rows = useMemo(() => {
    const sorted = groups.map((g) => (isSmall(g) ? [] : question.sorted(g)));
    const isShown = (key: string) => key !== question.rare || question.sorted(muni).some((s) => s.key === key);
    return question.answers
      .filter((a) => isShown(a.key))
      .map(({ key, label, says, meaning, example }): GroupRow => ({
        key,
        name: label,
        help: meaning,
        example,
        mark: (g, i) => {
          const all = sorted[i]!;
          const theirs = all.filter((s) => s.key === key);
          const ids = theirs.map((s) => s.id);
          const weighs = question.weighed && theirs.length > 0 ? weight(grain, dwellingsOf(theirs), dwellingsOf(all)) : '';
          const text = explain.answer(g, grain, ids.length, all.length, says);
          return {
            value: all.length ? ids.length / all.length : 0,
            text: share(ids.length, all.length),
            note: [int(ids.length), weighs].filter(Boolean).join(', '),
            tip: weighs ? `${text.slice(0, -1)}, ${weighs}.` : text,
            records: recordsOf(grain === 'dwelling' ? { of: 'dwelling', ids } : personList(ids), g.label, text),
          };
        },
      }));
  }, [groups, question, grain, muni]);
  return (
    <section id={question.id} className="space-y-2 pt-6">
      <div className="flex items-center gap-1">
        <h3 className="text-xl font-semibold tracking-tight">{question.title}</h3>
        <InfoDialog title={question.title}>
          {question.info}
          {question.weighed && (
            <p>
              The shares of earnings beside the bars count only the dwellings in the group, over the finished months on record. <Estimated>Earnings are estimates</Estimated>.
            </p>
          )}
        </InfoDialog>
      </div>
      <GroupBars whole={WHOLE[grain]} rows={rows} />
    </section>
  );
};

const dwellingsOf = (sorted: { here: Dwelling[] }[]) => [...new Set(sorted.flatMap((s) => s.here))];

/** What part of some dwellings, and of what they earn, others are. */
const weight = (grain: explain.Grain, some: Dwelling[], all: Dwelling[]) =>
  `with ${grain === 'dwelling' ? '' : `${share(some.length, all.length)} of dwellings and `}${share(sum(some, (d) => d.revenue), sum(all, (d) => d.revenue))} of earnings`;

export const OwnersPage: FC<{ search: GroupsSearch }> = ({ search }) => (
  <GroupsReport
    page={OWNERS_REPORT_PAGE}
    search={search}
    sections={SECTIONS}
    title="Who owns short-term rentals?"
    info={
      <InfoDialog title="What the counts include">
        <Counted />
      </InfoDialog>
    }
    intro={(how) => (
      <>
        This report describes who owns the <DwellingTip /> listed on Airbnb in the Municipality of Anchorage, and the <OperatorTip word="operators" /> who run them. It covers every active listing of a dwelling or a room in one, which leaves out hotels, inns, RVs and tents, and
        you can compare neighborhoods or kinds of dwellings side by side. The {how('methodology')} explains how we match owners and operators and work out where they live.
        What the dwellings earn is in{' '}
        <Link to={EARNINGS_REPORT_PAGE} className="text-foreground underline">
          How much do short-term rentals earn?
        </Link>
      </>
    )}
  >
    {(data, how) => <Figures data={data} how={how} />}
  </GroupsReport>
);

/** Who and what a group counts. */
const Counted: FC = () => (
  <>
    <p>
      <b className="font-semibold">Dwellings.</b> A group holds every listed <DwellingTip word="dwelling" /> of its kind in its area. A dwelling counts as listed if any part of it is on Airbnb, even a single room.
    </p>
    <p>
      <b className="font-semibold">Owners and operators.</b> A person or company belongs to a group if they own or run <b className="font-semibold">any</b> dwelling in it, even if they live somewhere else or have other
      dwellings outside it. Each one is counted once per group, however many dwellings they have there.
    </p>
    <Example>
      Ana owns one dwelling in Girdwood and two in Spenard, so she counts as one owner under Girdwood, one under Spenard, and one under the whole Muni. For that reason, adding up the groups would count some people more than once.
    </Example>
    <p>
      Someone who both owns and runs dwellings is still counted once. The exception is an operator who is really an owner, but whose name on Airbnb we could not match, since we would count that person twice.
    </p>
    <p>
      <b className="font-semibold">Unknown owners.</b> Some dwellings can't be matched to a parcel record, often because the license behind their registration names no parcel. We include them in the number of dwellings, but leave them out of every
      share that depends on knowing the owner.
    </p>
    <p>
      The number who live in the Muni leaves out companies. It is probably higher than shown, because we don't know where many operators live.
    </p>
  </>
);

/** What each group holds, a line for each. */
const Totals: FC = () => {
  const groups = useContext(Groups).map((group, i) => ({ group, color: SERIES_COLORS[i] })).filter(({ group }) => !isSmall(group));
  if (groups.length === 0) return null;
  const head = 'text-muted-foreground px-1.5 pb-2 text-left align-bottom text-xs font-medium sm:px-3';
  const cell = 'px-1.5 py-2 align-top sm:px-3';
  return (
    <table className="mt-8 w-full text-sm">
      <thead>
        <tr className="border-b">
          <th scope="col" className={`${head} pl-0 sm:pl-0`}>Group</th>
          <th scope="col" className={head}><DwellingTip word="Dwellings" /> rented short-term</th>
          <th scope="col" className={head}><InfoTip label="Listings on Airbnb" word="Listings" text={`${explain.LISTINGS.text} ${explain.LISTINGS.example}`} /></th>
          <th scope="col" className={head}><PeopleTip word="People" /> and companies who own or run them</th>
        </tr>
      </thead>
      <tbody>
        {groups.map(({ group: g, color }, i) => {
          const listings = [...new Set(g.dwellings.flatMap((d) => d.listings))];
          return (
            <tr key={i} className="border-b">
              <th scope="row" className={`${cell} pl-0 text-left font-medium sm:pl-0`}>
                <span className="mr-1.5 inline-block size-2.5 rounded-sm" style={{ background: color }} aria-hidden />
                {g.label}
              </th>
              <td className={cell}>
                <Told group={g} says={explain.dwellingCount(g)} list={dwellingList(g.dwellings)}>
                  <b className="text-base font-semibold tabular-nums sm:text-xl">{int(g.dwellings.length)}</b>
                  <span className="text-muted-foreground block text-xs">{g.stock ? `${((100 * g.dwellings.length) / g.stock).toFixed(1)}%` : '—'} of all dwellings {g.pick.area === ALL ? 'in the Muni' : 'there'}</span>
                </Told>
              </td>
              <td className={cell}>
                <Told group={g} says={explain.listingCount(g, listings.length)} list={{ of: 'listing', ids: listings }}>
                  <b className="text-base font-semibold tabular-nums sm:text-xl">{int(listings.length)}</b>
                </Told>
              </td>
              <td className={cell}>
                <Told group={g} says={explain.peopleCount(g, inMuni(g))} list={personList(g.people)}>
                  <b className="text-base font-semibold tabular-nums sm:text-xl">{int(g.people.length)}</b>
                  <span className="text-muted-foreground block text-xs">{int(inMuni(g))} people live in the Muni</span>
                </Told>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};

const Figures: FC<{ data: Data; how: How }> = ({ data, how }) => {
  const muni = useMemo(() => groupFor(data, pick(ALL)), [data]);
  const companies = muni.owners.filter((o) => o.sort === 'company');
  /** Those that no exemption or voter record places. */
  const billed = companies.filter((o) => o.place !== 'unknown' && !o.here.some((d) => isDocumented(d.basis))).length;
  return (
    <>
      <Totals />
      <SmallGroups />

      {chapters(how, { companies: billed, of: companies.length }).map((chapter) => (
        <ChapterSection key={chapter.id} chapter={chapter} muni={muni} />
      ))}
    </>
  );
};
