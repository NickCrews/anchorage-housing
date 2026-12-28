import { Link } from '@tanstack/react-router';
import { useContext, useMemo, type FC } from 'react';

import { Estimated } from '../estimates/Estimated';
import { int } from '../format';
import { EARNINGS_REPORT_PAGE, OWNERS_REPORT_PAGE } from '../reports/paths';
import * as explain from './explain';
import { ALL, type Data, type Dwelling, type Group, groupFor, HOUSEHOLDS, HOUSEHOLDS_URL, isDocumented, sum } from './figures';
import { Big, Count, dwellingList, Groups, GroupsReport, type GroupsSearch, type How, Name, personList, pick, Row, Rows, Section, Share, share, SmallGroups, WHOLE } from './GroupsReport';
import { InfoDialog } from '../components/InfoDialog';
import { type Chapter, chapters, meaningOf, type Question } from './questions';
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

/** One question, with a row for each answer. */
const QuestionBlock: FC<{ question: Question; grain: explain.Grain; muni: Group }> = ({ question, grain, muni }) => {
  const groups = useContext(Groups);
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
              The shares of earnings under each bar count only the dwellings in the group, over the finished months on record. <Estimated>Earnings are estimates</Estimated>.
            </p>
          )}
        </InfoDialog>
      </div>
      <Rows name={question.title} whole={WHOLE[grain]}>
        {answers.map((answer) => (
          <Row
            key={answer.key}
            name={<Name word={answer.label} says={meaningOf(answer)} />}
            cell={(g, i) => {
              const all = sorted.get(g)!;
              const theirs = all.filter((s) => s.key === answer.key);
              const ids = theirs.map((s) => s.id);
              return (
                <Share
                  column={i}
                  unit={grain}
                  n={ids.length}
                  of={all.length}
                  says={{ text: explain.answer(g, grain, ids.length, all.length, answer.says), example: answer.example }}
                  list={grain === 'dwelling' ? { of: 'dwelling', ids } : personList(ids)}
                  note={question.weighed && theirs.length > 0 && weight(grain, [...new Set(theirs.flatMap((s) => s.here))], [...new Set(all.flatMap((s) => s.here))])}
                />
              );
            }}
          />
        ))}
      </Rows>
    </section>
  );
};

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
        This report describes who owns the <DwellingTip /> listed on Airbnb in the Municipality of Anchorage, and the <OperatorTip word="operators" /> who run them. It covers every active listing except hotels and similar lodgings, and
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
      Ana owns one dwelling in Girdwood and two in Spenard, so she counts as one owner under Girdwood, one under Spenard, and one under the whole Muni. For that reason, adding up the columns would count some people more than once.
    </Example>
    <p>
      Someone who both owns and runs dwellings is still counted once. The exception is an operator who is really an owner, but whose name on Airbnb we could not match, since we would count that person twice.
    </p>
    <p>
      <b className="font-semibold">Unknown owners.</b> Some dwellings can't be matched to a property record, often because the license behind their registration names no parcel. We include them in the number of dwellings, but leave them out of every
      share that depends on knowing the owner.
    </p>
    <p>
      To give a sense of scale, we compare the people who live in the Muni, not counting companies, with its{' '}
      <a className="underline" href={HOUSEHOLDS_URL} target="_blank" rel="noreferrer">
        {int(HOUSEHOLDS)} households
      </a>
      . The number of people is probably higher than shown, because we don't know where many operators live.
    </p>
  </>
);

const Figures: FC<{ data: Data; how: How }> = ({ data, how }) => {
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
            <Big column={i} unit="person" n={g.people.length} says={explain.peopleCount(g, inMuni(g), perHouseholds(inMuni(g)))} list={personList(g.people)}>
              {int(inMuni(g))} people live in the Muni, {perHouseholds(inMuni(g))}
            </Big>
          )}
        />
      </Rows>
      <SmallGroups />

      {chapters(how, { companies: billed, of: companies.length }).map((chapter) => (
        <ChapterSection key={chapter.id} chapter={chapter} muni={muni} />
      ))}
    </>
  );
};

/** So many people, as a share of the Muni's households. */
const perHouseholds = (n: number) => (n ? `about 1 for every ${int(Number((HOUSEHOLDS / n).toPrecision(2)))} households` : 'none');
