import {
  chainSegmentsLoops, closedSegmentLoops, isClosedPath, reverseSegment, segmentChains,
} from '../compositionArcMath';
import { mulberry32 } from '../seededRandom';
import type { PathSegment } from '../types';

// The greedy walk of a bag of segments (compositionArcMath's
// `walkSegmentBag`, behind chainSegmentsLoops, closedSegmentLoops,
// segmentChains and isClosedPath's slow path), DrawBots report 6d8c6bad:
// it skips the segments it has taken instead of looking past them at every
// step, stops at the first open chain where that settles the answer, and
// builds no chains for isClosedPath. Every answer is the one the walk gave
// before, and the walk as it stood is copied here as the rule.

type Pt = readonly [number, number];
const meet = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) <= 1e-6 && Math.abs(a[1] - b[1]) <= 1e-6;

/** The bag walk as it stood before the report: the rule. */
function ruleBag(segments: readonly PathSegment[]): { loops: PathSegment[][]; open: PathSegment[][] } {
  const n = segments.length;
  const loops: PathSegment[][] = [];
  const open: PathSegment[][] = [];
  if (n === 0) return { loops, open };
  const used = new Array<boolean>(n).fill(false);
  for (let s = 0; s < n; s++) {
    if (used[s]) continue;
    const loop: PathSegment[] = [{ ...segments[s] } as PathSegment];
    used[s] = true;
    let progressed = true;
    while (progressed) {
      const head = loop[0].start;
      const tail = loop[loop.length - 1].end;
      if (loop.length > 1 && meet(head, tail)) break;
      progressed = false;
      for (let i = 0; i < n; i++) {
        if (used[i]) continue;
        const seg = segments[i];
        if (meet(tail, seg.start)) loop.push({ ...seg } as PathSegment);
        else if (meet(tail, seg.end)) loop.push(reverseSegment(seg));
        else if (meet(head, seg.end)) loop.unshift({ ...seg } as PathSegment);
        else if (meet(head, seg.start)) loop.unshift(reverseSegment(seg));
        else continue;
        used[i] = true;
        progressed = true;
        break;
      }
    }
    if (loop.length > 1 && meet(loop[0].start, loop[loop.length - 1].end)) loops.push(loop);
    else open.push(loop);
  }
  return { loops, open };
}

function ruleLoops(segments: readonly PathSegment[]): PathSegment[][] | null {
  if (segments.length === 0) return null;
  const { loops, open } = ruleBag(segments);
  if (open.length > 0) return null;
  return loops.length > 0 ? loops : null;
}

function ruleIsClosedPath(segments: readonly PathSegment[]): boolean {
  const n = segments.length;
  if (n === 0) return false;
  let sequential = true;
  for (let i = 0; i < n; i++) {
    const [ex, ey] = segments[i].end;
    const [sx, sy] = segments[(i + 1) % n].start;
    if (Math.abs(ex - sx) > 1e-6 || Math.abs(ey - sy) > 1e-6) { sequential = false; break; }
  }
  return sequential || ruleLoops(segments) !== null;
}

/** Bit for bit, NaN and -0 included. */
function key(v: unknown): string {
  if (v === null) return 'null';
  if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v);
  if (typeof v === 'boolean' || typeof v === 'string') return String(v);
  if (Array.isArray(v)) return `[${v.map(key).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${k}:${key(o[k])}`).join(',')}}`;
}

function expectAsTheRule(segs: readonly PathSegment[]): void {
  const before = key(segs);
  expect(isClosedPath(segs)).toBe(ruleIsClosedPath(segs));
  expect(key(chainSegmentsLoops(segs))).toBe(key(ruleLoops(segs)));
  const { loops, open } = ruleBag(segs);
  expect(key(closedSegmentLoops(segs))).toBe(key(loops));
  expect(key(segmentChains(segs))).toBe(key([...loops, ...open]));
  // Nothing asked of a bag changes it.
  expect(key(segs)).toBe(before);
}

const line = (start: Pt, end: Pt): PathSegment => ({ kind: 'line', start: [start[0], start[1]], end: [end[0], end[1]] });

/** An open line of `n` segments, a zigzag along x from (x0, y0). */
function zigzag(n: number, x0: number, y0: number): PathSegment[] {
  const out: PathSegment[] = [];
  for (let i = 0; i < n; i++) out.push(line([x0 + i, y0 + (i % 2)], [x0 + i + 1, y0 + ((i + 1) % 2)]));
  return out;
}

/** A closed ring of `k` segments in order. */
function ring(cx: number, cy: number, r: number, k: number): PathSegment[] {
  const pts: Pt[] = [];
  for (let i = 0; i < k; i++) pts.push([cx + r * Math.cos((i * 2 * Math.PI) / k), cy + r * Math.sin((i * 2 * Math.PI) / k)]);
  return pts.map((p, i) => line(p, pts[(i + 1) % k]));
}

describe('the bag walk answers as it always did', () => {
  it('over random bags: in order or shuffled, ends turned, on a grid, inside the tolerance, NaN and the infinities', () => {
    const rnd = mulberry32(0x6d8c6bad);
    const ri = (n: number) => Math.floor(rnd() * n);
    const SPECIAL = [NaN, Infinity, -Infinity, 0, -0, 1e-6, -1e-6, 5e-7, 2e-6];
    const coord = (mode: number): number => {
      if (mode === 0) return ri(5); // a grid: lines meet at shared vertices
      if (mode === 1) return ri(4) * 1e-6 + (rnd() < 0.3 ? 5e-7 : 0); // ends a tolerance apart
      if (mode === 2) return rnd() < 0.2 ? SPECIAL[ri(SPECIAL.length)] : ri(3);
      return rnd() * 10;
    };
    const point = (mode: number): [number, number] => [coord(mode), coord(mode)];
    const piece = (a: [number, number], b: [number, number], mode: number): PathSegment => (rnd() < 0.25
      ? { kind: 'arc', start: a, end: b, center: point(mode === 2 ? 2 : 3) }
      : { kind: 'line', start: a, end: b });
    let closedSeen = 0;
    for (let c = 0; c < 4000; c++) {
      const mode = ri(4);
      let segs: PathSegment[] = [];
      for (let part = 1 + ri(4); part > 0; part--) {
        const k = ri(12);
        const pts = Array.from({ length: k + 1 }, () => point(mode));
        const chain: PathSegment[] = [];
        for (let i = 0; i < k; i++) {
          const a: [number, number] = mode === 1 && rnd() < 0.5
            ? [pts[i][0] + (rnd() - 0.5) * 3e-6, pts[i][1] + (rnd() - 0.5) * 3e-6]
            : pts[i];
          chain.push(piece(a, pts[i + 1], mode));
        }
        if (chain.length > 0 && rnd() < 0.5) chain.push(piece(chain[chain.length - 1].end, chain[0].start, mode));
        if (chain.length > 0 && rnd() < 0.15) chain.push(chain[ri(chain.length)]);
        if (rnd() < 0.1) { const p = point(mode); chain.push(piece(p, p, mode)); }
        segs = segs.concat(chain);
      }
      const order = rnd();
      if (order < 0.3) {
        for (let i = segs.length - 1; i > 0; i--) { const j = ri(i + 1); [segs[i], segs[j]] = [segs[j], segs[i]]; }
      } else if (order > 0.6) {
        segs = segs.map((s) => (rnd() < 0.4 ? reverseSegment(s) : s));
      }
      if (ruleIsClosedPath(segs)) closedSeen++;
      expectAsTheRule(segs);
    }
    // The cases reach both answers.
    expect(closedSeen).toBeGreaterThan(200);
    expect(closedSeen).toBeLessThan(3800);
  });

  it('over the long paths a run and the tools leave', () => {
    const rnd = mulberry32(36);
    const shuffled = (segs: PathSegment[]) => {
      const a = segs.slice();
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      return a;
    };
    // A trail, open.
    expectAsTheRule(zigzag(2000, 0, 0));
    // A run's trails merged into one node: lines one after another.
    expectAsTheRule(Array.from({ length: 10 }, (_, k) => zigzag(200, 0, k * 10)).flat());
    // …lines that meet: each begins on the one before two segments short
    // of its end and runs over those two again.
    expectAsTheRule(Array.from({ length: 6 }, (_, k) => zigzag(100, k * 98, 0)).flat());
    // A union's outline and its holes, in order and a hole turned.
    expectAsTheRule([...ring(0, 0, 50, 600), ...ring(10, 0, 5, 100), ...ring(-10, 0, 5, 100)]);
    expectAsTheRule([...ring(0, 0, 50, 600), ...ring(10, 0, 5, 100).map(reverseSegment).reverse()]);
    // A closed ring and an open line in one bag, either way round.
    expectAsTheRule([...ring(0, 0, 50, 300), ...zigzag(300, 100, 0)]);
    expectAsTheRule([...zigzag(300, 100, 0), ...ring(0, 0, 50, 300)]);
    // A join's bag: in no order, ends turned.
    expectAsTheRule(shuffled(ring(0, 0, 50, 300)).map((s) => (rnd() < 0.5 ? reverseSegment(s) : s)));
    expectAsTheRule(shuffled(zigzag(300, 0, 0)));
  });

  it('a path in order whose two ends miss each other can still close, through the tolerance', () => {
    // Its ends are 2e-6 apart, past the tolerance, so it is not closed in
    // order; but its middle vertex is 1e-6 from each, and the walk closes
    // the first two segments there and the last two from there. The answer
    // has always been yes: a shortcut that took "in order, and open at the
    // wrap" for an open line would answer no.
    const segs: PathSegment[] = [
      line([0, 0], [1, 0]),
      line([1, 0], [1e-6, 0]),
      line([1e-6, 0], [1, 1]),
      line([1, 1], [2e-6, 0]),
    ];
    expect(isClosedPath(segs)).toBe(true);
    expect(chainSegmentsLoops(segs)?.length).toBe(2);
    expectAsTheRule(segs);
  });
});

describe('what the walk costs', () => {
  /** The segments with every read of an end counted. */
  function counted(segs: readonly PathSegment[]): { segs: PathSegment[]; reads: () => number } {
    let reads = 0;
    const out = segs.map((s) => {
      const o = { kind: s.kind } as PathSegment;
      Object.defineProperty(o, 'start', { get: () => { reads++; return s.start; }, enumerable: true });
      Object.defineProperty(o, 'end', { get: () => { reads++; return s.end; }, enumerable: true });
      if (s.kind === 'arc') (o as { center: Pt }).center = s.center;
      return o;
    });
    return { segs: out, reads: () => reads };
  }

  it('isClosedPath reads an open line twice a segment in order and twice in the walk, and copies none of it', () => {
    // An outline row asks this of every line on the page, a run's trail of
    // thousands of segments among them. Copying each segment into a chain,
    // as the walk did, read every one a fifth time.
    const n = 12_000;
    const { segs, reads } = counted(zigzag(n, 0, 0));
    expect(isClosedPath(segs)).toBe(false);
    expect(reads()).toBeLessThanOrEqual(4 * n);
  });

  it('stops at the first open chain: a run\'s merged trails are not walked line by line', () => {
    // Forty lines of 300, one after another, as Stop merges a run's trail
    // nodes: the first line is open, and that is the answer. Walking every
    // line, the bag was looked through for each line's ends forty times,
    // some 81 reads a segment.
    const n = 12_000;
    const merged = Array.from({ length: 40 }, (_, k) => zigzag(300, 0, k * 10)).flat();
    const asked = counted(merged);
    expect(isClosedPath(asked.segs)).toBe(false);
    expect(asked.reads()).toBeLessThanOrEqual(4 * n);
    const loops = counted(merged);
    expect(chainSegmentsLoops(loops.segs)).toBeNull();
    expect(loops.reads()).toBeLessThanOrEqual(4 * n);
    // What wants every chain still gets every chain.
    expect(segmentChains(merged)).toHaveLength(40);
    expect(closedSegmentLoops(merged)).toEqual([]);
  });
});
