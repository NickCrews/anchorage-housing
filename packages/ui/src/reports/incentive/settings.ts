/** What the sidebar sets, and how a link holds it. */

export interface Policy {
  scope: 'girdwood' | 'muni';
  /** `exempt` takes the building's value off the tax bill, `credit` takes dollars off it, and `cash` pays the owner whatever the bill is. */
  formula: 'exempt' | 'credit' | 'cash';
  /** Percent of the building's value taken off the bill. */
  percent: number;
  /** Dollars a year for `credit` and `cash`. */
  amount: number;
  /** The levies that are given up: all of them, all but the school district's, or only the service area's. */
  levies: 'all' | 'noschool' | 'local';
  /** Whether the converted dwelling's part of the building is exempt, or all of the building. */
  covers: 'dwelling' | 'structure';
  /** Any owner, only owners with one or two dwellings listed, or only owners who live in the Muni. */
  who: 'all' | 'small' | 'local';
  /** The most dwellings that can get it. 0 is no limit. */
  max: number;
  years: number;
}

export interface Assumptions {
  /** Airbnb earnings, as a percent of our estimate of them. */
  earnings: number;
  /** Percent of Airbnb earnings that go to cleaning, supplies, utilities, insurance, repairs and management. */
  strCosts: number;
  /** Percent of our estimate of each dwelling's rent. */
  rent: number;
  /** Percent of the rent that goes to repairs, management and empty months. */
  ltrCosts: number;
  /** Dollars a year that staying in it is worth to an owner who holds nights back. */
  ownUse: number;
  /** Percent of those who qualify who would have changed to a long-term rental anyway, and collect the benefit too. */
  anyway: number;
}

export type Settings = Policy & Assumptions;

export const DEFAULTS: Settings = {
  scope: 'girdwood',
  formula: 'exempt',
  percent: 100,
  amount: 8000,
  levies: 'all',
  covers: 'dwelling',
  who: 'all',
  max: 0,
  years: 3,
  earnings: 85,
  strCosts: 35,
  rent: 100,
  ltrCosts: 10,
  ownUse: 10000,
  anyway: 2,
};

export const POLICY_KEYS = ['scope', 'formula', 'percent', 'amount', 'levies', 'covers', 'who', 'max', 'years'] as const satisfies (keyof Policy)[];

/** The values a word setting can have, and the lowest and highest a number can be. */
export const CHOICES = {
  scope: ['girdwood', 'muni'],
  formula: ['exempt', 'credit', 'cash'],
  levies: ['all', 'noschool', 'local'],
  covers: ['dwelling', 'structure'],
  who: ['all', 'small', 'local'],
} as const;
export const RANGES = {
  percent: { min: 25, max: 100, step: 25 },
  amount: { min: 1000, max: 25000, step: 500 },
  max: { min: 0, max: 200, step: 5 },
  years: { min: 1, max: 10, step: 1 },
  earnings: { min: 50, max: 130, step: 5 },
  strCosts: { min: 15, max: 60, step: 5 },
  rent: { min: 70, max: 150, step: 5 },
  ltrCosts: { min: 0, max: 30, step: 5 },
  ownUse: { min: 0, max: 30000, step: 1000 },
  anyway: { min: 0, max: 10, step: 1 },
} as const;

/** The settings that differ from the defaults, such as `scope:muni,years:5`. */
export const formatSettings = (settings: Settings): string | undefined =>
  (Object.keys(DEFAULTS) as (keyof Settings)[]).filter((key) => settings[key] !== DEFAULTS[key]).map((key) => `${key}:${settings[key]}`).join(',') || undefined;

/** Ignores what it can't read, since a link may be old or typed by hand. */
export function parseSettings(text: string | undefined): Settings {
  const settings: Record<string, string | number> = { ...DEFAULTS };
  for (const part of (text ?? '').split(',')) {
    const [key = '', value = ''] = part.split(':');
    if (Object.hasOwn(CHOICES, key)) {
      if ((CHOICES[key as keyof typeof CHOICES] as readonly string[]).includes(value)) settings[key] = value;
    } else if (Object.hasOwn(RANGES, key) && value !== '' && Number.isFinite(Number(value))) {
      const { min, max } = RANGES[key as keyof typeof RANGES];
      settings[key] = Math.min(max, Math.max(min, Math.round(Number(value))));
    }
  }
  return settings as unknown as Settings;
}

export interface IncentiveSearch {
  policy?: string;
}
export const validateIncentiveSearch = (search: Record<string, unknown>): IncentiveSearch =>
  typeof search.policy === 'string' && search.policy ? { policy: search.policy } : {};
