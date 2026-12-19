import { arcRadius, computeCircleSegments, computeSignedArea, isClosedPath, piecePointAt, segLength, segmentChains } from '../compositionArcMath';
import { pointToArcSegmentDistSq, pointToLineSegmentDistSq } from '../compositionPathHitTest';
import { properCrossings } from '../outlineUnion';
import { offsetOutline, offsetSource } from '../pathOffset';
import type { PathSegment } from '../types';

type P = [number, number];

const poly = (pts: P[], closed = true): PathSegment[] => (
  (closed ? pts : pts.slice(0, -1)).map((p, i) => ({ kind: 'line', start: [...p] as P, end: [...pts[(i + 1) % pts.length]] as P }))
);
const rect = (x: number, y: number, w: number, h: number): P[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

const outside = (segs: PathSegment[], d: number) => offsetOutline(offsetSource(segs), d, 'outside');
const inside = (segs: PathSegment[], d: number) => offsetOutline(offsetSource(segs), d, 'inside');
const loopsOf = (segs: PathSegment[] | null) => (segs ? segmentChains(segs) : []);
const areas = (segs: PathSegment[] | null) => loopsOf(segs).map(computeSignedArea);
const total = (segs: PathSegment[] | null) => areas(segs).reduce((a, b) => a + b, 0);

const distTo = (p: readonly [number, number], source: readonly PathSegment[]) => Math.sqrt(Math.min(...source.map((s) => (
  s.kind === 'arc' ? pointToArcSegmentDistSq(p[0], p[1], s)
    : pointToLineSegmentDistSq(p[0], p[1], s.start[0], s.start[1], s.end[0], s.end[1])))));

/** Every loop closes, none crosses itself or another, and no point is nearer the source than `d` (a mitre may stand further). */
function expectOffset(made: PathSegment[] | null, source: PathSegment[], d: number) {
  expect(made).not.toBeNull();
  expect(isClosedPath(made!)).toBe(true);
  for (let i = 0; i < made!.length; i++) {
    for (let j = i + 1; j < made!.length; j++) expect(properCrossings(made![i], made![j])).toBe(0);
    for (const f of [0, 0.25, 0.5, 0.75]) {
      const dist = distTo(piecePointAt(made![i], f), source);
      expect(dist).toBeGreaterThan(d * 0.999);
      expect(dist).toBeLessThan(d * 4.001);
    }
  }
}

describe('offsetOutline on a closed shape', () => {
  const square = poly(rect(0, 0, 4, 4));

  it('grows a square into a square, its corners points', () => {
    const made = outside(square, 1)!;
    expectOffset(made, square, 1);
    expect(made).toHaveLength(4);
    expect(made.every((s) => s.kind === 'line')).toBe(true);
    expect(total(made)).toBeCloseTo(36, 5);
  });

  it('shrinks it, and is nothing once the middle is passed', () => {
    const made = inside(square, 1)!;
    expectOffset(made, square, 1);
    expect(made).toHaveLength(4);
    expect(total(made)).toBeCloseTo(4, 5);
    expect(inside(square, 1.999)).not.toBeNull();
    expect(inside(square, 2)).toBeNull();
    expect(inside(square, 3)).toBeNull();
  });

  it('does not care which way the shape was drawn', () => {
    const back = poly([...rect(0, 0, 4, 4)].reverse());
    expect(total(outside(back, 1))).toBeCloseTo(36, 5);
    expect(total(inside(back, 1))).toBeCloseTo(4, 5);
  });

  it('keeps a circle a circle, of true arcs', () => {
    const circle = computeCircleSegments(2, 2, 8, 8);
    const out = outside(circle, 1)!;
    const into = inside(circle, 1)!;
    for (const s of out) { expect(s.kind).toBe('arc'); expect(arcRadius(s as never)).toBeCloseTo(4, 6); }
    for (const s of into) { expect(s.kind).toBe('arc'); expect(arcRadius(s as never)).toBeCloseTo(2, 6); }
    expect(total(out)).toBeCloseTo(Math.PI * 16, 4);
    expect(total(into)).toBeCloseTo(Math.PI * 4, 4);
    expect(inside(circle, 3)).toBeNull();
  });

  it('splits in two where a waist closes', () => {
    // Two rooms with a passage one cell wide between them.
    const rooms = poly([[0, 0], [4, 0], [4, 1.5], [6, 1.5], [6, 0], [10, 0], [10, 4], [6, 4], [6, 2.5], [4, 2.5], [4, 4], [0, 4]]);
    expectOffset(inside(rooms, 0.4), rooms, 0.4);
    expect(loopsOf(inside(rooms, 0.4))).toHaveLength(1);
    const two = inside(rooms, 0.8);
    expectOffset(two, rooms, 0.8);
    expect(loopsOf(two)).toHaveLength(2);
    // Each a room's middle, and a little of the way into the passage.
    expect(total(two)).toBeGreaterThan(2 * 2.4 * 2.4);
    expect(total(two)).toBeLessThan(12);
  });

  it('fills a notch the outside closes over', () => {
    const notch = poly([[0, 0], [4, 0], [4, 4], [6, 4], [6, 0], [10, 0], [10, 8], [0, 8]]);
    const near = outside(notch, 0.5);
    expectOffset(near, notch, 0.5);
    const far = outside(notch, 1.5);
    expectOffset(far, notch, 1.5);
    expect(loopsOf(far)).toHaveLength(1);
  });

  it('moves a hole the other way to the edge round it', () => {
    const ring = [...poly(rect(0, 0, 10, 10)), ...poly([...rect(3, 3, 4, 4)].reverse())];
    const out = outside(ring, 1);
    expectOffset(out, ring, 1);
    expect(areas(out).map(Math.round).sort((a, b) => a - b)).toEqual([-4, 144]);
    const into = inside(ring, 1);
    expectOffset(into, ring, 1);
    expect(areas(into).map(Math.round).sort((a, b) => a - b)).toEqual([-36, 64]);
    // The hole is gone before the edge is.
    expect(loopsOf(outside(ring, 2.5))).toHaveLength(1);
  });

  it('keeps a corner round past the mitre limit', () => {
    const spike = poly([[0, 0], [10, 0.4], [0, 0.8]]);
    const made = outside(spike, 1)!;
    expectOffset(made, spike, 1);
    expect(made.some((s) => s.kind === 'arc')).toBe(true);
  });

  it('keeps a slight bend round: a ring of a pencil line is as smooth as the line', () => {
    const around = (n: number) => poly(Array.from({ length: n }, (_, i): P => (
      [4 * Math.cos((i * 2 * Math.PI) / n), 4 * Math.sin((i * 2 * Math.PI) / n)])));
    const drawn = around(36);
    const made = outside(drawn, 4)!;
    expectOffset(made, drawn, 4);
    expect(made.filter((s) => s.kind === 'arc')).toHaveLength(36);
    for (const s of made) expect(Math.hypot(...piecePointAt(s, 0.5))).toBeLessThan(8.001);
    // …its tight curves too, where the line turns further at each joint:
    // a hairpin of four joints of 45 degrees, between two long gentle runs.
    const down = Array.from({ length: 12 }, (_, i): P => [0.05 * i * Math.sin(i), -6 + i / 2]);
    const hairpin = poly([...down, [0, 0], [0.2, 0.48], [0.68, 0.68], [1.16, 0.48], [1.36, 0], ...[...down].reverse().map(([x, y]): P => [x + 1.36, y])], false);
    const sharp = outside(hairpin, 3)!.filter((s) => s.kind === 'line' && Math.min(s.start[1], s.end[1]) > 1);
    expect(sharp.filter((s) => segLength(s) > 0.6)).toHaveLength(0);
    // A twelve-sided shape is a shape with corners.
    expect(outside(around(12), 4)!.every((s) => s.kind === 'line')).toBe(true);
  });

  it('takes the edge of what a shape that crosses itself fills', () => {
    const star = poly([0, 2, 4, 1, 3].map((k): P => {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / 5;
      return [5 * Math.cos(a), 5 * Math.sin(a)];
    }));
    const into = inside(star, 0.3)!;
    expect(loopsOf(into)).toHaveLength(1);
    // Nothing is laid along the lines that cross its middle.
    expect(into.every((s) => Math.hypot(...piecePointAt(s, 0.5)) > 1.2)).toBe(true);
    expect(loopsOf(outside(star, 0.3))).toHaveLength(1);
  });
});

describe('offsetOutline on an open path', () => {
  it('surrounds a line, round at its ends', () => {
    const line = poly([[0, 0], [10, 0]], false);
    const made = outside(line, 1)!;
    expectOffset(made, line, 1);
    expect(total(made)).toBeCloseTo(20 + Math.PI, 5);
    expect(inside(line, 1)).toBeNull();
  });

  it('surrounds an arc, also past its own radius', () => {
    const arc: PathSegment[] = [{ kind: 'arc', start: [2, 0], end: [0, 2], center: [0, 0] }];
    for (const d of [0.5, 1.9, 2, 2.5, 6]) expectOffset(outside(arc, d), arc, d);
  });

  it('points the outside of a bend and squares its inside', () => {
    const bend = poly([[0, 0], [6, 0], [6, 6]], false);
    const made = outside(bend, 1)!;
    expectOffset(made, bend, 1);
    expect(made.filter((s) => s.kind === 'line')).toHaveLength(4);
  });

  it('keeps the hole in a line that loops back over itself, until it closes', () => {
    const loop = poly([[0, 0], [8, 0], [8, 6], [4, 6], [4, -3]], false);
    const near = outside(loop, 0.5);
    expectOffset(near, loop, 0.5);
    expect(areas(near).filter((a) => a < 0)).toHaveLength(1);
    expect(areas(outside(loop, 2.5)).filter((a) => a < 0)).toHaveLength(0);
  });

  it('turns round the tip of a line that doubles back', () => {
    const back = poly([[0, 0], [6, 0], [2, 0]], false);
    const made = outside(back, 1);
    expectOffset(made, back, 1);
    expect(total(made)).toBeCloseTo(12 + Math.PI, 4);
  });
});

describe('offsetOutline on what a hand draws', () => {
  // A seeded wander, as a pencil's stroke is stored: many short segments.
  const wander = (n: number, seed: number): P[] => {
    let s = seed;
    const rand = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const pts: P[] = [[0, 0]];
    let a = 0;
    for (let i = 0; i < n; i++) {
      a += (rand() - 0.5) * 1.2;
      const [x, y] = pts[pts.length - 1];
      pts.push([x + 0.3 * Math.cos(a), y + 0.3 * Math.sin(a)]);
    }
    return pts;
  };

  it('closes every ring of a run, near and far, open and closed', () => {
    for (let seed = 1; seed <= 12; seed++) {
      for (const closed of [false, true]) {
        const path = poly(wander(60, seed), closed);
        const source = offsetSource(path);
        for (const d of [0.1, 0.25, 0.5, 1, 2, 5]) {
          const made = offsetOutline(source, d, 'outside');
          expectOffset(made, source.all.flat(), d);
        }
      }
    }
  });

  it('never lays an inside ring outside, or past the one before', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const source = offsetSource(poly(wander(40, seed)));
      let last = Math.abs(total(source.filled.flat()));
      for (let i = 1; i <= 24; i++) {
        const made = offsetOutline(source, i * 0.1, 'inside');
        if (!made) break;
        expectOffset(made, source.filled.flat(), i * 0.1);
        expect(total(made)).toBeLessThan(last);
        last = total(made);
      }
    }
  });

  it('leaves nothing shorter than it can be drawn', () => {
    const made = outside(poly(wander(60, 3), false), 0.5)!;
    expect(made.every((s) => segLength(s) > 0)).toBe(true);
  });
});

describe('what has no offset', () => {
  it('is an empty path, a point, and a distance of nothing', () => {
    expect(outside([], 1)).toBeNull();
    expect(outside([{ kind: 'line', start: [1, 1], end: [1, 1] }], 1)).toBeNull();
    expect(outside(poly(rect(0, 0, 4, 4)), 0)).toBeNull();
    expect(outside(poly(rect(0, 0, 4, 4)), Number.NaN)).toBeNull();
  });
});
