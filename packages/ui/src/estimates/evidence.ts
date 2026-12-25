/**
 * What the scripts in `packages/booking-model/backtest` found, for the page that
 * explains the estimates. The site cannot run them: hiding runs means estimating
 * again for each test, and comparing rules means fitting them many times.
 */

/** The runs the figures below were measured on. */
export const EVIDENCE_DATES = 'September 24 to December 23, 2026';

export type ClosingKind = 'short' | 'dayBefore' | 'long' | 'longest' | 'tooLong' | 'gap' | 'cutoff';

/** Closings of each kind, and the share of them whose listing got a review on the day they ended, and on usual days near it. */
export const REVIEWED: Record<ClosingKind, { label: string; closings: number; thatDay: number; usualDay: number }> = {
  short: { label: 'Up to a week', closings: 7055, thatDay: 0.379, usualDay: 0.039 },
  dayBefore: { label: 'The same, closed the day before', closings: 2267, thatDay: 0.296, usualDay: 0.038 },
  long: { label: '8 to 14 nights', closings: 893, thatDay: 0.258, usualDay: 0.026 },
  longest: { label: '15 to 60 nights', closings: 556, thatDay: 0.191, usualDay: 0.021 },
  tooLong: { label: 'Over 60 nights', closings: 26, thatDay: 0.077, usualDay: 0.016 },
  gap: { label: 'Under the minimum stay', closings: 2413, thatDay: 0.055, usualDay: 0.025 },
  cutoff: { label: "At the host's cutoff", closings: 455, thatDay: 0.002, usualDay: 0.022 },
};

/** Reviews from the day a closing of 15 nights or more ended whose guest Airbnb labels as staying over a week, of those with a label for length. */
export const LONG_STAY_LABELS = { overAWeek: 34, labelled: 36 };

/**
 * How well each rule predicts which closings are reviewed, on listings it was not
 * fitted to: log likelihood gained over the 7-night rule, and two standard errors.
 */
export const RULES = [
  { label: 'Any 14 closed nights in a row were booked', gain: -345, error: 207 },
  { label: 'Closings of up to 7 nights were booked', gain: 0, error: 0 },
  { label: 'Closings of up to 14 nights were booked', gain: 402, error: 100 },
  { label: 'Closings of up to 60 nights were booked', gain: 544, error: 122 },
  { label: 'A chance for each kind of closing', gain: 671, error: 116, ours: true },
];

/** Error in nights booked when real days of looking are hidden, without and with the allowance for late bookings. */
export const HIDDEN_RUNS = [
  { label: 'October, looking every 4 or 5 days', without: -0.09, with: 0.01 },
  { label: 'October, 10 days without looking', without: -0.2, with: 0.04 },
  { label: 'December, looking every 4 or 5 days', without: -0.1, with: 0.01 },
  { label: 'December, 10 days without looking', without: -0.21, with: 0.06 },
];

/** How many more booked nights entire-home listings show than the dwellings they rent out. */
export const DOUBLE_COUNTED = 0.039;
