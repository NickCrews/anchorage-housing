import { PRICES_REPORT_PAGE, STR_REPORT_PAGE, type ReportPage } from './paths';

export interface Report {
  /** The report's page. A hash after it names a section. */
  page: ReportPage;
  topic: string;
  /** The question the report answers. */
  title: string;
  summary: string;
  /** Its picture on the homepage, under `public/previews/`; none when there is nothing to show yet. */
  preview?: string;
}

/** Every report, in the order the homepage and the header's Reports menu list them. */
export const REPORTS: Report[] = [
  {
    page: STR_REPORT_PAGE,
    topic: 'Short-term rentals',
    title: 'Who profits from short-term rentals, and what do they cost the rest of us?',
    summary:
      'Every Airbnb listing in the Municipality of Anchorage, recorded daily: what they earn, how often they are booked, who owns them, and what they take from neighborhoods.',
    preview: 'report-short-term-rentals.jpg',
  },
  {
    page: PRICES_REPORT_PAGE,
    topic: 'Rents and sale prices',
    title: 'How do we estimate what a place rents or sells for?',
    summary:
      "No one publishes what homes in Anchorage rent or sell for. How we estimate it from Facebook posts and the Muni's records, how far off we are, and an estimate for any address.",
  },
];
