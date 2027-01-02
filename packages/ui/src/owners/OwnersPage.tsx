import { Link } from '@tanstack/react-router';
import { useContext, useMemo, useState, type FC } from 'react';

import { Estimated } from '../estimates/Estimated';
import { Segmented } from '../components/ui';
import { int } from '../format';
import { MethodLink } from '../methods/MethodLink';
import { EARNINGS_REPORT_PAGE, OWNERS_REPORT_PAGE } from '../reports/paths';
import { share } from '../reports/cells';
import { Chart } from '../reports/Report';
import * as explain from './explain';
import { ALL, type Data, type Dwelling, type Group, groupFor, isDocumented, sum } from './figures';
import { Big, Count, counted, dwellingList, Groups, GroupsReport, type GroupsSearch, Name, personList, pick, Row, Rows, Section, Shares, SmallGroups, TipText, Whole } from './GroupsReport';
import { InfoDialog } from '../components/InfoDialog';
import { type Chapter, chapters, type Question } from './questions';
import { DwellingTip, OperatorTip, PeopleTip } from './Tips';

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
    <Whole grain={chapter.grain} />
    {chapter.questions.map((question) => (
      <QuestionBlock key={question.id} question={question} grain={chapter.grain} muni={muni} />
    ))}
  </Section>
);

/** What a chart's shares can be of: the chapter's own, or the dwellings they come with and what those earn. */
const MEASURES: Record<explain.Grain, { label: string; title: string; by: 'grain' | 'dwellings' | 'earnings' }[]> = {
  dwelling: [{ label: 'Dwellings', title: 'Share of dwellings', by: 'grain' }, { label: 'Earnings', title: 'Share of what the dwellings earn', by: 'earnings' }],
  owner: [{ label: 'Owners', title: 'Share of owners', by: 'grain' }, { label: 'Their dwellings', title: 'Share of dwellings, by their owner', by: 'dwellings' }, { label: 'Their earnings', title: 'Share of what the dwellings earn, by their owner', by: 'earnings' }],
  operator: [{ label: 'Operators', title: 'Share of operators', by: 'grain' }, { label: 'Their dwellings', title: 'Share of dwellings, by their operator', by: 'dwellings' }, { label: 'Their earnings', title: 'Share of what the dwellings earn, by their operator', by: 'earnings' }],
};

/** One question, with a row for each answer. */
const QuestionBlock: FC<{ question: Question; grain: explain.Grain; muni: Group }> = ({ question, grain, muni }) => {
  const groups = useContext(Groups);
  const measures = MEASURES[grain];
  const [picked, setPicked] = useState(measures[0]!.label);
  const { title, by } = measures.find((m) => m.label === picked)!;
  const sorted = useMemo(() => new Map(groups.map((g) => [g, question.sorted(g)])), [groups, question]);
  const answers = question.answers.filter((a) => a.key !== question.rare || question.sorted(muni).some((s) => s.key === a.key));
  return (
    <section id={question.id} className="space-y-2 pt-6">
      <div className="flex items-center gap-1">
        <h3 className="text-xl font-semibold tracking-tight">{question.title}</h3>
        <InfoDialog title={question.title}>
          {question.info}
          {question.weighed && (
            <p>
              The shares of earnings count only the dwellings in the group, over the finished months on record. <Estimated>Earnings are estimates</Estimated>.
            </p>
          )}
        </InfoDialog>
      </div>
      {question.weighed && <Segmented value={picked} options={measures.map((m) => m.label)} onChange={setPicked} />}
      <Chart title={title}>
        <Shares
          rows={answers.map((answer) => ({
            key: answer.key,
            name: answer.label,
            help: (answer.meaning || answer.example) && <TipText text={answer.meaning} example={answer.example} />,
            of: (g) => {
              const all = sorted.get(g)!;
              const some = all.filter((s) => s.key === answer.key);
              const ids = some.map((s) => s.id);
              const [theirs, every] = [dwellingsOf(some), dwellingsOf(all)];
              const shares = { grain: some.length / all.length, dwellings: theirs.length / every.length, earnings: sum(theirs, (d) => d.revenue) / sum(every, (d) => d.revenue) };
              const has = grain === 'dwelling' ? '' : ` They have ${share(shares.dwellings)} (${int(theirs.length)}) of the dwellings.`;
              const earns = Number.isNaN(shares.earnings) ? '' : ` ${grain === 'dwelling' ? 'They' : 'Those'} bring in ${share(shares.earnings)} of the earnings.`;
              return {
                value: shares[by],
                note: by === 'grain' ? counted(some.length, grain) : by === 'dwellings' ? counted(theirs.length, 'dwelling') : undefined,
                text: explain.answer(g, grain, some.length, all.length, answer.says) + (question.weighed && some.length > 0 ? has + earns : ''),
                list: grain === 'dwelling' ? { of: 'dwelling', ids } : personList(ids),
              };
            },
          }))}
        />
      </Chart>
    </section>
  );
};

/** The group's dwellings that come with some answers, each once. */
const dwellingsOf = (some: { here: Dwelling[] }[]) => [...new Set(some.flatMap((s) => s.here))];

export const OwnersPage: FC<{ search: GroupsSearch }> = ({ search }) => (
  <GroupsReport
    page={OWNERS_REPORT_PAGE}
    search={search}
    sections={SECTIONS}
    title="Who owns short-term rentals?"
    intro={
      <>
        This report describes who owns the <DwellingTip /> listed on Airbnb in the Municipality of Anchorage, and the <OperatorTip word="operators" /> who run them. It covers every active listing of a dwelling or a room in one, which leaves out hotels, inns, RVs and tents, and
        you can compare neighborhoods or kinds of dwellings side by side. See <MethodLink method="owners">how we match owners and operators, and work out where they live</MethodLink>.
        What the dwellings earn is in{' '}
        <Link to={EARNINGS_REPORT_PAGE} className="text-foreground underline">
          How much do short-term rentals earn?
        </Link>
      </>
    }
  >
    {(data) => <Figures data={data} />}
  </GroupsReport>
);

const Figures: FC<{ data: Data }> = ({ data }) => {
  const muni = useMemo(() => groupFor(data, pick(ALL)), [data]);
  const companies = muni.owners.filter((o) => o.sort === 'company');
  /** Those that no exemption or voter record places. */
  const billed = companies.filter((o) => o.place !== 'unknown' && !o.here.some((d) => isDocumented(d.basis))).length;
  return (
    <>
      <Rows name="Dwellings and people">
        <Row
          name={<b className="font-semibold"><DwellingTip word="Dwellings" /> rented short-term</b>}
          cell={(g, i) => (
            <Big column={i} unit="dwelling" n={g.dwellings.length} says={explain.dwellingCount(g)} list={dwellingList(g.dwellings)}>
              {g.stock ? `${((100 * g.dwellings.length) / g.stock).toFixed(1)}%` : '—'} of all dwellings {g.pick.area === ALL ? 'in the Muni' : 'there'}
            </Big>
          )}
        />
        <Row
          name={<span className="block sm:pl-3"><Name word="Listings on Airbnb" says={explain.LISTINGS} /></span>}
          cell={(g, i) => {
            const ids = [...new Set(g.dwellings.flatMap((d) => d.listings))];
            return <Count column={i} unit="listing" says={explain.listingCount(g, ids.length)} list={{ of: 'listing', ids }} />;
          }}
        />
        <Row
          name={<b className="font-semibold"><PeopleTip word="People" /> and companies who own or run them</b>}
          cell={(g, i) => (
            <Big column={i} unit="person" n={g.people.length} says={explain.peopleCount(g, inMuni(g))} list={personList(g.people)}>
              {int(inMuni(g))} people live in the Muni
            </Big>
          )}
        />
      </Rows>
      <SmallGroups />

      {chapters({ companies: billed, of: companies.length }).map((chapter) => (
        <ChapterSection key={chapter.id} chapter={chapter} muni={muni} />
      ))}
    </>
  );
};
