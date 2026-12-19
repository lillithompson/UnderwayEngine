/**
 * Offset a path: the outline that stands a fixed distance off it, outside or
 * inside (the Offset page). A closed shape gives the same shape grown or
 * shrunk by the distance, its holes moving the other way; an open line or
 * curve gives the closed outline that surrounds it, round at its two ends.
 *
 * How. The outline at distance d is every point exactly d from the source
 * and no nearer to any of it. So each segment is laid off to both sides, an
 * arc of radius d is put round every corner and loose end, all of them are
 * split where they cross, and a piece is kept where its middle really is d
 * from the WHOLE source. What is left chains into loops. A notch that closes
 * up, an inside that splits in two or is gone altogether, and a line that
 * comes back on itself all fall out of that one test.
 *
 * Arcs stay arcs: the offset of a circle is a circle, not a polygon.
 *
 * Corners are mitred, as Illustrator's and Figma's are, up to a limit past
 * which they stay round, as a slight bend does. The cost is the square of the segment count, with
 * boxes to reject most pairs.
 */

import { PathSegment } from './types';
import {
  arcAngles, arcMotionAt, arcRadius, computeSignedArea, piecePointAt, reverseSegment,
  segLength, segmentChains,
} from './compositionArcMath';
import { arcBoundingBox } from './compositionArcHitTest';
import { pointToArcSegmentDistSq, pointToLineSegmentDistSq } from './compositionPathHitTest';
import {
  buildEdges, chainBoundaryLoops, intersectPair, postProcess, properCrossings, unionRegionContours, VertexPool,
  windingAtPoint, type DirectedEdge,
} from './outlineUnion';
import { clonePathSegment } from './pathSegmentUtils';

type Vec = [number, number];

export type OffsetSide = 'outside' | 'inside';

/** How far past its corner a mitre may reach, in offset distances: Illustrator's default limit. */
export const OFFSET_MITER_LIMIT = 4;

/**
 * The least turn that is a corner, just under a twelve-sided shape's: a
 * slighter one is a bend, and stays round. A pencil line is a run of short
 * lines that mostly bend, and mitring them would square off a ring of it, so
 * on a path of more bends than corners a corner is a sharper turn than its
 * tight curves come to.
 */
const CORNER_TURN = (29 * Math.PI) / 180;
const DRAWN_CORNER_TURN = (65 * Math.PI) / 180;

/** Two lengths this close are one, in cells. */
const NEAR = 1e-5;
/**
 * How much nearer the source than the offset distance a kept piece may
 * stand, in the order tried. A true piece is off by rounding alone, and at
 * a slight bend a false one by a few millionths, so the first is tight; the
 * others are for an outline whose ends were moved to meet.
 */
const SLACKS = [1e-7, 1e-6, NEAR];
/** Two ends this close are one point: the tolerance the chaining uses. */
const JOINED = 1e-6;
/** The longest arc a piece may be, so a sweep never reads as the other way round. */
const PIECE_SWEEP = (2 * Math.PI) / 3;

/** A path made ready to be offset, at any distance and to either side. */
export interface OffsetSource {
  /** Every segment the distance is measured from, for an outside offset. */
  readonly all: readonly PathSegment[][];
  /** The boundary of what the path encloses: its loops, crossings resolved. Empty for an open path. */
  readonly filled: readonly PathSegment[][];
}

const isLoop = (chain: readonly PathSegment[]): boolean => {
  const a = chain[0].start;
  const b = chain[chain.length - 1].end;
  return Math.hypot(a[0] - b[0], a[1] - b[1]) <= JOINED;
};

/** Read a path's segments (in world cells, as drawn) into what {@link offsetOutline} works from. */
export function offsetSource(segments: readonly PathSegment[]): OffsetSource {
  const chains = segmentChains(segments.filter((s) => segLength(s) > JOINED).map(clonePathSegment));
  const loops = chains.filter(isLoop);
  // Where loops overlap or cross themselves, only the edge of what they
  // fill is the shape's edge.
  const filled = loops.length > 0 ? segmentChains(unionRegionContours(loops.flat())).filter(isLoop) : [];
  return { filled, all: [...filled, ...chains.filter((c) => !isLoop(c))] };
}

/** An arc of `sweep` (positive: clockwise on screen) from angle `a0`, in pieces no longer than {@link PIECE_SWEEP}. */
function pushArc(out: PathSegment[], center: Vec, radius: number, a0: number, sweep: number): void {
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / PIECE_SWEEP));
  const at = (k: number): Vec => {
    const a = a0 + (sweep * k) / n;
    return [center[0] + radius * Math.cos(a), center[1] + radius * Math.sin(a)];
  };
  for (let k = 0; k < n; k++) out.push({ kind: 'arc', start: at(k), end: at(k + 1), center: [center[0], center[1]] });
}

/** Unit direction of travel at a segment's start (f = 0) or end (f = 1). */
function travel(seg: PathSegment, f: 0 | 1): Vec {
  if (seg.kind === 'arc') return arcMotionAt(seg, f);
  const len = segLength(seg) || 1;
  return [(seg.end[0] - seg.start[0]) / len, (seg.end[1] - seg.start[1]) / len];
}

const keyOf = (p: readonly [number, number]): string => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)}`;

/**
 * Everything that could be part of the outline at distance `d`, each piece
 * directed with the source on its RIGHT. `corners` gathers the points of its
 * corners, for the mitres; a bend's or a loose end's are not among them.
 */
function candidates(chains: readonly (readonly PathSegment[])[], d: number, corners: Set<string>): PathSegment[] {
  const out: PathSegment[] = [];
  for (const chain of chains) {
    const loop = isLoop(chain);
    // How far short of a corner each side's copy of a line stops. On the
    // inside of a turn the two copies cross: cut there, at the one point,
    // they leave no slivers past it, which on a smooth curve are too thin
    // to tell from the outline.
    const short = chain.map(() => ({ start: [0, 0], end: [0, 0] }));
    const turns = chain.slice(0, loop ? undefined : -1).map((seg, i) => {
      const a = travel(seg, 1);
      const b = travel(chain[(i + 1) % chain.length], 0);
      return { a, b, turn: Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) };
    });
    const bends = turns.filter(({ turn }) => Math.abs(turn) < CORNER_TURN).length;
    const corner = bends * 2 > turns.length ? DRAWN_CORNER_TURN : CORNER_TURN;
    turns.forEach(({ a, b, turn }, i) => {
      const next = (i + 1) % chain.length;
      if (Math.abs(turn) < 1e-9) return;
      const at: Vec = [chain[i].end[0], chain[i].end[1]];
      const inner = turn > 0 ? 1 : 0; // the right (1) of a right turn
      const cut = d * Math.tan(Math.abs(turn) / 2);
      if (chain[i].kind === 'line' && chain[next].kind === 'line'
        && cut < Math.min(segLength(chain[i]), segLength(chain[next])) / 2) {
        short[i].end[inner] = cut;
        short[next].start[inner] = cut;
      }
      // The gap on the outside, closed by an arc.
      pushArc(out, at, d, turn > 0 ? Math.atan2(-a[0], a[1]) : Math.atan2(b[0], -b[1]), Math.abs(turn));
      if (Math.abs(turn) >= corner) corners.add(keyOf(at));
    });
    chain.forEach((seg, i) => {
      if (seg.kind === 'line') {
        const [tx, ty] = travel(seg, 0);
        const lay = (side: 0 | 1): [Vec, Vec] => {
          const off = side === 0 ? d : -d; // left of travel is (ty, -tx), y down
          const s = short[i].start[side];
          const e = short[i].end[side];
          return [
            [seg.start[0] + ty * off + tx * s, seg.start[1] - tx * off + ty * s],
            [seg.end[0] + ty * off - tx * e, seg.end[1] - tx * off - ty * e],
          ];
        };
        const [ls, le] = lay(0);
        const [rs, re] = lay(1);
        out.push({ kind: 'line', start: ls, end: le }, { kind: 'line', start: re, end: rs });
        return;
      }
      const { a0, da } = arcAngles(seg);
      const r = arcRadius(seg);
      const center: Vec = [seg.center[0], seg.center[1]];
      // Outside the circle the source is toward the centre, and inside it away.
      pushArc(out, center, r + d, da >= 0 ? a0 : a0 + da, Math.abs(da));
      if (r - d > JOINED) pushArc(out, center, r - d, da >= 0 ? a0 + da : a0, -Math.abs(da));
    });
    if (!loop) {
      const head = travel(chain[0], 0);
      const tail = travel(chain[chain.length - 1], 1);
      const start = chain[0].start;
      const end = chain[chain.length - 1].end;
      pushArc(out, [end[0], end[1]], d, Math.atan2(-tail[0], tail[1]), Math.PI);
      pushArc(out, [start[0], start[1]], d, Math.atan2(head[0], -head[1]), Math.PI);
      corners.delete(keyOf(start));
      corners.delete(keyOf(end));
    }
  }
  return out;
}

type Box = NonNullable<ReturnType<typeof arcBoundingBox>>;

const boxOf = (seg: PathSegment): Box => arcBoundingBox([seg])!;

/** Where each segment is crossed by the others, as fractions along it. */
function crossings(segs: readonly PathSegment[]): number[][] {
  const splits: number[][] = segs.map(() => []);
  const boxes = segs.map(boxOf);
  const order = segs.map((_, i) => i).sort((a, b) => boxes[a].minX - boxes[b].minX);
  for (let n = 0; n < order.length; n++) {
    const i = order[n];
    const a = boxes[i];
    for (let m = n + 1; m < order.length; m++) {
      const j = order[m];
      const b = boxes[j];
      if (b.minX > a.maxX + NEAR) break;
      if (b.minY > a.maxY + NEAR || b.maxY < a.minY - NEAR) continue;
      intersectPair(segs[i], segs[j], (fi, fj) => {
        splits[i].push(fi);
        splits[j].push(fj);
      });
    }
  }
  return splits;
}

/** Is `p` at least `reach` from every one of these segments? */
function clearOf(p: Vec, source: readonly PathSegment[], boxes: readonly Box[], reach: number): boolean {
  if (reach <= 0) return true;
  const reachSq = reach * reach;
  for (let i = 0; i < source.length; i++) {
    const b = boxes[i];
    if (p[0] < b.minX - reach || p[0] > b.maxX + reach || p[1] < b.minY - reach || p[1] > b.maxY + reach) continue;
    const s = source[i];
    const distSq = s.kind === 'arc'
      ? pointToArcSegmentDistSq(p[0], p[1], s)
      : pointToLineSegmentDistSq(p[0], p[1], s.start[0], s.start[1], s.end[0], s.end[1]);
    if (distSq < reachSq) return false;
  }
  return true;
}

/**
 * The boundary pieces, less any that leads nowhere. Two segments that meet
 * at almost no angle leave a sliver past their crossing that is d from the
 * source to within the tolerance; it has a loose end, and the loop does not.
 */
function withoutDeadEnds(edges: readonly DirectedEdge[]): DirectedEdge[] {
  let left = [...edges];
  for (;;) {
    const from = new Set(left.map((e) => e.from));
    const to = new Set(left.map((e) => e.to));
    const kept = left.filter((e) => from.has(e.to) && to.has(e.from));
    if (kept.length === left.length) return kept;
    left = kept;
  }
}

/** One edge for each place two pieces lie along each other, and none where they run opposite ways: there the source is on both sides. */
function withoutDoubles(edges: readonly DirectedEdge[]): DirectedEdge[] {
  const lanes = new Map<string, { edge: DirectedEdge; mid: Vec; both: boolean }[]>();
  for (const e of edges) {
    const key = e.from < e.to ? `${e.from}-${e.to}` : `${e.to}-${e.from}`;
    const mid = piecePointAt(e.edge.seg, 0.5);
    const lane = lanes.get(key) ?? [];
    const twin = lane.find((l) => Math.hypot(l.mid[0] - mid[0], l.mid[1] - mid[1]) < NEAR * 10);
    if (twin) twin.both = twin.both || twin.edge.from !== e.from;
    else lane.push({ edge: e, mid, both: false });
    lanes.set(key, lane);
  }
  return [...lanes.values()].flat().filter((l) => !l.both).map((l) => l.edge);
}

/** The outline's loops at exactly `d`, round at every corner, the source on the right. Null where the pieces do not close. */
function roundLoops(
  source: OffsetSource, d: number, side: OffsetSide, slack: number, corners: Set<string>,
): PathSegment[][] | null {
  const chains = side === 'inside' ? source.filled : source.all;
  const measured = chains.flat();
  const boxes = measured.map(boxOf);
  const fill = source.filled.flat();
  // No point of a piece is further from its middle than half its length, so
  // one whose middle is that much too near the source is too near all along.
  // On a long pencil stroke this drops nearly everything before the splits.
  const pieces = candidates(chains, d, corners)
    .filter((s) => clearOf(piecePointAt(s, 0.5), measured, boxes, d - slack - segLength(s) / 2));
  const pool = new VertexPool();
  const kept: DirectedEdge[] = [];
  for (const edge of buildEdges(pieces, crossings(pieces), pool)) {
    const mid = piecePointAt(edge.seg, 0.5);
    if (!clearOf(mid, measured, boxes, d - slack)) continue;
    if (fill.length > 0 && (windingAtPoint(fill, mid[0], mid[1]) !== 0) !== (side === 'inside')) continue;
    kept.push({ edge, reversed: false, from: edge.from, to: edge.to, used: false });
  }
  const boundary = withoutDeadEnds(withoutDoubles(kept));
  return boundary.length === 0 ? [] : chainBoundaryLoops(boundary);
}

/**
 * The corner arcs of a loop drawn out to points. An arc is a corner's when
 * it turns about a corner of the source at radius `d` and the loop runs
 * smoothly through both its ends; one cut short by another piece is not.
 * `clash` refuses a point that would reach across some other part of the
 * outline.
 */
function mitred(
  loop: readonly PathSegment[], d: number, corners: ReadonlySet<string>,
  clash: (a: PathSegment, b: PathSegment, own: ReadonlySet<PathSegment>) => boolean,
): PathSegment[] {
  const turnsAbout = (s: PathSegment): string | null => (
    s.kind === 'arc' && Math.abs(arcRadius(s) - d) < NEAR && corners.has(keyOf(s.center)) ? keyOf(s.center) : null
  );
  // Start the walk where no corner arc is cut in two.
  const n = loop.length;
  let first = 0;
  while (first < n && turnsAbout(loop[first]) !== null
    && turnsAbout(loop[first]) === turnsAbout(loop[(first + n - 1) % n])) first++;
  if (first === n) return [...loop];
  const walk = [...loop.slice(first), ...loop.slice(0, first)];
  const out: PathSegment[] = [];
  const smooth = (a: Vec, b: Vec): boolean => a[0] * b[0] + a[1] * b[1] > 1 - 1e-5;
  for (let i = 0; i < n;) {
    const about = turnsAbout(walk[i]);
    if (about === null) { out.push(walk[i++]); continue; }
    let j = i;
    let sweep = 0;
    while (j < n && turnsAbout(walk[j]) === about) sweep += Math.abs(arcAngles(walk[j++] as never).da);
    const run = walk.slice(i, j);
    const before = walk[(i + n - 1) % n];
    const after = walk[j % n];
    const a = travel(run[0], 0);
    const b = travel(run[run.length - 1], 1);
    const start = run[0].start;
    const end = run[run.length - 1].end;
    const reach = d * Math.tan(sweep / 2);
    const tip: Vec = [start[0] + a[0] * reach, start[1] + a[1] * reach];
    const lineIn: PathSegment = { kind: 'line', start: [start[0], start[1]], end: [tip[0], tip[1]] };
    const lineOut: PathSegment = { kind: 'line', start: [tip[0], tip[1]], end: [end[0], end[1]] };
    const points = sweep < Math.PI && 1 / Math.cos(sweep / 2) <= OFFSET_MITER_LIMIT
      && smooth(travel(before, 1), a) && smooth(b, travel(after, 0))
      && !clash(lineIn, lineOut, new Set([...run, before, after]));
    if (points) out.push(lineIn, lineOut); else out.push(...run);
    i = j;
  }
  return out;
}

/**
 * The outline `distance` cells off a path, as loops end to end in one list:
 * what is filled turns clockwise and its holes the other way, so a nonzero
 * fill paints it. Null when there is none: an inside past the middle of the
 * shape, or the inside of an open path.
 */
export function offsetOutline(source: OffsetSource, distance: number, side: OffsetSide): PathSegment[] | null {
  if (!(distance > NEAR)) return null;
  if ((side === 'inside' ? source.filled : source.all).length === 0) return null;
  // Where the outline only just touches itself, rounding can leave a loop
  // open whatever the slack. A distance a hair further has no such touch.
  for (const [d, slack] of [...SLACKS.map((s) => [distance, s]), [distance * 1.0002, SLACKS[0]], [distance * 1.001, SLACKS[1]]]) {
    const corners = new Set<string>();
    const loops = roundLoops(source, d, side, slack, corners);
    if (!loops) continue;
    const all = loops.flat();
    const boxes = all.map(boxOf);
    const clash = (a: PathSegment, b: PathSegment, own: ReadonlySet<PathSegment>): boolean => {
      const p = boxOf(a);
      const q = boxOf(b);
      const x0 = Math.min(p.minX, q.minX), y0 = Math.min(p.minY, q.minY), x1 = Math.max(p.maxX, q.maxX), y1 = Math.max(p.maxY, q.maxY);
      return all.some((s, i) => {
        const o = boxes[i];
        if (o.minX > x1 || o.maxX < x0 || o.minY > y1 || o.maxY < y0 || own.has(s)) return false;
        return properCrossings(a, s) > 0 || properCrossings(b, s) > 0;
      });
    };
    const finished = loops
      .map((loop) => mitred(loop, d, corners, clash))
      .map((loop) => postProcess(loop.map(clonePathSegment)))
      .map((loop) => (side === 'inside' ? loop.map(reverseSegment).reverse() : loop))
      .map((loop) => ({ loop, area: computeSignedArea(loop) }))
      .filter((l) => Math.abs(l.area) > 1e-6)
      .sort((a, b) => b.area - a.area);
    if (finished.length === 0) return null;
    return finished.flatMap((l) => l.loop);
  }
  return null;
}
