import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

/** Longer than a slow tap, short enough not to seem broken */
const HOLD_MS = 600;
/** A finger that moves more than this is scrolling */
const MOVE_PX = 12;

/**
 * Press and hold. Put `area` around the items and `start` in each item's onPointerDown.
 * Letting go after a hold does not count as a tap.
 */
export function useHold() {
  const timer = useRef<number | undefined>(undefined);
  const from = useRef({ x: 0, y: 0 });
  const wasHeld = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const start = (e: PointerEvent, onHold: () => void) => {
    if (!e.isPrimary || e.button !== 0) return;
    from.current = { x: e.clientX, y: e.clientY };
    timer.current = window.setTimeout(() => {
      wasHeld.current = true;
      onHold();
    }, HOLD_MS);
  };

  const area = {
    // Capture runs before the item's own handler, and also stops a hold when a second finger lands
    onPointerDownCapture: () => {
      stop();
      wasHeld.current = false;
    },
    onPointerMove: (e: PointerEvent) => {
      if (Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > MOVE_PX) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    // The phone's own long-press menu
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    onClickCapture: (e: MouseEvent) => {
      if (!wasHeld.current) return;
      wasHeld.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
  return { start, area };
}
