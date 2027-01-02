import {
  EARNINGS_REPORT_PAGE,
  ECONOMY_REPORT_PAGE,
  HOUSING_REPORT_PAGE,
  INCENTIVE_REPORT_PAGE,
  OWNERS_REPORT_PAGE,
  OWNERSHIP_REPORT_PAGE,
  REGISTRATIONS_REPORT_PAGE,
  RENT_REPORT_PAGE,
  RULES_REPORT_PAGE,
  TAX_REPORT_PAGE,
  WHERE_REPORT_PAGE,
  type ReportPage,
} from './paths';

export interface Report {
  page: ReportPage;
  /** The question the report answers. */
  title: string;
  summary: string;
  /** Its picture on the homepage, under `public/previews/`. */
  preview: string;
}

/** Every report, in the order the homepage and the header's Reports menu list them. */
export const REPORTS: Report[] = [
  {
    page: HOUSING_REPORT_PAGE,
    title: 'What housing is there?',
    summary: 'The kinds of dwellings in the Muni or in one neighborhood, how old they are, what they are worth and rent for, and how much land is left to build on.',
    preview: 'report-housing.jpg',
  },
  {
    page: OWNERSHIP_REPORT_PAGE,
    title: 'Who owns the housing?',
    summary: 'How many dwellings have their owner living in them, how many are rented or may be second homes, where owners live, and how much belongs to a few. For the Muni or one neighborhood.',
    preview: 'report-housing-owners.jpg',
  },
  {
    page: TAX_REPORT_PAGE,
    title: 'What is property worth, and who pays the taxes?',
    summary: 'What the tax base is made of, how values have changed, why some neighborhoods are worth more, and what it means for a budget or your own tax bill.',
    preview: 'report-tax-base.jpg',
  },
  {
    page: WHERE_REPORT_PAGE,
    title: 'Where are short-term rentals?',
    summary: 'Which neighborhoods and kinds of buildings short-term rentals are in, how much of the year they are rented, and when they started.',
    preview: 'report-where.jpg',
  },
  {
    page: OWNERS_REPORT_PAGE,
    title: 'Who owns short-term rentals?',
    summary: 'Who owns and operates the dwellings listed on Airbnb, where they live, and how many dwellings each one has. Compare neighborhoods or kinds of dwellings side by side.',
    preview: 'report-owners-and-operators.jpg',
  },
  {
    page: EARNINGS_REPORT_PAGE,
    title: 'How much do short-term rentals earn?',
    summary: 'What a night costs, how many nights are booked, what that adds up to, how it compares with a long-term rent, and how earnings vary between dwellings.',
    preview: 'report-earnings.jpg',
  },
  {
    page: ECONOMY_REPORT_PAGE,
    title: 'How do short-term rentals affect the economy?',
    summary: 'How many guests they have room for, what guests pay, who that money goes to, and the room tax it brings in. For the Muni or any neighborhoods side by side.',
    preview: 'report-economy.jpg',
  },
  {
    page: RULES_REPORT_PAGE,
    title: 'What would different rules change?',
    summary: 'What share of the dwellings now listed on Airbnb would not be allowed under each of several example rules. The rules are examples, not proposals.',
    preview: 'report-policy.jpg',
  },
  {
    page: INCENTIVE_REPORT_PAGE,
    title: 'Would a tax break turn short-term rentals into long-term homes?',
    summary: 'Which owners might switch to long-term renting for a property tax break or a payment, how many long-term rentals it would add, and who would pay, in Girdwood or across the Muni. You can change the policy.',
    preview: 'report-tax-incentive.jpg',
  },
  {
    page: RENT_REPORT_PAGE,
    title: 'How much is rent?',
    summary: "What landlords ask for dwellings and rooms rented long-term, by size, neighborhood and kind of building, next to HUD's Fair Market Rents and how those have changed.",
    preview: 'report-rent.jpg',
  },
  {
    page: REGISTRATIONS_REPORT_PAGE,
    title: 'Which STR registrations need checking?',
    summary: "Airbnb listings that don't match the Muni's short-term rental records, and what probably happened.",
    preview: 'report-registrations.jpg',
  },
];
