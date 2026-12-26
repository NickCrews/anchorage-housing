/**
 * What the scripts in `packages/booking-model/backtest` found, for the page that
 * explains the estimates. The site cannot run them: hiding runs means estimating
 * again for each test, and comparing rules means fitting them many times.
 */

/** The runs the figures below were measured on. */
export const EVIDENCE_DATES = 'September 24 to December 25, 2026';

export type ClosingKind = 'short' | 'dayBefore' | 'shared' | 'long' | 'longest' | 'tooLong' | 'gap' | 'cutoff' | 'open';

/** Closings of each kind, and the share that ended with a review from a guest who left that day. `open` is nights nobody had booked by the day before. */
export const REVIEWED: Record<ClosingKind, { label: string; count: number; reviewed: number }> = {
  short: { label: 'Up to a week', count: 6677, reviewed: 0.388 },
  dayBefore: { label: 'The same, closed the day before', count: 1844, reviewed: 0.306 },
  shared: { label: "The same, shared with another of the host's listings", count: 784, reviewed: 0.228 },
  long: { label: '8 to 14 nights', count: 887, reviewed: 0.255 },
  longest: { label: '15 to 60 nights', count: 551, reviewed: 0.189 },
  tooLong: { label: 'Over 60 nights', count: 25, reviewed: 0.08 },
  gap: { label: 'Under the minimum stay', count: 2424, reviewed: 0.057 },
  cutoff: { label: "At the host's cutoff", count: 460, reviewed: 0.002 },
  open: { label: 'Still open the day before', count: 39084, reviewed: 0.016 },
};

/** The chance the reviews gave each kind of closing, with its 95% range. Those of up to a week are taken to be 1. */
export const STAY_CHANCES = {
  long: { chance: 0.67, from: 0.6, to: 0.73 },
  longest: { chance: 0.5, from: 0.42, to: 0.59 },
  tooLong: { chance: 0.22, from: 0, to: 0.62 },
};

/** The share of a typical listing's stays that end with a review. */
export const REVIEW_SHARE = 0.36;

/** Reviews from the day a closing of 15 nights or more ended whose guest Airbnb labels as staying over a week, of those with a label for length. */
export const LONG_STAY_LABELS = { overAWeek: 33, labelled: 35 };

/**
 * How well each way to estimate predicts reviews that were hidden from it: log
 * likelihood gained over the 7-night rule, and two standard errors.
 */
export const RULES = [
  { label: 'Any 14 closed nights in a row were booked', gain: -427, error: 141 },
  { label: 'Closings of up to 7 nights were booked', gain: 0, error: 0 },
  { label: 'A chance for each kind of closing', gain: 319, error: 77 },
  { label: "Less when the host's other listings closed too", gain: 334, error: 79 },
  { label: 'And last-minute bookings', gain: 876, error: 146 },
  { label: 'And when reviewed guests left', gain: 1077, error: 137 },
  { label: 'And how long they stayed', gain: 1175, error: 142, ours: true },
];

/** Error in nights booked when real days of looking are hidden, without and with the allowance for late bookings. */
export const HIDDEN_RUNS = [
  { label: 'October, looking every 4 or 5 days', without: -0.07, with: 0.01 },
  { label: 'October, 10 days without looking', without: -0.14, with: 0.03 },
  { label: 'December, looking every 4 or 5 days', without: -0.08, with: 0.02 },
  { label: 'December, 10 days without looking', without: -0.18, with: 0.07 },
];

/** How many more booked nights entire-home listings show than the dwellings they rent out. */
export const DOUBLE_COUNTED = 0.039;
