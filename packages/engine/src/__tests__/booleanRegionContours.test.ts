/**
 * Tests for the boolean family of engine/outlineUnion.ts: the region a rule
 * over several closed shapes fills (union, subtract, intersect, exclude), and
 * the winding count every one of them is read by.
 */

import { PathSegment } from '../types';
import { booleanRegionContours, windingAtPoint, type RegionOp } from '../outlineUnion';
import {
  chainSegmentsLoops, computeCircleSegments, computeSignedArea, isClosedPath, reverseSegment,
} from '../compositionArcMath';
import { countProperSelfCrossings } from './outlineUnion.test-utils';

const OPS: readonly RegionOp[] = ['union', 'subtract', 'intersect', 'exclude'];

function line(start: [number, number], end: [number, number]): PathSegment {
  return { kind: 'line', start, end };
}
/** Closed polyline through the given vertices (last → first implied). */
function poly(...pts: [number, number][]): PathSegment[] {
  return pts.map((p, i) => line(p, pts[(i + 1) % pts.length]));
}
function rect(x: number, y: number, w: number, h: number): PathSegment[] {
  return poly([x, y], [x + w, y], [x + w, y + h], [x, y + h]);
}
function circle(cx: number, cy: number, r: number): PathSegment[] {
  return computeCircleSegments(cx - r, cy - r, cx + r, cy + r);
}
/** The same loop walked the other way round. */
function reversed(loop: readonly PathSegment[]): PathSegment[] {
  return loop.map(reverseSegment).reverse();
}
/** A half disc: its flat side on x = `x`, bulging to +x, as two quarter arcs. */
function halfDisc(x: number, cy: number, r: number): PathSegment[] {
  return [
    line([x, cy - r], [x, cy + r]),
    { kind: 'arc', start: [x, cy + r], end: [x + r, cy], center: [x, cy] },
    { kind: 'arc', start: [x + r, cy], end: [x, cy - r], center: [x, cy] },
  ];
}

const inside = (shape: readonly PathSegment[], x: number, y: number) => windingAtPoint(shape, x, y) !== 0;

/** What `op` says of a place, by the shapes themselves. */
function ruled(op: RegionOp, shapes: readonly (readonly PathSegment[])[], x: number, y: number): boolean {
  const flags = shapes.map((s) => inside(s, x, y));
  if (op === 'union') return flags.some(Boolean);
  if (op === 'intersect') return flags.every(Boolean);
  if (op === 'subtract') return flags[0] && !flags.slice(1).some(Boolean);
  return flags.filter(Boolean).length % 2 === 1;
}

/** A result is clean contours that close, with no crossing among them. */
function expectClean(out: PathSegment[]) {
  expect(isClosedPath(out)).toBe(true);
  expect(countProperSelfCrossings(out)).toBe(0);
  expect(computeSignedArea(out)).toBeGreaterThan(0);
}

const LENS = 2 * Math.acos(0.5) - 0.5 * Math.sqrt(3); // two unit circles, centres 1 apart

describe('windingAtPoint', () => {
  test('a ray through the joint of two arcs counts them as one passage', () => {
    // Level with the joint of the half disc's two quarter arcs: asked whether
    // the crossing's angle lay on each arc, both said yes, and a point to the
    // LEFT of the shape read as inside it.
    const shape = halfDisc(0, 0, 1);
    expect(windingAtPoint(shape, -5, 0)).toBe(0);
    expect(windingAtPoint(shape, 5, 0)).toBe(0);
    expect(windingAtPoint(shape, 0.5, 0)).not.toBe(0);
    expect(windingAtPoint(reversed(shape), -5, 0)).toBe(0);
    expect(windingAtPoint(reversed(shape), 0.5, 0)).not.toBe(0);
  });

  test('a circle reads the same level with its four joints as anywhere else', () => {
    const c = circle(0, 0, 2);
    for (const y of [0, 2, -2, 0.7]) {
      expect(inside(c, -9, y)).toBe(false);
      expect(inside(c, 9, y)).toBe(false);
    }
    expect(inside(c, 0, 0)).toBe(true);
    expect(inside(c, 1.9, 0)).toBe(true);
    // The top and the bottom of the circle are touched, not crossed.
    expect(inside(c, -1, 2)).toBe(false);
    expect(inside(c, -1, -2)).toBe(false);
  });

  test('a ray through a corner where a line meets an arc', () => {
    // A rounded bump: up a line to (2,0), round a quarter arc, back down.
    const bump: PathSegment[] = [
      line([0, 2], [0, 0]),
      line([0, 0], [1, 0]),
      { kind: 'arc', start: [1, 0], end: [2, 1], center: [1, 1] },
      line([2, 1], [2, 2]),
      line([2, 2], [0, 2]),
    ];
    for (const y of [0, 1, 2]) {
      expect(inside(bump, -3, y)).toBe(false);
      expect(inside(bump, 3, y)).toBe(false);
    }
    expect(inside(bump, 1, 1)).toBe(true);
    expect(inside(bump, 1.9, 0.2)).toBe(false);
  });
});

describe('two overlapping squares', () => {
  const a = rect(0, 0, 2, 2);
  const b = rect(1, 1, 2, 2);

  test.each([
    ['union', 7], ['subtract', 3], ['intersect', 1], ['exclude', 6],
  ] as [RegionOp, number][])('%s has the area %d', (op, area) => {
    const out = booleanRegionContours([a, b], op)!;
    expectClean(out);
    expect(computeSignedArea(out)).toBeCloseTo(area, 9);
  });

  test('subtract cuts the FIRST shape by the rest', () => {
    const out = booleanRegionContours([b, a], 'subtract')!;
    expect(inside(out, 2.5, 2.5)).toBe(true);
    expect(inside(out, 0.5, 0.5)).toBe(false);
    expect(inside(out, 1.5, 1.5)).toBe(false);
  });

  test('exclude leaves the overlap out and keeps both of the rest', () => {
    const out = booleanRegionContours([a, b], 'exclude')!;
    expect(inside(out, 1.5, 1.5)).toBe(false);
    expect(inside(out, 0.5, 0.5)).toBe(true);
    expect(inside(out, 2.5, 2.5)).toBe(true);
  });

  test('a shape drawn the other way round combines the same', () => {
    for (const op of OPS) {
      const out = booleanRegionContours([reversed(a), b], op)!;
      expect(computeSignedArea(out)).toBeCloseTo(computeSignedArea(booleanRegionContours([a, b], op)!), 9);
    }
  });
});

describe('circles keep their arcs', () => {
  const a = circle(0, 0, 1);
  const b = circle(1, 0, 1);

  test.each([
    ['union', 2 * Math.PI - LENS], ['subtract', Math.PI - LENS],
    ['intersect', LENS], ['exclude', 2 * Math.PI - 2 * LENS],
  ] as [RegionOp, number][])('%s is exact', (op, area) => {
    const out = booleanRegionContours([a, b], op)!;
    expectClean(out);
    expect(out.every((seg) => seg.kind === 'arc')).toBe(true);
    expect(computeSignedArea(out)).toBeCloseTo(area, 9);
  });

  test('a ring thinner than any reach: one circle cut from just inside another', () => {
    // Read a quarter of a cell off its edge, the outer circle's inside was
    // the inner circle's too, and the ring lost its outer edge.
    const out = booleanRegionContours([circle(0, 0, 5), circle(0, 0, 4.99)], 'subtract')!;
    expectClean(out);
    expect(chainSegmentsLoops(out)).toHaveLength(2);
    expect(computeSignedArea(out)).toBeCloseTo(Math.PI * (25 - 4.99 * 4.99), 9);
    expect(inside(out, 4.995, 0)).toBe(true);
    expect(inside(out, 0, 0)).toBe(false);
  });

  test('two circles that barely differ: the sliver between them', () => {
    const out = booleanRegionContours([circle(0, 0, 10), circle(0.2, 0, 10)], 'subtract')!;
    expectClean(out);
    expect(inside(out, -9.9, 0)).toBe(true);
    expect(inside(out, 0, 0)).toBe(false);
    expect(inside(out, 10.1, 0)).toBe(false);
  });
});

describe('what is left when nothing is', () => {
  test('shapes that do not overlap intersect to nothing, and union to both', () => {
    const a = rect(0, 0, 1, 1);
    const b = rect(5, 5, 1, 1);
    expect(booleanRegionContours([a, b], 'intersect')).toEqual([]);
    const both = booleanRegionContours([a, b], 'union')!;
    expect(chainSegmentsLoops(both)).toHaveLength(2);
    expect(computeSignedArea(both)).toBeCloseTo(2, 9);
    expect(computeSignedArea(booleanRegionContours([a, b], 'subtract')!)).toBeCloseTo(1, 9);
  });

  test('a shape under a larger one subtracts to nothing', () => {
    expect(booleanRegionContours([rect(1, 1, 1, 1), rect(0, 0, 4, 4)], 'subtract')).toEqual([]);
  });

  test('a shape and its copy in place: one of it, or none', () => {
    const a = circle(0, 0, 2);
    const b = circle(0, 0, 2);
    expect(computeSignedArea(booleanRegionContours([a, b], 'union')!)).toBeCloseTo(4 * Math.PI, 9);
    expect(computeSignedArea(booleanRegionContours([a, b], 'intersect')!)).toBeCloseTo(4 * Math.PI, 9);
    expect(booleanRegionContours([a, b], 'subtract')).toEqual([]);
    expect(booleanRegionContours([a, b], 'exclude')).toEqual([]);
  });

  test('fewer than two shapes is no combination', () => {
    expect(booleanRegionContours([rect(0, 0, 1, 1)], 'union')).toBeNull();
  });
});

describe('shapes that share a side', () => {
  const a = rect(0, 0, 2, 2);
  const b = rect(2, 0, 2, 2);

  test('union and exclude are the one rectangle, the shared side gone', () => {
    for (const op of ['union', 'exclude'] as const) {
      const out = booleanRegionContours([a, b], op)!;
      expectClean(out);
      expect(out).toHaveLength(4);
      expect(computeSignedArea(out)).toBeCloseTo(8, 9);
    }
  });

  test('subtract leaves the first whole, and they intersect in nothing', () => {
    expect(computeSignedArea(booleanRegionContours([a, b], 'subtract')!)).toBeCloseTo(4, 9);
    expect(booleanRegionContours([a, b], 'intersect')).toEqual([]);
  });

  test('a square standing on part of another one’s side', () => {
    const on = rect(0.5, -1, 1, 1);
    expect(computeSignedArea(booleanRegionContours([a, on], 'union')!)).toBeCloseTo(5, 9);
    expect(computeSignedArea(booleanRegionContours([a, on], 'subtract')!)).toBeCloseTo(4, 9);
  });
});

describe('holes', () => {
  /** A 6×6 square with a 2×2 hole in its middle, the hole wound against it. */
  const frame = [...rect(0, 0, 6, 6), ...reversed(rect(2, 2, 2, 2))];

  test('a shape with a hole keeps it', () => {
    const bar = rect(1, 2.5, 4, 1);
    const cut = booleanRegionContours([frame, bar], 'intersect')!;
    expectClean(cut);
    // The bar less the stretch of it over the hole: two pieces.
    expect(chainSegmentsLoops(cut)).toHaveLength(2);
    expect(computeSignedArea(cut)).toBeCloseTo(2, 9);
    const joined = booleanRegionContours([frame, bar], 'union')!;
    // The bar bridges the hole, leaving one above it and one below.
    expect(chainSegmentsLoops(joined)).toHaveLength(3);
    expect(computeSignedArea(joined)).toBeCloseTo(36 - 4 + 2, 9);
  });

  test('a shape cut from the middle of another leaves a hole', () => {
    const out = booleanRegionContours([rect(0, 0, 6, 6), circle(3, 3, 1)], 'subtract')!;
    expectClean(out);
    expect(chainSegmentsLoops(out)).toHaveLength(2);
    expect(computeSignedArea(out)).toBeCloseTo(36 - Math.PI, 9);
    expect(inside(out, 3, 3)).toBe(false);
    expect(inside(out, 0.5, 0.5)).toBe(true);
  });

  test('an island in a hole: a ring over a disc in its middle', () => {
    const ring = booleanRegionContours([circle(0, 0, 4), circle(0, 0, 3)], 'subtract')!;
    const out = booleanRegionContours([ring, circle(0, 0, 1)], 'union')!;
    expectClean(out);
    expect(chainSegmentsLoops(out)).toHaveLength(3);
    expect(inside(out, 0, 0)).toBe(true);
    expect(inside(out, 2, 0)).toBe(false);
    expect(inside(out, 3.5, 0)).toBe(true);
  });
});

describe('three shapes', () => {
  const a = rect(0, 0, 4, 4);
  const b = rect(2, 0, 4, 4);
  const c = rect(1, 2, 4, 4);

  test('subtract cuts the first by every other', () => {
    const out = booleanRegionContours([a, b, c], 'subtract')!;
    expectClean(out);
    // What of a neither b nor c covers: its left half, less c's part of it.
    expect(computeSignedArea(out)).toBeCloseTo(8 - 2, 9);
  });

  test('intersect is what all three fill', () => {
    expect(computeSignedArea(booleanRegionContours([a, b, c], 'intersect')!)).toBeCloseTo(4, 9);
  });

  test('exclude is what an odd number fill: the middle all three share is in', () => {
    const out = booleanRegionContours([a, b, c], 'exclude')!;
    expect(inside(out, 3, 3)).toBe(true); // all three
    expect(inside(out, 3, 1)).toBe(false); // a and b
    expect(inside(out, 0.5, 0.5)).toBe(true); // a alone
  });
});

describe('a rule holds wherever it is asked', () => {
  /** A seeded stream, so the shapes are the same shapes every run. */
  function stream(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  /** A shape on the half-cell grid a drawing snaps to: coincident sides,
   *  rays through corners and arc joints are the usual case, not the rare. */
  function snapped(next: () => number): PathSegment[] {
    const at = (span: number) => Math.round(next() * span * 2) / 2;
    const kind = Math.floor(next() * 4);
    const x = at(6);
    const y = at(6);
    if (kind === 0) return rect(x, y, 1 + at(4), 1 + at(4));
    if (kind === 1) return circle(x + 2, y + 2, 0.5 + at(2.5));
    if (kind === 2) return halfDisc(x, y + 2, 1 + at(2));
    return poly([x, y], [x + 2 + at(3), y + at(2)], [x + at(3), y + 2 + at(3)]);
  }

  test.each([11, 23, 37, 59, 71, 97, 113, 131])('seed %i', (seed) => {
    const next = stream(seed);
    for (let round = 0; round < 6; round++) {
      const shapes = Array.from({ length: 2 + (round % 2) }, () => snapped(next));
      for (const op of OPS) {
        const out = booleanRegionContours(shapes, op);
        expect(out).not.toBeNull();
        if (out!.length > 0) expect(isClosedPath(out!)).toBe(true);
        // Asked off the grid, where no point lies on an edge.
        for (let i = 0; i < 160; i++) {
          const px = -1 + next() * 13 + 0.00137;
          const py = -1 + next() * 13 + 0.00291;
          expect([op, px, py, inside(out!, px, py)]).toEqual([op, px, py, ruled(op, shapes, px, py)]);
        }
      }
    }
  });
});
