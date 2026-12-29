import {
  EARNINGS_REPORT_PAGE,
  ECONOMY_REPORT_PAGE,
  INCENTIVE_REPORT_PAGE,
  OWNERS_REPORT_PAGE,
  OWNERSHIP_REPORT_PAGE,
  REGISTRATIONS_REPORT_PAGE,
  RENT_REPORT_PAGE,
  RULES_REPORT_PAGE,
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
    summary: 'How many guests they have room for, what guests spend on them, who that money goes to, the room tax it brings in, and how many dwellings are used.',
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
    summary: 'Which owners might switch to long-term renting for a property tax break or a payment, how many homes it would add, and who would pay, in Girdwood or across the Municipality. You can change the policy.',
    preview: 'report-tax-incentive.jpg',
  },
  {
    page: OWNERSHIP_REPORT_PAGE,
    title: "Who owns Anchorage's homes?",
    summary: 'How many of all homes are lived in by their owner, how many homes each owner has, what kind of owner has them, where owners get their mail, and who the largest owners are.',
    preview: 'report-ownership.jpg',
  },
  {
    page: RENT_REPORT_PAGE,
    title: 'How much is rent?',
    summary: "What landlords ask for homes and rooms rented long-term, by size, neighborhood and kind of building, next to HUD's Fair Market Rents and how those have changed.",
    preview: 'report-rent.jpg',
  },
  {
    page: REGISTRATIONS_REPORT_PAGE,
    title: 'Which STR registrations need checking?',
    summary: "Airbnb listings that don't match the Municipality's short-term rental records, and what probably happened.",
    preview: 'report-registrations.jpg',
  },
];
