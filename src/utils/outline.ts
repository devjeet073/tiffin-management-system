type Point = readonly [x: number, y: number];

const COLUMNS = 7;

/**
 * The corners of one line around neighbouring cells of a seven-column grid, as [column, row],
 * clockwise. Cells that do not touch by a side get a line of their own.
 */
export function outlineCells(cells: Set<number>): Point[][] {
  const has = (column: number, row: number) =>
    column >= 0 && column < COLUMNS && cells.has(row * COLUMNS + column);
  // Every side without a neighbour, by its start corner and direction
  const sides = new Map<string, { from: Point; direction: Point }>();
  const key = ([x, y]: Point, [dx, dy]: Point) => `${x},${y},${dx},${dy}`;
  const add = (from: Point, direction: Point) => sides.set(key(from, direction), { from, direction });
  for (const cell of cells) {
    const [x, y] = [cell % COLUMNS, Math.floor(cell / COLUMNS)];
    if (!has(x, y - 1)) add([x, y], [1, 0]);
    if (!has(x + 1, y)) add([x + 1, y], [0, 1]);
    if (!has(x, y + 1)) add([x + 1, y + 1], [-1, 0]);
    if (!has(x - 1, y)) add([x, y + 1], [0, -1]);
  }

  const lines: Point[][] = [];
  while (sides.size > 0) {
    const corners: Point[] = [];
    let side = sides.values().next().value;
    const first = side!;
    while (side) {
      const { from, direction } = side;
      sides.delete(key(from, direction));
      const [dx, dy] = direction;
      const to: Point = [from[0] + dx, from[1] + dy];
      // Right first, so that cells touching only at a corner stay apart
      const turns: Point[] = [[-dy, dx], direction, [dy, -dx]];
      const next = turns.map((turn) => sides.get(key(to, turn))).find(Boolean);
      const nextDirection = (next ?? first).direction;
      if (nextDirection !== direction && key(to, nextDirection) !== key(to, direction)) corners.push(to);
      side = next;
    }
    lines.push(corners);
  }
  return lines;
}

/** An SVG path through the corners, a little inside the cells and with round corners */
export function outlinePath(
  corners: Point[],
  cell: { width: number; height: number },
  inset: number,
  radius: number
): string {
  const step = (from: Point, to: Point): Point => [
    Math.sign(to[0] - from[0]),
    Math.sign(to[1] - from[1]),
  ];
  const parts = corners.map((corner, i) => {
    const [ax, ay] = step(corners.at(i - 1)!, corner);
    const [bx, by] = step(corner, corners[(i + 1) % corners.length]);
    // The cells lie to the right of the line
    const x = corner[0] * cell.width + (-ay - by) * inset;
    const y = corner[1] * cell.height + (ax + bx) * inset;
    const start = `${x - ax * radius} ${y - ay * radius}`;
    return `${i === 0 ? 'M' : 'L'}${start}Q${x} ${y} ${x + bx * radius} ${y + by * radius}`;
  });
  return `${parts.join('')}Z`;
}
