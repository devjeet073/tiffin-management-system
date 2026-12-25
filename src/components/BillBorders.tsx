import { useLayoutEffect, useRef, useState } from 'react';
import { outlineCells, outlinePath } from '../utils/outline';

const LINE_WIDTH = 4;
const RADIUS = 14;

/** One line with a running light around the days of each bill. Lies over the month's grid. */
export function BillBorders({ bills, rows }: { bills: Set<number>[]; rows: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const grid = ref.current?.parentElement;
    if (!grid) return;
    const measure = () => setSize({ width: grid.clientWidth, height: grid.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  const cell = { width: size.width / 7, height: size.height / rows };
  return (
    <svg
      ref={ref}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none"
      fill="none"
      strokeWidth={LINE_WIDTH}
    >
      {size.width > 0 &&
        bills
          .flatMap(outlineCells)
          .map((corners) => outlinePath(corners, cell, LINE_WIDTH / 2, RADIUS))
          .map((path) => (
            <g key={path}>
              <path d={path} className="stroke-[#f2b544]" />
              <path d={path} pathLength={100} className="bill-light stroke-terracotta" />
            </g>
          ))}
    </svg>
  );
}
