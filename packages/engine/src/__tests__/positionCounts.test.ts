/**
 * PositionCounts, the Fenwick tree a delete of many and its undo count
 * positions with (DrawBots report 7c7e2448). The oracle is a plain array
 * of counts summed by hand.
 */

import { PositionCounts } from '../positionCounts';
import { mulberry32 } from '../seededRandom';

function bruteBefore(counts: readonly number[], i: number): number {
  let n = 0;
  for (let k = 0; k < i; k++) n += counts[k];
  return n;
}

function bruteFind(counts: readonly number[], rank: number): number {
  let n = 0;
  for (let k = 0; k < counts.length; k++) {
    n += counts[k];
    if (n >= rank) return k;
  }
  return counts.length;
}

describe('PositionCounts', () => {
  test.each([0, 1, 2, 3, 7, 8, 9, 33])('size %i: before and find agree with summing by hand', (size) => {
    const rnd = mulberry32(size + 1);
    for (const fill of [0, 1]) {
      const tree = new PositionCounts(size, fill);
      const counts = new Array<number>(size).fill(fill);
      for (let step = 0; step < 4 * size + 4; step++) {
        if (size > 0) {
          const i = Math.floor(rnd() * size);
          // Keep every count at 0 or more: find asks for no negative one.
          const delta = counts[i] > 0 && rnd() < 0.5 ? -1 : 1 + Math.floor(rnd() * 2);
          tree.add(i, delta);
          counts[i] += delta;
        }
        for (let i = 0; i <= size; i++) expect(tree.before(i)).toBe(bruteBefore(counts, i));
        const total = bruteBefore(counts, size);
        for (let rank = 1; rank <= total + 1; rank++) expect(tree.find(rank)).toBe(bruteFind(counts, rank));
      }
    }
  });

  test('find walks the free slots of a fill of ones as slots are taken', () => {
    const tree = new PositionCounts(5, 1);
    expect([1, 2, 3, 4, 5].map((r) => tree.find(r))).toEqual([0, 1, 2, 3, 4]);
    tree.add(1, -1);
    tree.add(3, -1);
    expect([1, 2, 3].map((r) => tree.find(r))).toEqual([0, 2, 4]);
    expect(tree.find(4)).toBe(5);
  });
});
