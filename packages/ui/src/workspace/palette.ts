/**
 * Colors, and which value gets which. A value has one color wherever it
 * appears: its tag in a table, its bar in a chart and its marks on the map.
 * The color depends on the column and value alone, so a filter never
 * recolors anything.
 */
import type { Column, LinkTarget } from '../records/types';

export type Rgb = [number, number, number];

export const css = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;

const hex = (code: string): Rgb => [1, 3, 5].map((i) => parseInt(code.slice(i, i + 2), 16)) as Rgb;
const lighter = (c: Rgb, share: number): Rgb => c.map((n) => Math.round(n + (255 - n) * share)) as Rgb;

/** A record type's own color, on its badges' icons and its map layer. */
export const TYPE_COLOR: Record<LinkTarget, Rgb> = {
  dwelling: [79, 70, 229],
  listing: [225, 29, 72],
  registration: [5, 150, 105],
  parcel: [217, 119, 6],
  host: [2, 132, 199],
  person_or_org: [124, 58, 237],
  person: [124, 58, 237],
  company: [124, 58, 237],
  voter: [15, 118, 110],
  filing: [71, 85, 105],
};

/** Hues for categories. Neighbors in this order stay distinct to color-blind readers. */
const HUES: Rgb[] = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'].map(hex);

/** One hue from light to dark, for values with an order, such as bedrooms. */
const RAMP: Rgb[] = ['#c3dcf8', '#93c0f2', '#5f9fea', '#257de0', '#1c62b3', '#134682', '#0b2c55'].map(hex);

/** Values that say nothing was found, or that lump together the rest. */
const NEUTRAL: Rgb = [138, 148, 163];
export const EMPTY: Rgb = [196, 202, 211];

function hash(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h);
}

/**
 * The color of a category, for a mark on a map or chart. A column's `values`
 * take the hues in the order listed; any other value gets a hue from its text.
 */
export function valueColor(column: Pick<Column, 'kind' | 'values' | 'ordered' | 'neutral'>, value: string | null): Rgb {
  if (value === null) return EMPTY;
  if (column.neutral?.includes(value)) return NEUTRAL;
  if (column.kind === 'bool') return HUES[value === 'true' ? 0 : 1]!;
  const at = column.values?.indexOf(value) ?? -1;
  if (column.ordered && at >= 0) return RAMP[Math.min(at, RAMP.length - 1)]!;
  return HUES[(at >= 0 ? at : hash(value)) % HUES.length]!;
}

/** The same color as a background for dark text: tags and labeled bars. */
export const softColor = (color: Rgb): Rgb => lighter(color, 0.68);

/** Colors for numbers, low to high. */
const STEPS: Rgb[] = [
  [253, 224, 140],
  [251, 176, 82],
  [240, 118, 60],
  [205, 55, 60],
  [122, 18, 70],
];
export const STEP_COUNT = STEPS.length;

export interface LegendItem {
  label: string;
  color: Rgb;
  /** The category this item stands for, null for empty; absent when a click can't filter to it. */
  value?: string | null;
}

export interface Scale {
  colorOf: (value: unknown) => Rgb;
  legend: LegendItem[];
}

const LEGEND_VALUES = 10;

/** Colors for a category column, and a legend of its most common values, given every value most common first. */
export function categoryScale(column: Column, values: (string | null)[], name: (value: string) => string): Scale {
  const named = values.filter((v) => v !== null);
  const legend: LegendItem[] = named.slice(0, LEGEND_VALUES).map((value) => ({ label: name(value), color: valueColor(column, value), value }));
  if (named.length > LEGEND_VALUES) legend.push({ label: `and ${named.length - LEGEND_VALUES} more`, color: [255, 255, 255] });
  if (values.includes(null)) legend.push({ label: 'Empty', color: EMPTY, value: null });
  return { colorOf: (v) => valueColor(column, v == null ? null : String(v)), legend };
}

/** Colors for numbers split at `breaks`, ascending; repeated breaks collapse into one step. */
export function stepScale(breaks: number[], format: (n: number) => string): Scale {
  const cuts = [...new Set(breaks)].sort((a, b) => a - b);
  const colorAt = (i: number) => STEPS[cuts.length === 0 ? 2 : Math.round((i * (STEP_COUNT - 1)) / cuts.length)]!;
  const legend = Array.from({ length: cuts.length + 1 }, (_, i) => ({
    color: colorAt(i),
    label:
      cuts.length === 0
        ? 'Any value'
        : i === 0
          ? `Under ${format(cuts[0]!)}`
          : i === cuts.length
            ? `${format(cuts[i - 1]!)} or more`
            : `${format(cuts[i - 1]!)} to ${format(cuts[i]!)}`,
  }));
  return {
    colorOf: (v) => (v == null ? EMPTY : colorAt(cuts.filter((c) => Number(v) >= c).length)),
    legend: [...legend, { label: 'Empty', color: EMPTY }],
  };
}
