import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

/** The phone's own Back gesture starts at the edge of the screen */
const EDGE_PX = 24;
/** Less than this is a tap with a shaky finger */
const START_PX = 12;
/** Far enough to change the page, or a shorter but quick flick */
const FAR_PX = 70;
const FLICK_PX = 30;
const FLICK_PX_PER_MS = 0.4;

interface Drag {
  pointerId: number;
  x: number;
  y: number;
  time: number;
  isSideways: boolean;
}

const isCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Finger swipes for a list of pages, such as days. `position` is the current page and must grow
 * from left to right. Put `area` on the part to touch, and `contentRef` on the part that moves.
 * The area needs the class touch-pan-y, or the browser keeps sideways movement for itself.
 */
export function useSwipe({
  position,
  canGo,
  onGo,
}: {
  position: string;
  canGo: (step: -1 | 1) => boolean;
  onGo: (step: -1 | 1) => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const wasSwiped = useRef(false);

  // The new page comes in from the side it lies on, also after a tap on a button
  const lastPosition = useRef(position);
  useLayoutEffect(() => {
    if (lastPosition.current === position) return;
    const from = position > lastPosition.current ? 1 : -1;
    lastPosition.current = position;
    if (isCalm()) return;
    contentRef.current?.animate(
      [{ transform: `translateX(${from * 60}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 220, easing: 'ease-out' }
    );
  }, [position]);

  const moveTo = (x: number) => {
    if (contentRef.current) contentRef.current.style.transform = x ? `translateX(${x}px)` : '';
  };
  const letGo = () => {
    const content = contentRef.current;
    const from = content?.style.transform;
    drag.current = null;
    moveTo(0);
    return () => {
      if (!from || isCalm()) return;
      content?.animate([{ transform: from }, { transform: 'none' }], {
        duration: 180,
        easing: 'ease-out',
      });
    };
  };

  const area = {
    onPointerDown: (e: PointerEvent) => {
      wasSwiped.current = false;
      if (drag.current) {
        // A second finger: this is not a swipe
        letGo()();
        return;
      }
      if (e.pointerType !== 'touch' || !e.isPrimary) return;
      if (e.clientX < EDGE_PX || e.clientX > window.innerWidth - EDGE_PX) return;
      drag.current = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        time: e.timeStamp,
        isSideways: false,
      };
    },
    onPointerMove: (e: PointerEvent) => {
      const start = drag.current;
      if (start?.pointerId !== e.pointerId) return;
      const x = e.clientX - start.x;
      if (!start.isSideways) {
        if (Math.abs(x) < START_PX || Math.abs(x) < Math.abs(e.clientY - start.y)) return;
        start.isSideways = true;
      }
      // Nothing on that side: it only gives a little
      moveTo(canGo(x > 0 ? -1 : 1) ? x : x / 5);
    },
    onPointerUp: (e: PointerEvent) => {
      const start = drag.current;
      if (start?.pointerId !== e.pointerId) return;
      const springBack = letGo();
      if (!start.isSideways) return;
      wasSwiped.current = true;
      const x = e.clientX - start.x;
      const isFlick =
        Math.abs(x) > FLICK_PX && Math.abs(x) / (e.timeStamp - start.time) > FLICK_PX_PER_MS;
      const step = x > 0 ? -1 : 1;
      if ((Math.abs(x) > FAR_PX || isFlick) && canGo(step)) onGo(step);
      else springBack();
    },
    onPointerCancel: () => {
      if (drag.current) letGo()();
    },
    // A swipe that began on a button must not press it
    onClickCapture: (e: MouseEvent) => {
      if (!wasSwiped.current) return;
      wasSwiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
  return { area, contentRef };
}
