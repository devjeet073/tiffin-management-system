import { expect, it } from 'vitest';
import { outlineCells, outlinePath } from '../src/utils/outline';

const corners = (...cells: number[]) => outlineCells(new Set(cells));

it('draws one box around days next to each other', () => {
  expect(corners(1, 2, 3)).toEqual([[[4, 0], [4, 1], [1, 1], [1, 0]]]);
});

it('draws one line around a bill that goes on in the next week', () => {
  // Wednesday to Sunday, then Monday to Thursday
  const lines = corners(2, 3, 4, 5, 6, 7, 8, 9, 10);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toHaveLength(8);
  expect(lines[0]).toEqual(expect.arrayContaining([[7, 0], [7, 1], [4, 1], [4, 2], [0, 2], [0, 1], [2, 1], [2, 0]]));
});

it('keeps days apart that do not touch by a side', () => {
  expect(corners(0, 2)).toHaveLength(2);
  expect(corners(0, 8)).toHaveLength(2);
  // Sunday and the Monday after it are at opposite edges
  expect(corners(6, 7)).toHaveLength(2);
});

it('also draws around a hole', () => {
  const lines = corners(0, 1, 2, 7, 9, 14, 15, 16);
  expect(lines.map((l) => l.length)).toEqual([4, 4]);
});

it('keeps the line inside the cells', () => {
  const path = outlinePath(corners(0)[0], { width: 50, height: 60 }, 2, 10);
  const numbers = path.match(/[\d.]+/g)!.map(Number);
  expect([Math.min(...numbers), Math.max(...numbers)]).toEqual([2, 58]);
});
