import { Link } from '@tanstack/react-router';
import { useMemo, type FC } from 'react';

import { MethodLink } from '../methods/MethodLink';
import { OWNERS_REPORT_PAGE, RULES_REPORT_PAGE } from '../reports/paths';
import * as explain from './explain';
import { type Data, peopleOf, rules } from './figures';
import { counted, dwellingList, GroupsReport, type GroupsSearch, Name, Row, Rows, Share, SmallGroups, WHOLE } from './GroupsReport';
import { InfoDialog } from '../components/InfoDialog';
import { DwellingTip, Example } from './Tips';

/** How many dwellings each of some example rules would affect (`rules` in `figures.ts`). */
export const RulesPage: FC<{ search: GroupsSearch }> = ({ search }) => (
  <GroupsReport
    page={RULES_REPORT_PAGE}
    search={search}
    title="What would different rules change?"
    info={
      <InfoDialog title="How the example rules are counted">
        <RulesMade />
      </InfoDialog>
    }
    intro={
      <>
        This page takes some example rules and shows what share of the <DwellingTip /> now listed on Airbnb each one would not allow as they are rented today. The rules are examples, not proposals. The figures
        come from the same records as the report on{' '}
        <Link to={OWNERS_REPORT_PAGE} search={search} className="text-foreground underline">
          who owns short-term rentals
        </Link>
        , and we explain <MethodLink method="owners">how those records are matched</MethodLink>.
      </>
    }
  >
    {(data) => <Figures data={data} />}
  </GroupsReport>
);

const Figures: FC<{ data: Data }> = ({ data }) => {
  const all = useMemo(() => rules(data), [data]);
  return (
    <div className="mt-6 space-y-3">
      <Rows name="Dwellings and people each rule would affect" whole={WHOLE.dwelling}>
        {all.map((rule) => (
          <Row
            key={rule.name}
            name={<Name word={rule.name} says={{ text: rule.meaning, example: rule.example }} />}
            cell={(g, i) => {
              const hit = g.known.filter((d) => rule.affected.has(d.id));
              const people = peopleOf(hit).length;
              return (
                <Share
                  column={i}
                  unit="dwelling"
                  n={hit.length}
                  of={g.known.length}
                  says={explain.affected(g, rule, hit.length, people)}
                  list={dwellingList(hit)}
                  note={`${counted(people, 'person')} own or run them`}
                />
              );
            }}
          />
        ))}
      </Rows>
      <SmallGroups />
    </div>
  );
};

/** What the figures count. */
const RulesMade: FC = () => (
  <>
    <p>
      Each bar shows the share of dwellings that the rule would not allow as they are rented today. The line under it gives the number of people and companies who own or run those dwellings.
    </p>
    <p>
      We apply each rule to the whole Muni, and each column shows the part of the result that falls in its group. A person counts as affected if the rule affects <b className="font-semibold">any</b>{' '}
      <DwellingTip word="dwelling" /> they have in the group. The shares are of dwellings whose owner we know.
    </p>
    <p>
      A limit per owner or operator takes in every listed dwelling they own or run in the Muni, not only those in the group. We assume that an owner under a limit first keeps the dwelling they live at. Nothing tells us which
      others they would keep, so we choose by record number. The limit on operators works differently, because it affects every dwelling of an operator with 5 or more, not only those past the fourth.
    </p>
    <Example>
      Dee lives at her listed dwelling in Spenard and owns another in Girdwood. The rule "One listed dwelling per owner" affects the one in Girdwood, even though it is the only one she has there, so she
      counts as affected under Girdwood but not under Spenard.
    </Example>
    <p>
      To count as proof that an owner lives at a dwelling, there must be a homeowner tax exemption on the property or a voter registration there. A tax bill mailed there is not enough. In the rule against company owners, a company is
      any business named on the property record, such as an LLC. That includes the small companies that the owners and operators report counts as people, but not a person's own trust.
    </p>
    <p>
      When we don't know where an owner lives, we treat their dwellings as unaffected by the rules about where owners live, which makes those shares a little low.
    </p>
    <p>These figures describe rentals as they are now, and do not try to predict how people would respond to a rule.</p>
  </>
);
