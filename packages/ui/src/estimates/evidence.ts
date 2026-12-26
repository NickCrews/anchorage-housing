/**
 * What the scripts in `packages/booking-model/backtest` found, for the page that
 * explains the estimates. The site cannot run them: hiding runs means estimating
 * again for each test, and comparing rules means fitting them many times.
 */

/** The runs the figures below were measured on. */
export const EVIDENCE_DATES = 'September 24 to December 23, 2026';

export type ClosingKind = 'short' | 'dayBefore' | 'long' | 'longest' | 'tooLong' | 'gap' | 'cutoff' | 'open';

/** Closings of each kind, and the share that ended with a review from a guest who left that day. `open` is nights nobody had booked by the day before. */
export const REVIEWED: Record<ClosingKind, { label: string; count: number; reviewed: number }> = {
  short: { label: 'Up to a week', count: 7045, reviewed: 0.378 },
  dayBefore: { label: 'The same, closed the day before', count: 2260, reviewed: 0.293 },
  long: { label: '8 to 14 nights', count: 888, reviewed: 0.253 },
  longest: { label: '15 to 60 nights', count: 554, reviewed: 0.188 },
  tooLong: { label: 'Over 60 nights', count: 26, reviewed: 0.077 },
  gap: { label: 'Under the minimum stay', count: 2413, reviewed: 0.055 },
  cutoff: { label: "At the host's cutoff", count: 455, reviewed: 0.002 },
  open: { label: 'Still open the day before', count: 38882, reviewed: 0.016 },
};

/** The chance the reviews gave each kind of closing, with its 95% range. Those of up to a week are taken to be 1. */
export const STAY_CHANCES = {
  long: { chance: 0.68, from: 0.58, to: 0.75 },
  longest: { chance: 0.5, from: 0.4, to: 0.6 },
  tooLong: { chance: 0.21, from: 0, to: 0.55 },
};

/** The share of a typical listing's stays that end with a review. */
export const REVIEW_SHARE = 0.36;

/** Reviews from the day a closing of 15 nights or more ended whose guest Airbnb labels as staying over a week, of those with a label for length. */
export const LONG_STAY_LABELS = { overAWeek: 34, labelled: 36 };

/**
 * How well each way to estimate predicts reviews that were hidden from it: log
 * likelihood gained over the 7-night rule, and two standard errors.
 */
export const RULES = [
  { label: 'Any 14 closed nights in a row were booked', gain: -419, error: 141 },
  { label: 'Closings of up to 7 nights were booked', gain: 0, error: 0 },
  { label: 'A chance for each kind of closing', gain: 199, error: 127 },
  { label: 'And last-minute bookings', gain: 780, error: 179 },
  { label: 'And when reviewed guests left', gain: 987, error: 158 },
  { label: 'And how long they stayed', gain: 1100, error: 164, ours: true },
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
