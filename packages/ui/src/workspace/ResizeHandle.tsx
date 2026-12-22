import { useRef, type FC } from 'react';
import type { Column } from '../records/types';
import type { ColumnLayout } from './columnLayout';

const STEP = 16;

/** The right edge of a column's header: drag it, or press the arrow keys, to set the width; double-click restores the default. */
export const ResizeHandle: FC<{ column: Column & { width: number }; layout: ColumnLayout }> = ({ column, layout }) => {
  const start = useRef<{ x: number; width: number } | null>(null);
  const end = () => (start.current = null);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Width of ${column.label}`}
      aria-valuenow={column.width}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, width: column.width };
      }}
      onPointerMove={(e) => start.current && layout.resize(column.key, start.current.width + e.clientX - start.current.x)}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => layout.resize(column.key, null)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? STEP : e.key === 'ArrowLeft' ? -STEP : 0;
        if (!step) return;
        e.preventDefault();
        layout.resize(column.key, column.width + step);
      }}
      className="absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none select-none after:absolute after:inset-y-0 after:right-0 after:w-0.5 hover:after:bg-blue-500 focus-visible:outline-none focus-visible:after:bg-blue-500 active:after:bg-blue-500"
    />
  );
};
