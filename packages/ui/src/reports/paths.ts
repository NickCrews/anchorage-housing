/** The reports' pages, and the pages that explain their methods. */

export const WHERE_REPORT_PAGE = '/reports/where';

export const OWNERS_REPORT_PAGE = '/reports/owners-and-operators';

export const EARNINGS_REPORT_PAGE = '/reports/earnings';

export const ECONOMY_REPORT_PAGE = '/reports/economy';

export const RULES_REPORT_PAGE = '/reports/policy';

export const INCENTIVE_REPORT_PAGE = '/reports/tax-incentive';

export const OWNERSHIP_REPORT_PAGE = '/reports/ownership';

export const RENT_REPORT_PAGE = '/reports/rent';

export const REGISTRATIONS_REPORT_PAGE = '/reports/registrations';

export type ReportPage =
  | typeof WHERE_REPORT_PAGE
  | typeof OWNERS_REPORT_PAGE
  | typeof EARNINGS_REPORT_PAGE
  | typeof ECONOMY_REPORT_PAGE
  | typeof RULES_REPORT_PAGE
  | typeof INCENTIVE_REPORT_PAGE
  | typeof OWNERSHIP_REPORT_PAGE
  | typeof RENT_REPORT_PAGE
  | typeof REGISTRATIONS_REPORT_PAGE;
