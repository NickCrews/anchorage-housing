/**
 * What `docs/research/occupancy-backtest/backtest.py` found, for the page that
 * explains the estimates. The site cannot run it: the reviews it reads are not
 * in every run, and hiding runs means estimating again for each test.
 */

/** The runs the figures below were measured on. */
export const EVIDENCE_DATES = 'September 24 to December 23, 2026';

export interface Closing {
  label: string;
  nights: [min: number, max: number];
  closings: number;
  /** Reviews that followed each closing, and two standard errors. */
  reviews: number;
  error: number;
}

/** Closings we saw happen, at least the listing's minimum stay. */
export const SEEN: Closing[] = [
  { label: '1 night', nights: [1, 1], closings: 1913, reviews: 0.39, error: 0.15 },
  { label: '2–3', nights: [2, 3], closings: 2351, reviews: 0.6, error: 0.07 },
  { label: '4–7', nights: [4, 7], closings: 1551, reviews: 0.5, error: 0.07 },
  { label: '8–14', nights: [8, 14], closings: 389, reviews: 0.16, error: 0.11 },
  { label: '15–28', nights: [15, 28], closings: 143, reviews: -0.06, error: 0.13 },
];

/** Stretches already closed when first read. */
export const FIRST_READ: Closing[] = [
  { label: '1 night', nights: [1, 1], closings: 435, reviews: 1.09, error: 0.27 },
  { label: '2–3', nights: [2, 3], closings: 1139, reviews: 0.74, error: 0.12 },
  { label: '4–7', nights: [4, 7], closings: 1157, reviews: 0.5, error: 0.09 },
  { label: '8–14', nights: [8, 14], closings: 404, reviews: 0.44, error: 0.14 },
  { label: '15–28', nights: [15, 28], closings: 196, reviews: 0.3, error: 0.21 },
];

/** Closings shorter than the listing's minimum stay: of one night, by far the most common. */
export const UNDER_MIN: Closing = { label: 'Under the minimum stay', nights: [1, 1], closings: 1953, reviews: -0.05, error: 0.01 };

/** Reviews that arrived for each stay the estimates count. */
export const REVIEWS_PER_STAY = 0.6;

/** Error in nights booked when real days of looking are hidden, without and with the allowance for late bookings. */
export const HIDDEN_RUNS = [
  { label: 'October, looking every 4 or 5 days', without: -0.11, with: 0.04 },
  { label: 'October, 10 days without looking', without: -0.26, with: 0.06 },
  { label: 'December, looking every 4 or 5 days', without: -0.13, with: 0.02 },
  { label: 'December, 10 days without looking', without: -0.31, with: 0.06 },
];

/** How many more booked nights entire-home listings show than the dwellings they rent out. */
export const DOUBLE_COUNTED = 0.037;
