/** The reports' pages. */

export const STR_REPORT_PAGE = '/reports/short-term-rentals';

export const PRICES_REPORT_PAGE = '/reports/prices';

export const OWNERS_REPORT_PAGE = '/reports/owners-and-operators';

export const RULES_REPORT_PAGE = '/reports/example-rules';

export const INCENTIVE_REPORT_PAGE = '/reports/tax-incentive';

/** How bookings and earnings are estimated. */
export const ESTIMATES_PAGE = '/how-we-estimate';

export type ReportPage = typeof STR_REPORT_PAGE | typeof OWNERS_REPORT_PAGE | typeof RULES_REPORT_PAGE | typeof INCENTIVE_REPORT_PAGE | typeof PRICES_REPORT_PAGE;
