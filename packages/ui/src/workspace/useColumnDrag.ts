import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import type { ColumnLayout } from './columnLayout';

/** How far a press must travel to be a drag and not a click, px. */
const SLOP = 5;
/** Holding a column this close to the table's side scrolls it, px. */
const SCROLL_ZONE = 48;
const SCROLL_STEP = 12;

export interface ColumnDrag {
  key: string;
  label: string;
  /** Where the pointer is on the page. */
  x: number;
  y: number;
  /** Where the column would land; see `ColumnLayout.move`. */
  gap: number;
  /** Where that is across the table's content, px. */
  line: number;
}

/**
 * Moving a column by dragging its header with a mouse or pen. A finger on a
 * header scrolls the table, so touch uses the header's menu. The first
 * column, after `left` px of row numbers, stays put as the rest scroll.
 */
export function useColumnDrag(scroller: RefObject<HTMLDivElement | null>, layout: ColumnLayout, left: number) {
  const [drag, setDrag] = useState<ColumnDrag | null>(null);
  const press = useRef<{ key: string; label: string; x: number; y: number; startX: number; dragging: boolean } | null>(null);
  /** Whether the click that ends the press belongs to a drag. */
  const dragged = useRef(false);

  const update = () => {
    const el = scroller.current;
    const at = press.current;
    if (!el || !at) return;
    const { columns } = layout;
    const across = at.x - el.getBoundingClientRect().left;
    const pinned = left + (columns[0]?.width ?? 0);
    let gap = 0;
    let line = left + el.scrollLeft;
    if (across >= pinned) {
      let edge = pinned;
      gap = 1;
      line = edge;
      for (const c of columns.slice(1)) {
        if (across + el.scrollLeft < edge + c.width / 2) break;
        edge += c.width;
        gap += 1;
        line = edge;
      }
      line = Math.max(line, pinned + el.scrollLeft);
    } else if (across > left + (pinned - left) / 2) {
      gap = 1;
      line = pinned + el.scrollLeft;
    }
    setDrag({ key: at.key, label: at.label, x: at.x, y: at.y, gap, line });
  };
  const latest = useRef(update);
  useEffect(() => {
    latest.current = update;
  });

  const active = drag !== null;
  useEffect(() => {
    if (!active) return;
    let frame = requestAnimationFrame(function scroll() {
      const el = scroller.current;
      const at = press.current;
      if (el && at) {
        const { left: from, right: to } = el.getBoundingClientRect();
        const by = at.x > to - SCROLL_ZONE ? SCROLL_STEP : at.x < from + SCROLL_ZONE ? -SCROLL_STEP : 0;
        const before = el.scrollLeft;
        el.scrollLeft += by;
        if (el.scrollLeft !== before) latest.current();
      }
      frame = requestAnimationFrame(scroll);
    });
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      press.current = null;
      setDrag(null);
    };
    window.addEventListener('keydown', cancel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', cancel);
    };
  }, [active, scroller]);

  /** Handlers for a header's button. */
  const handlers = (key: string, label: string) => ({
    onPointerDown: (e: PointerEvent) => {
      dragged.current = false;
      if (e.button !== 0 || e.pointerType === 'touch') return;
      e.currentTarget.setPointerCapture(e.pointerId);
      press.current = { key, label, x: e.clientX, y: e.clientY, startX: e.clientX, dragging: false };
    },
    onPointerMove: (e: PointerEvent) => {
      const at = press.current;
      if (!at) return;
      at.x = e.clientX;
      at.y = e.clientY;
      if (!at.dragging && Math.abs(at.x - at.startX) < SLOP) return;
      at.dragging = true;
      dragged.current = true;
      update();
    },
    onPointerUp: () => {
      if (press.current?.dragging && drag) layout.move(drag.key, drag.gap);
      press.current = null;
      setDrag(null);
    },
    onPointerCancel: () => {
      press.current = null;
      setDrag(null);
    },
    onClick: (e: MouseEvent) => {
      if (dragged.current) e.preventDefault();
    },
  });
  return { drag, handlers };
}
