/**
 * The `visualize` tool's structured result, shared by the Worker (which
 * builds it) and the view (which draws it).
 */

export type ChartType = 'table' | 'bar' | 'line' | 'scatter' | 'map';

export type ChartSpec = {
  type: ChartType;
  /** bar/line: the category or date column; scatter: the horizontal axis. */
  x?: string;
  /** bar/line/scatter: one or more numeric columns. */
  y?: string[];
  /** bar/line/scatter: a column whose values split `y` into one series each. */
  series?: string;
  /** map: latitude and longitude columns, and a column shown on click. */
  lat?: string;
  lng?: string;
  label?: string;
};

export type Visualization = {
  title: string;
  sql: string;
  chart: ChartSpec;
  columns: { name: string; type: string }[];
  rows: Record<string, unknown>[];
  truncated: boolean;
};
