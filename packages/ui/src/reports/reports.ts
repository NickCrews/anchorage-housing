import { INCENTIVE_REPORT_PAGE, OWNERS_REPORT_PAGE, PRICES_REPORT_PAGE, RULES_REPORT_PAGE, STR_REPORT_PAGE, type ReportPage } from './paths';

export interface Report {
  /** The report's page. A hash after it names a section. */
  page: ReportPage;
  topic: string;
  /** The question the report answers. */
  title: string;
  summary: string;
  /** Its picture on the homepage, under `public/previews/`. */
  preview: string;
}

/** Every report, in the order the homepage and the header's Reports menu list them. */
export const REPORTS: Report[] = [
  {
    page: STR_REPORT_PAGE,
    topic: 'Short-term rentals',
    title: 'How do short-term rentals work in Anchorage?',
    summary:
      'Every Airbnb listing in the Municipality of Anchorage, recorded daily: how many there are and where, what they charge and earn, how often they are booked, and who runs and owns them.',
    preview: 'report-short-term-rentals.jpg',
  },
  {
    page: OWNERS_REPORT_PAGE,
    topic: 'Short-term rental owners and operators',
    title: 'Who owns and runs short-term rentals?',
    summary:
      'This report looks at who owns and operates the dwellings listed on Airbnb, where they live, and how many dwellings each one has. You can compare neighborhoods side by side, or dwellings that are booked often with those booked occasionally.',
    preview: 'report-owners-and-operators.jpg',
  },
  {
    page: RULES_REPORT_PAGE,
    topic: 'Example short-term rental rules',
    title: 'How many short-term rentals would example rules affect?',
    summary:
      'This page shows what share of the dwellings now listed on Airbnb would not be allowed under each of several example rules, and lets you compare neighborhoods. The rules are examples, not proposals.',
    preview: 'report-example-rules.jpg',
  },
  {
    page: INCENTIVE_REPORT_PAGE,
    topic: 'Tax incentive for long-term rentals',
    title: 'Would a tax break turn short-term rentals into long-term homes?',
    summary:
      'State law lets the Muni exempt a building from property tax when a short-term rental in it becomes a long-term one. This report estimates who would take the offer, how many homes it would add, and who would pay, in Girdwood and across the Muni. You can change the policy and see what follows.',
    preview: 'report-tax-incentive.jpg',
  },
  {
    page: PRICES_REPORT_PAGE,
    topic: 'Rents and sale prices',
    title: 'How do we estimate what a place rents or sells for?',
    summary:
      "No one publishes what homes in Anchorage rent or sell for. How we estimate it from Facebook posts and the Muni's records, how far off we are, and an estimate for any address.",
    preview: 'report-prices.jpg',
  },
];
