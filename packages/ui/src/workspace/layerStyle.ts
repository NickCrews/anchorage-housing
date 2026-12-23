/** How a table is drawn on the map. */

import type { Rgb } from './palette';
import type { Source, View } from './view';

export type LayerShape = 'points' | 'outlines' | 'heat' | 'councils';

const SHAPES: { value: LayerShape; label: string }[] = [
  { value: 'outlines', label: 'Outlines' },
  { value: 'points', label: 'Points' },
  { value: 'heat', label: 'Heat map' },
  { value: 'councils', label: 'Totals by council' },
];
/** The ways a source can be drawn: only parcels have outlines. */
export const shapesOf = (source: Source) => SHAPES.filter((s) => s.value !== 'outlines' || source.type === 'parcel');

/** Whether each row gets its own mark, which a column can color. */
export const isMarked = (shape: LayerShape) => shape === 'points' || shape === 'outlines';

export interface LayerStyle {
  shape: LayerShape;
  /** The column that colors the points or outlines; null uses `color`. */
  colorBy: string | null;
  color: Rgb;
  /** Point radius, px, or meters on the ground with `inMeters`. */
  size: number;
  /** Draws points as areas of a fixed size on the ground, for places known only roughly. */
  inMeters?: boolean;
  /** Sets apart layers of one color: filled as usual, only a ring, or filled with a dark ring. */
  fill?: 'solid' | 'hollow' | 'ringed';
  /** 0 to 1. */
  opacity: number;
}

export interface LayerState {
  visible: boolean;
  style: LayerStyle;
  /** Draws the rows the filters leave out in grey behind the ones they keep. */
  backdrop: boolean;
}

/** A table on the map. It is visible and has no backdrop unless it says otherwise. */
export type MapLayer = { view: View } & Pick<LayerState, 'style'> & Partial<LayerState>;
