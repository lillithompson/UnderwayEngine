import { PathSegment, SVGObject } from './types';

const INV_SQRT2 = 1 / Math.SQRT2;

/**
 * Does this segment chain lie on ONE circle — every piece an arc sharing a
 * single center and a single radius? True for the arc tool's lone quarter
 * circle as well as for a closed circle (see {@link isCircleSegments}, which
 * is this plus closure).
 *
 * Structural rather than a stored `shapeKind` tag, so it also recognizes
 * shapes drawn before the tag existed and can't drift when an object is
 * renamed. It is the property a resize must not break: the arc format stores
 * (start, end, center) and infers ONE radius from them, so scaling the axes by
 * different factors maps those three points independently and leaves the
 * radius disagreeing with the endpoints — the result is not an ellipse (the
 * format can't express one), just broken arc geometry. Callers use it to force
 * such nodes to scale uniformly.
 */
export function isCircularSegments(segments: readonly PathSegment[]): boolean {
  const first = segments[0];
  if (!first || first.kind !== 'arc') return false;
  const [cx, cy] = first.center;
  const r = arcRadius(first);
  if (!(r > 0)) return false;
  // Relative tolerance: these coordinates have been through float scaling.
  const eps = r * 1e-6;
  for (const seg of segments) {
    if (seg.kind !== 'arc') return false;
    if (Math.abs(seg.center[0] - cx) > eps || Math.abs(seg.center[1] - cy) > eps) return false;
    if (Math.abs(arcRadius(seg) - r) > eps) return false;
    if (Math.abs(Math.hypot(seg.end[0] - cx, seg.end[1] - cy) - r) > eps) return false;
  }
  return true;
}

/**
 * Is this segment chain a full circle — arcs on one circle
 * ({@link isCircularSegments}) that close back on themselves? The ≥2-segment
 * floor keeps a single degenerate arc whose ends coincide from counting.
 */
export function isCircleSegments(segments: readonly PathSegment[]): boolean {
  return segments.length >= 2 && isCircularSegments(segments) && isClosedPath(segments);
}

/**
 * Choose the arc center so the rounded part bulges based on the
 * horizontal drag direction: rightward drags (ex > sx) bulge up,
 * leftward drags (ex < sx) bulge down. For a square bounding box with
 * diagonal corners at (sx,sy) and (ex,ey), two candidate centers
 * exist: (sx,ey) and (ex,sy). We pick the one whose arc midpoint has
 * the smaller Y (bulges up) for rightward drags, or the larger Y
 * (bulges down) for leftward drags.
 */
export function pickCenter(
  sx: number, sy: number,
  ex: number, ey: number,
): [number, number] {
  // Candidate centers
  const c1x = sx, c1y = ey;
  const c2x = ex, c2y = sy;
  // Arc midpoints: M = C + (S + E - 2C) / sqrt(2)
  const m1y = c1y + (sy + ey - 2 * c1y) * INV_SQRT2;
  const m2y = c2y + (sy + ey - 2 * c2y) * INV_SQRT2;
  // Rightward drag → bulge up (smaller midpoint Y).
  // Leftward drag → bulge down (larger midpoint Y).
  const preferSmaller = ex > sx;
  const pickC1 = preferSmaller ? m1y <= m2y : m1y >= m2y;
  return pickC1 ? [c1x, c1y] : [c2x, c2y];
}

/**
 * Compute the SVG sweep-flag for an arc segment.
 * Returns 1 for clockwise (screen-y-down), 0 for counterclockwise.
 */
export function computeSweepFlag(
  start: readonly [number, number],
  end: readonly [number, number],
  center: readonly [number, number],
): 0 | 1 {
  const cross =
    (start[0] - center[0]) * (end[1] - center[1]) -
    (start[1] - center[1]) * (end[0] - center[0]);
  return cross > 0 ? 1 : 0;
}

/**
 * Compute the radius of an arc-curve segment from its center and start
 * point. Only valid for `kind: 'arc'` — line segments have no radius.
 */
export function arcRadius(seg: { start: readonly [number, number]; center: readonly [number, number] }): number {
  const dx = seg.start[0] - seg.center[0];
  const dy = seg.start[1] - seg.center[1];
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Return the first and last endpoints of a multi-segment arc/line chain.
 */
export function arcEndpoints(arc: SVGObject): { first: [number, number]; last: [number, number] } {
  return {
    first: arc.segments[0].start,
    last: arc.segments[arc.segments.length - 1].end,
  };
}

/**
 * Collect all points of an arc's segments for bounding box / group
 * transforms. Includes start + end always, and center for arc-curve
 * segments (which can bow outside the start/end AABB).
 */
export function arcAllPoints(segments: readonly PathSegment[]): [number, number][] {
  const points: [number, number][] = [];
  for (const seg of segments) {
    points.push(seg.start, seg.end);
    if (seg.kind === 'arc') points.push(seg.center);
  }
  return points;
}

/**
 * Produce 4 quarter-circle arc segments forming a closed circle inscribed
 * in the square defined by opposite corners (sx, sy) and (ex, ey).
 * All arcs share the same center (midpoint of the square). Cardinal
 * points sit at the midpoints of each edge. Winding is clockwise in
 * screen-y-down coords: top → right → bottom → left → top.
 */
export function computeCircleSegments(
  sx: number, sy: number,
  ex: number, ey: number,
): PathSegment[] {
  const minX = Math.min(sx, ex);
  const maxX = Math.max(sx, ex);
  const minY = Math.min(sy, ey);
  const maxY = Math.max(sy, ey);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const top: [number, number] = [cx, minY];
  const right: [number, number] = [maxX, cy];
  const bottom: [number, number] = [cx, maxY];
  const left: [number, number] = [minX, cy];
  const center: [number, number] = [cx, cy];
  return [
    { kind: 'arc', start: top, end: right, center },
    { kind: 'arc', start: right, end: bottom, center },
    { kind: 'arc', start: bottom, end: left, center },
    { kind: 'arc', start: left, end: top, center },
  ];
}

/** Line segments a non-square oval is drawn with. 32 divides by 4, so the
 *  four cardinal points are all sampled and the polyline's AABB is exactly
 *  the box asked for; at that count the flat of each chord is under a
 *  thousandth of the radius, which no zoom this editor offers can show. */
export const ELLIPSE_POLYLINE_SEGMENTS = 32;

/**
 * A closed OVAL inscribed in the box with opposite corners (sx, sy) and
 * (ex, ey): the exact 4-arc circle when that box is square, and a polyline
 * ellipse when it is not.
 *
 * The split is forced by what an arc segment IS — a quarter circle with one
 * radius (`A r,r` in the markup it becomes). Four of them around a
 * rectangular box are not an ellipse and not anything else either: each arc
 * is handed a start and an end at different distances from its own centre,
 * so the renderer stretches the radius to reach and the shape comes out
 * kinked, which is the "half-computed circle" a non-square drag used to
 * draw. A polyline can be an ellipse exactly, and — unlike arcs — it also
 * survives being stretched afterwards, since every point simply maps.
 *
 * The square case keeps its arcs so that a circle is still a circle at any
 * zoom, still the shape `isCircleSegments` recognises, and still exports as
 * two arc commands rather than thirty-two line ones.
 */
export function computeOvalSegments(
  sx: number, sy: number,
  ex: number, ey: number,
): PathSegment[] {
  return Math.abs(ex - sx) === Math.abs(ey - sy)
    ? computeCircleSegments(sx, sy, ex, ey)
    : computeEllipsePolyline(sx, sy, ex, ey);
}

/** How many line segments a QUARTER of an oval is drawn with — a quarter of
 *  {@link ELLIPSE_POLYLINE_SEGMENTS}, so an elliptical arc is sampled at
 *  exactly the density the closed ellipse and the flattener use and the
 *  three cannot look like different curves. */
export const QUARTER_ARC_POLYLINE_SEGMENTS = ELLIPSE_POLYLINE_SEGMENTS / 4;

/**
 * The arc tool's single quarter curve, from `start` round `center` to `end`:
 * the exact arc segment when the box those corners describe is SQUARE, and a
 * polyline quarter-ellipse when it is not.
 *
 * {@link computeOvalSegments}'s opening, one segment down, and split for the
 * same reason: an arc segment IS a quarter circle with one radius (`A r,r`
 * in the markup it becomes), so on a rectangular box its start and its end
 * sit at different distances from its own centre and the renderer stretches
 * the radius to reach — the "wrong arc" a non-square drag used to draw, and
 * the reason such a drag used to be squared off before it ever got here. A
 * polyline can be a quarter-ellipse exactly, and — unlike an arc — it also
 * survives being stretched afterwards, since every point simply maps. Which
 * is what lets the arc be drawn at whatever aspect the finger drew: a wide
 * drag makes a wide arc, the way a wide drag has always made a wide oval.
 *
 * The square case keeps its arc, so a quarter circle is still exact at any
 * zoom, still the shape {@link isCircularSegments} recognises, and still
 * exports as one arc command rather than eight line ones.
 *
 * `center` is one of the box's other two corners ({@link pickCenter}, which
 * decides which way the curve bulges), so `start` and `end` each lie on one
 * of the ellipse's axes from it: the curve is `center + (end − center)·sin t
 * + (start − center)·cos t` over a quarter turn, which begins exactly on
 * `start` and ends exactly on `end` whatever the two radii are.
 */
export function computeQuarterArcSegments(
  start: readonly [number, number],
  end: readonly [number, number],
  center: readonly [number, number],
): PathSegment[] {
  const ax = start[0] - center[0];
  const ay = start[1] - center[1];
  const bx = end[0] - center[0];
  const by = end[1] - center[1];
  // Square box ⇔ the two radii match ⇔ the exact arc is the true curve.
  if (Math.hypot(ax, ay) === Math.hypot(bx, by)) {
    return [{
      kind: 'arc',
      start: [start[0], start[1]],
      end: [end[0], end[1]],
      center: [center[0], center[1]],
    }];
  }
  const at = (i: number): [number, number] => {
    const t = (i / QUARTER_ARC_POLYLINE_SEGMENTS) * (Math.PI / 2);
    return [
      center[0] + bx * Math.sin(t) + ax * Math.cos(t),
      center[1] + by * Math.sin(t) + ay * Math.cos(t),
    ];
  };
  const out: PathSegment[] = [];
  // The literal ends are reused rather than sampled, so the curve begins and
  // ends exactly on the drag's own corners and its AABB is the drag's box.
  let prev: [number, number] = [start[0], start[1]];
  for (let i = 1; i <= QUARTER_ARC_POLYLINE_SEGMENTS; i++) {
    const next: [number, number] = i === QUARTER_ARC_POLYLINE_SEGMENTS
      ? [end[0], end[1]]
      : at(i);
    out.push({ kind: 'line', start: prev, end: next });
    prev = next;
  }
  return out;
}

/**
 * The POLYLINE form of the oval, whatever the box's aspect — including a
 * square one, where it is a circle drawn as line segments.
 *
 * {@link computeOvalSegments} is what a caller drawing a shape wants; this
 * is for the caller about to STRETCH one. A circle resized off square has to
 * shed its arcs before the per-axis map touches it (each arc's radius would
 * end up disagreeing with its endpoints), and it sheds them into the exact
 * circle it already is — drawn this way — so nothing moves on the way past
 * and the map turns it into a true ellipse.
 */
export function computeEllipsePolyline(
  sx: number, sy: number,
  ex: number, ey: number,
): PathSegment[] {
  const cx = (sx + ex) / 2;
  const cy = (sy + ey) / 2;
  const rx = Math.abs(ex - sx) / 2;
  const ry = Math.abs(ey - sy) / 2;
  // Start at −90° (the top) so the cardinal points land exactly on the box's
  // edge midpoints, which is what makes the AABB the box.
  const at = (i: number): [number, number] => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / ELLIPSE_POLYLINE_SEGMENTS;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  };
  const out: PathSegment[] = [];
  for (let i = 0; i < ELLIPSE_POLYLINE_SEGMENTS; i++) {
    out.push({ kind: 'line', start: at(i), end: at((i + 1) % ELLIPSE_POLYLINE_SEGMENTS) });
  }
  return out;
}

/**
 * The polyline an arc becomes when it has to survive a NON-UNIFORM map.
 *
 * Same bind as {@link computeEllipsePolyline}, one segment down: an arc is
 * (start, end, center) with ONE radius inferred from them, so scaling the
 * axes by different factors maps those three points independently and
 * leaves the radius disagreeing with its own endpoints — not an ellipse
 * (the format can't express one), just broken geometry. Sampled into lines
 * FIRST, every point simply maps, and the stretched curve is a true
 * elliptical arc.
 *
 * Sampling is uniform in angle on the arc it already is, so no point moves
 * on the way past, and at {@link ELLIPSE_POLYLINE_SEGMENTS} per full turn a
 * flattened circle is exactly the polyline circle that function draws. The
 * literal `start` / `end` are reused rather than recomputed, so a chain's
 * joins stay bit-exact and a closed path stays closed.
 *
 * Lines (and a degenerate zero-sweep arc) hand themselves back.
 */
export function flattenArcSegment(seg: PathSegment): PathSegment[] {
  if (seg.kind !== 'arc') return [seg];
  const { da } = arcAngles(seg);
  const step = (2 * Math.PI) / ELLIPSE_POLYLINE_SEGMENTS;
  const pieces = Math.max(1, Math.ceil(Math.abs(da) / step));
  const out: PathSegment[] = [];
  let prev: [number, number] = [seg.start[0], seg.start[1]];
  for (let i = 1; i <= pieces; i++) {
    const next: [number, number] = i === pieces
      ? [seg.end[0], seg.end[1]]
      : piecePointAt(seg, i / pieces);
    out.push({ kind: 'line', start: prev, end: next });
    prev = next;
  }
  return out;
}

/**
 * A whole chain made stretch-ready: every arc in it shed into the polyline
 * of the curve it already is ({@link flattenArcSegment}), and the chain
 * handed straight back when it holds no arc at all.
 *
 * THE gate in front of every map that is not a similarity — a corner
 * resize with unequal factors (`rescaleSegs`), and the scene graph's
 * per-vertex map under a stretched group or multi-selection
 * (`mapSegments`). Both had the same bug for the same reason and both now
 * ask this one question, so "what a stretch does to a curve" cannot mean
 * two different things depending on which door the stretch came through.
 *
 * The identity fast path matters: `mapSegments` runs on every read of a
 * node's world geometry, and the overwhelmingly common chain — a polyline
 * — must not pay an allocation to be told it has nothing to flatten.
 */
export function flattenArcs(segments: readonly PathSegment[]): readonly PathSegment[] {
  let i = 0;
  while (i < segments.length && segments[i].kind !== 'arc') i++;
  return i === segments.length ? segments : segments.flatMap(flattenArcSegment);
}

/**
 * Translate all points in an arc's segments by (dx, dy).
 */
export function translateSegments(segments: PathSegment[], dx: number, dy: number): PathSegment[] {
  return segments.map(seg => seg.kind === 'arc' ? {
    kind: 'arc' as const,
    start: [seg.start[0] + dx, seg.start[1] + dy] as [number, number],
    end: [seg.end[0] + dx, seg.end[1] + dy] as [number, number],
    center: [seg.center[0] + dx, seg.center[1] + dy] as [number, number],
  } : {
    kind: 'line' as const,
    start: [seg.start[0] + dx, seg.start[1] + dy] as [number, number],
    end: [seg.end[0] + dx, seg.end[1] + dy] as [number, number],
  });
}

/** Rotate a point `deg` CLOCKWISE about (cx, cy) — screen-y-down, matching the
 *  `rotate()` transform the renderer emits for a freely-rotated node. THE
 *  free-rotation primitive: the markup layer turns points with it, and
 *  {@link rotateSegmentsAbout} bakes it into geometry. */
export function rotatePointAboutCW(
  x: number, y: number, cx: number, cy: number, deg: number,
): [number, number] {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

/** Segments rotated `deg` clockwise about (cx, cy) — the free rotation BAKED
 *  into the geometry rather than layered at render time. An arc survives it:
 *  its endpoints and center turn together, leaving a circular arc of the same
 *  radius swept the same way. (Quarter turns have their own exact path — see
 *  the 90°-step rotation in compositionOps — so this is for angles off the
 *  cardinals.) */
export function rotateSegmentsAbout(
  segments: readonly PathSegment[], cx: number, cy: number, deg: number,
): PathSegment[] {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const turn = (p: readonly [number, number]): [number, number] => {
    const dx = p[0] - cx;
    const dy = p[1] - cy;
    return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
  };
  return segments.map(seg => seg.kind === 'arc' ? {
    kind: 'arc' as const,
    start: turn(seg.start), end: turn(seg.end), center: turn(seg.center),
  } : {
    kind: 'line' as const,
    start: turn(seg.start), end: turn(seg.end),
  });
}

/**
 * `segments` (by default `svg`'s own) in the space they are DRAWN in. A
 * quarter turn or a mirror is baked into an object's points by the op that
 * sets it; its free rotation (`angleDeg`, the Rotate slider's) is layered
 * at render time, turned about the centre of its STORED box
 * (`sceneGraph.leafNodeFromLegacy`). Everything that reads the geometry as
 * the viewer sees it — a merge baking its sources, a collision index, a
 * bake of a drawn look — folds the angle in here, by the one rule. The same
 * array when there is no angle to fold.
 *
 * The angle ONLY: a leaf's `shear` (the lean a group scaled off its axes
 * put on a turned member, v63+) is layered at render time too
 * (`sceneGraph.leafNodeFromLegacy`, `vectorEraser.erasedSvg`: `localMatrix`
 * with the angle and the shear about the same centre) and is not folded
 * here, so a sheared leaf reads where it is drawn only through the scene
 * graph's `worldSegments`. Folding it in would go through `mapSegments`,
 * which flattens arcs under a shear as the renderer does.
 */
export function segmentsAsDrawn(svg: SVGObject, segments: PathSegment[]): PathSegment[];
export function segmentsAsDrawn(svg: SVGObject, segments?: readonly PathSegment[]): readonly PathSegment[];
export function segmentsAsDrawn(svg: SVGObject, segments: readonly PathSegment[] = svg.segments): readonly PathSegment[] {
  if (!svg.angleDeg) return segments;
  return rotateSegmentsAbout(segments, svg.cellX + svg.cellWidth / 2, svg.cellY + svg.cellHeight / 2, svg.angleDeg);
}

/**
 * Segments through an arbitrary point WARP — a map that need not be affine,
 * which is what the push brush is: every point moves by a falloff that
 * depends on where it is, so one end of a segment can travel while the other
 * stays put.
 *
 * Lines survive that untouched: move the two endpoints and a straight
 * segment is still a straight segment. An ARC does not. Its three points
 * satisfy an invariant — a quarter circle, so `|C−S| = |C−E|` and the corner
 * at C is square — and a warp that moves them by different amounts breaks it,
 * leaving geometry the renderer, the hit-test and the exporter all read
 * differently. So an arc's center is not warped, it is REBUILT from the
 * warped chord: for a quarter arc the two candidate centers are the corners
 * of the square on that chord, and the one on the side the arc already
 * bulged toward keeps it sweeping the way it did. The arc bends and swells
 * with the stroke and stays an arc.
 *
 * A degenerate chord (both ends warped onto the same point) has no center to
 * pick, so the arc collapses to a line rather than emitting a NaN.
 *
 * Shared endpoints stay shared for free: the warp is a function of POSITION,
 * so two segments meeting at a point are handed the same point and get back
 * the same answer. A pushed path never comes apart at its joins.
 */
export function warpSegments(
  segments: readonly PathSegment[],
  warp: (x: number, y: number) => [number, number],
): PathSegment[] {
  return segments.map((seg): PathSegment => {
    const start = warp(seg.start[0], seg.start[1]);
    const end = warp(seg.end[0], seg.end[1]);
    if (seg.kind === 'line') return { kind: 'line', start, end };
    const mx = (start[0] + end[0]) / 2;
    const my = (start[1] + end[1]) / 2;
    const hx = (end[0] - start[0]) / 2;
    const hy = (end[1] - start[1]) / 2;
    if (!(hx * hx + hy * hy > 0)) return { kind: 'line', start, end };
    // The two square corners on the chord, and the one that keeps the sweep.
    const was = computeSweepFlag(seg.start, seg.end, seg.center);
    const a: [number, number] = [mx + hy, my - hx];
    const center = computeSweepFlag(start, end, a) === was
      ? a
      : [mx - hy, my + hx] as [number, number];
    return { kind: 'arc', start, end, center };
  });
}

/**
 * Reverse a path segment: swap start and end, preserve center for arcs.
 */
export function reverseSegment(seg: PathSegment): PathSegment {
  if (seg.kind === 'line') {
    return { kind: 'line', start: seg.end, end: seg.start };
  }
  return { kind: 'arc', start: seg.end, end: seg.start, center: seg.center };
}

/**
 * Reorder an unordered bag of segments into a single connected chain,
 * reversing individual segments as needed.  Returns null if the segments
 * cannot be assembled into a single connected chain.
 */
export function chainSegments(segments: readonly PathSegment[]): PathSegment[] | null {
  const n = segments.length;
  if (n === 0) return null;

  // Fast path: already sequential end-to-start
  let sequential = true;
  for (let i = 0; i < n; i++) {
    const next = segments[(i + 1) % n];
    const [ex, ey] = segments[i].end;
    const [sx, sy] = next.start;
    if (Math.abs(ex - sx) > 1e-6 || Math.abs(ey - sy) > 1e-6) {
      sequential = false;
      break;
    }
  }
  if (sequential) return segments.map(s => ({ ...s } as PathSegment));

  // Greedy chain building with reversal
  const chain: PathSegment[] = [{ ...segments[0] } as PathSegment];
  const used = new Array<boolean>(n).fill(false);
  used[0] = true;
  let usedCount = 1;

  let progressed = true;
  while (progressed && usedCount < n) {
    progressed = false;
    const head = chain[0].start;
    const tail = chain[chain.length - 1].end;
    for (let i = 1; i < n; i++) {
      if (used[i]) continue;
      const seg = segments[i];
      const [sx, sy] = seg.start;
      const [ex, ey] = seg.end;

      if (Math.abs(tail[0] - sx) <= 1e-6 && Math.abs(tail[1] - sy) <= 1e-6) {
        chain.push({ ...seg } as PathSegment);
      } else if (Math.abs(tail[0] - ex) <= 1e-6 && Math.abs(tail[1] - ey) <= 1e-6) {
        chain.push(reverseSegment(seg));
      } else if (Math.abs(head[0] - ex) <= 1e-6 && Math.abs(head[1] - ey) <= 1e-6) {
        chain.unshift({ ...seg } as PathSegment);
      } else if (Math.abs(head[0] - sx) <= 1e-6 && Math.abs(head[1] - sy) <= 1e-6) {
        chain.unshift(reverseSegment(seg));
      } else {
        continue;
      }
      used[i] = true;
      usedCount++;
      progressed = true;
      break;
    }
  }

  return usedCount === n ? chain : null;
}

/** Two ends that meet, to the bag walk's tolerance (1e-6 a coordinate). */
function endsMeet(a: readonly [number, number], b: readonly [number, number]): boolean {
  return Math.abs(a[0] - b[0]) <= 1e-6 && Math.abs(a[1] - b[1]) <= 1e-6;
}

/**
 * The greedy walk every reading of a bag of segments makes — the chains and
 * loops of {@link chainSegmentBag}, and {@link isClosedPath}'s question
 * whether they all close. The chain it is building takes, at each step, the
 * FIRST segment in the bag's order not yet in a chain that meets one of its
 * two ends, met in order of preference by its start at the chain's tail
 * (pushed on as it is), its end at the tail (pushed on reversed), its end at
 * the head (put in front as it is) or its start at the head (put in front
 * reversed). A chain whose head meets its tail is closed and done,
 * before it can take a disjoint loop that happens to touch its seam vertex;
 * one nothing more meets is done open. The next chain starts at the first
 * segment left.
 *
 * `chainDone` hears each chain as it is done — closed or not, and its
 * segments in order when `keep` (copies, a segment taken backwards
 * reversed), else null and nothing built — and the walk stops when it
 * answers false.
 *
 * A segment taken is skipped without being looked at again (`next`, each
 * index leading to the first one at or after it still in the bag), so a
 * chain stored in order costs one look a segment, and the rest of the bag
 * is looked through only where a chain's next segment is not the first one
 * left: a bag out of order, or the end of a chain. Which segment a step
 * takes is unchanged by the skip: the scan meets the segments still in the
 * bag in the order a scan of the whole bag met them, and looked past the
 * ones taken (DrawBots report 6d8c6bad: that looking past was a walk of
 * the chain so far at every step, n²/2 for an open line of n).
 */
function walkSegmentBag(
  segments: readonly PathSegment[],
  keep: boolean,
  chainDone: (closed: boolean, chain: PathSegment[] | null) => boolean,
): void {
  const n = segments.length;
  const next = new Int32Array(n + 1);
  for (let i = 0; i <= n; i++) next[i] = i;
  const firstLeft = (from: number): number => {
    let i = from;
    while (next[i] !== i) {
      next[i] = next[next[i]];
      i = next[i];
    }
    return i;
  };
  for (let s = firstLeft(0); s < n; s = firstLeft(s + 1)) {
    const first = segments[s];
    const chain: PathSegment[] | null = keep ? [{ ...first } as PathSegment] : null;
    let head = first.start;
    let tail = first.end;
    let count = 1;
    next[s] = s + 1;
    for (;;) {
      if (count > 1 && endsMeet(head, tail)) break;
      let i = firstLeft(0);
      for (; i < n; i = firstLeft(i + 1)) {
        const seg = segments[i];
        if (endsMeet(tail, seg.start)) {
          tail = seg.end;
          chain?.push({ ...seg } as PathSegment);
        } else if (endsMeet(tail, seg.end)) {
          tail = seg.start;
          chain?.push(reverseSegment(seg));
        } else if (endsMeet(head, seg.end)) {
          head = seg.start;
          chain?.unshift({ ...seg } as PathSegment);
        } else if (endsMeet(head, seg.start)) {
          head = seg.end;
          chain?.unshift(reverseSegment(seg));
        } else {
          continue;
        }
        next[i] = i + 1;
        count++;
        break;
      }
      if (i >= n) break;
    }
    if (!chainDone(count > 1 && endsMeet(head, tail), chain)) return;
  }
}

/**
 * Chain an unordered bag of segments (greedy, with reversal), separating what
 * CLOSES from what does not: the closed loops, and the open chains left over
 * ({@link walkSegmentBag}). `stopAtOpen` ends the walk at the first open
 * chain, for a caller whose answer is already settled by one.
 *
 * One walk, two questions. `chainSegmentsLoops` asks whether the WHOLE bag
 * closes (a union result is its outer boundary plus its holes, and all of it
 * is boundary); `closedSegmentLoops` asks what encloses an area at all, which
 * is what a FILL is painted in — and those parted company the moment objects
 * could be merged: flatten a closed shape together with a line beside it and
 * the bag holds a perfectly good loop with a stray chain next to it.
 */
function chainSegmentBag(segments: readonly PathSegment[], stopAtOpen = false): {
  loops: PathSegment[][]; open: PathSegment[][];
} {
  const loops: PathSegment[][] = [];
  const open: PathSegment[][] = [];
  walkSegmentBag(segments, true, (closed, chain) => {
    (closed ? loops : open).push(chain!);
    return closed || !stopAtOpen;
  });
  return { loops, open };
}

/**
 * Chain an unordered bag of segments into one or more closed loops (greedy,
 * with reversal). Returns null if any chain stays open — the walk stops at
 * the first. Used to count and separate the loops in a union result (outer
 * boundary + holes); {@link isClosedPath} asks the same of a bag without
 * building the loops.
 */
export function chainSegmentsLoops(segments: readonly PathSegment[]): PathSegment[][] | null {
  if (segments.length === 0) return null;
  const { loops, open } = chainSegmentBag(segments, true);
  if (open.length > 0) return null;
  return loops.length > 0 ? loops : null;
}

/**
 * The closed loops in a bag of segments — what it ENCLOSES — with any open
 * chains left out rather than refusing the lot.
 *
 * This is the question a fill asks, and it is not the same as "is this path
 * closed": a merged object can hold a closed loop and a loose line at once
 * (flatten a rectangle together with a stroke beside it), and the loop is
 * still an area to paint. Empty when nothing closes.
 */
export function closedSegmentLoops(segments: readonly PathSegment[]): PathSegment[][] {
  return chainSegmentBag(segments).loops;
}

/**
 * A bag of segments as the CHAINS it holds, each in order end to start:
 * its closed loops first, then the open chains left over. What a walk
 * along the drawn outline needs when the stored order is not that walk —
 * a merged shape's bag (several loops one after another, or segments in
 * no order and either direction), whose corners lie between segments that
 * are not neighbours in the array (`svgStroke.roundPathCorners`).
 */
export function segmentChains(segments: readonly PathSegment[]): PathSegment[][] {
  const { loops, open } = chainSegmentBag(segments);
  return [...loops, ...open];
}

/**
 * Returns true when the segments form a single closed loop.  Handles both
 * sequentially-ordered paths (end-to-start) and unordered segment bags
 * produced by join (greedy chaining with reversal).  Tolerance: 1e-6.
 *
 * The cost is a walk of the path for anything stored in order, open or
 * closed: the scene outline asks this of every line's row, and an open line
 * can be thousands of segments long (a freehand stroke, a DrawBots run's
 * trail). A bag is walked chain by chain ({@link walkSegmentBag}), the
 * answer no at its first open chain, and no chain is built for it.
 */
export function isClosedPath(segments: readonly PathSegment[]): boolean {
  const n = segments.length;
  if (n === 0) return false;

  // Fast path: sequential end-to-start connectivity
  let sequential = true;
  for (let i = 0; i < n; i++) {
    const next = segments[(i + 1) % n];
    const [ex, ey] = segments[i].end;
    const [sx, sy] = next.start;
    if (Math.abs(ex - sx) > 1e-6 || Math.abs(ey - sy) > 1e-6) {
      sequential = false;
      break;
    }
  }
  if (sequential) return true;

  // Slow path: walk the unordered bag into one or more closed loops (join
  // output is a single chain; a geometric union result is multi-loop — outer
  // boundary plus holes — and is still "closed"). The answer
  // `chainSegmentsLoops(segments) !== null` gives, its loops not built.
  let closed = true;
  walkSegmentBag(segments, false, (chainClosed) => (closed = chainClosed));
  return closed;
}

/**
 * Compute the signed area of a closed segment chain using Green's theorem.
 * Positive = clockwise in screen-y-down coordinates.
 * Segments must already be chained (sequential end-to-start connectivity).
 */
export function computeSignedArea(segments: readonly PathSegment[]): number {
  let area2 = 0; // accumulate 2× area, divide at end
  for (const seg of segments) {
    const [x1, y1] = seg.start;
    const [x2, y2] = seg.end;
    if (seg.kind === 'line') {
      area2 += x1 * y2 - x2 * y1;
    } else {
      // Arc: use Green's theorem integral ∮ (x dy − y dx) over the arc curve.
      // Parametrize as x = cx + r cos(θ), y = cy + r sin(θ).
      // Integral = cx·r·(sin β − sin α) − cy·r·(cos β − cos α) + r²·(β − α)
      const [cx, cy] = seg.center;
      const dx1 = x1 - cx, dy1 = y1 - cy;
      const dx2 = x2 - cx, dy2 = y2 - cy;
      const r = Math.sqrt(dx1 * dx1 + dy1 * dy1);
      if (r < 1e-12) { area2 += x1 * y2 - x2 * y1; continue; }
      const alpha = Math.atan2(dy1, dx1);
      const beta = Math.atan2(dy2, dx2);
      // Determine sweep direction from cross product (same as computeSweepFlag).
      // cross > 0 → CW screen (angle increases in atan2) → β − α positive.
      const cross = dx1 * dy2 - dy1 * dx2;
      let dTheta = beta - alpha;
      if (cross > 0) {
        // CW screen sweep: dTheta should be positive
        if (dTheta <= 0) dTheta += 2 * Math.PI;
      } else {
        // CCW screen sweep: dTheta should be negative
        if (dTheta >= 0) dTheta -= 2 * Math.PI;
      }
      area2 += cx * r * (Math.sin(beta) - Math.sin(alpha))
             - cy * r * (Math.cos(beta) - Math.cos(alpha))
             + r * r * dTheta;
    }
  }
  return area2 / 2;
}

// ── Arc geometry helpers for boolean outline ops (engine/outlineUnion.ts) ──
// Ported alongside the geometric Union feature. Shared so outlineUnion and any
// future boolean op reuse one arc-parametrization implementation.

const OUTLINE_EPS = 1e-6;

interface ArcLike {
  start: readonly [number, number];
  end: readonly [number, number];
  center: readonly [number, number];
}

/** Normalized angular span of an arc: start angle, signed sweep delta. */
export function arcAngles(seg: ArcLike): { a0: number; da: number } {
  const [cx, cy] = seg.center;
  const a0 = Math.atan2(seg.start[1] - cy, seg.start[0] - cx);
  let a1 = Math.atan2(seg.end[1] - cy, seg.end[0] - cx);
  const cross = (seg.start[0] - cx) * (seg.end[1] - cy) - (seg.start[1] - cy) * (seg.end[0] - cx);
  if (cross > 0) { if (a1 <= a0) a1 += 2 * Math.PI; } else { if (a1 >= a0) a1 -= 2 * Math.PI; }
  return { a0, da: a1 - a0 };
}

/** Unit tangent along the direction of travel at fraction f of an arc. */
export function arcMotionAt(seg: ArcLike, f: number): [number, number] {
  const { a0, da } = arcAngles(seg);
  const a = a0 + da * f;
  return da >= 0 ? [-Math.sin(a), Math.cos(a)] : [Math.sin(a), -Math.cos(a)];
}

/** Whether world angle `a` lies within an arc's angular span. */
export function angleOnArc(seg: ArcLike, a: number): boolean {
  const { a0, da } = arcAngles(seg);
  let rel = a - a0;
  const tau = 2 * Math.PI;
  rel = ((rel % tau) + tau) % tau;          // [0, 2π)
  if (da >= 0) return rel <= da + OUTLINE_EPS;
  return rel >= tau + da - OUTLINE_EPS || rel <= OUTLINE_EPS;
}

/** Point at fraction f along a piece (f maps linearly to angle on arcs). */
export function piecePointAt(seg: PathSegment, f: number): [number, number] {
  if (seg.kind === 'line') {
    return [seg.start[0] + (seg.end[0] - seg.start[0]) * f, seg.start[1] + (seg.end[1] - seg.start[1]) * f];
  }
  const { a0, da } = arcAngles(seg);
  const a = a0 + da * f;
  const r = Math.hypot(seg.start[0] - seg.center[0], seg.start[1] - seg.center[1]);
  return [seg.center[0] + r * Math.cos(a), seg.center[1] + r * Math.sin(a)];
}

/** Arc length of a line or arc segment. */
export function segLength(seg: PathSegment): number {
  if (seg.kind === 'line') return Math.hypot(seg.end[0] - seg.start[0], seg.end[1] - seg.start[1]);
  const r = Math.hypot(seg.start[0] - seg.center[0], seg.start[1] - seg.center[1]);
  const { da } = arcAngles(seg);
  return Math.abs(da) * r;
}

/**
 * Sub-piece of a segment between fractions f0 < f1 (fractions map linearly
 * to angle on arcs; sub-arcs keep the center). Exact endpoints are reused at
 * f0 ≤ 0 / f1 ≥ 1.
 */
export function subSegment(seg: PathSegment, f0: number, f1: number): PathSegment {
  const eps = 1e-6;
  const a: [number, number] = f0 <= eps ? [seg.start[0], seg.start[1]] : piecePointAt(seg, f0);
  const b: [number, number] = f1 >= 1 - eps ? [seg.end[0], seg.end[1]] : piecePointAt(seg, f1);
  if (seg.kind === 'line') return { kind: 'line', start: a, end: b };
  return { kind: 'arc', start: a, end: b, center: [seg.center[0], seg.center[1]] };
}

/** Merge consecutive collinear same-direction line segments — and consecutive
 *  co-circular same-direction arcs — (incl. the last→first wraparound) so e.g.
 *  a pure straight extension stays a clean 4-segment rectangle, and an arc that
 *  a union split into co-circular pieces re-emerges as one smooth arc. Mutates
 *  the surviving segments' endpoints. */
export function mergeCollinear(outline: PathSegment[]): PathSegment[] {
  // Co-circular contiguous arcs merge only when their combined sweep stays
  // under 180°, so the surviving (start,end,center) still round-trips its
  // direction unambiguously (the sweep is inferred from the chord's cross sign).
  const arcSweep = (s: readonly [number, number], e: readonly [number, number], c: readonly [number, number]): number => {
    const r2 = (s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2;
    if (r2 <= OUTLINE_EPS) return 0;
    const dot = (s[0] - c[0]) * (e[0] - c[0]) + (s[1] - c[1]) * (e[1] - c[1]);
    return Math.acos(Math.min(Math.max(dot / r2, -1), 1));
  };
  const canMerge = (a: PathSegment, b: PathSegment): boolean => {
    if (Math.abs(a.end[0] - b.start[0]) > OUTLINE_EPS || Math.abs(a.end[1] - b.start[1]) > OUTLINE_EPS) return false;
    if (a.kind === 'line' && b.kind === 'line') {
      const ax = a.end[0] - a.start[0], ay = a.end[1] - a.start[1];
      const bx = b.end[0] - b.start[0], by = b.end[1] - b.start[1];
      return Math.abs(ax * by - ay * bx) <= OUTLINE_EPS && ax * bx + ay * by >= -OUTLINE_EPS;
    }
    if (a.kind === 'arc' && b.kind === 'arc') {
      const c = a.center;
      if (Math.abs(c[0] - b.center[0]) > OUTLINE_EPS || Math.abs(c[1] - b.center[1]) > OUTLINE_EPS) return false;
      const ra = Math.hypot(a.start[0] - c[0], a.start[1] - c[1]);
      const rb = Math.hypot(b.end[0] - c[0], b.end[1] - c[1]);
      const rj = Math.hypot(a.end[0] - c[0], a.end[1] - c[1]);
      const tol = OUTLINE_EPS * Math.max(1, rj);
      if (Math.abs(ra - rj) > tol || Math.abs(rb - rj) > tol) return false;
      const crossA = (a.start[0] - c[0]) * (a.end[1] - c[1]) - (a.start[1] - c[1]) * (a.end[0] - c[0]);
      const crossB = (b.start[0] - c[0]) * (b.end[1] - c[1]) - (b.start[1] - c[1]) * (b.end[0] - c[0]);
      if (crossA * crossB < -OUTLINE_EPS) return false; // opposite sweep directions
      return arcSweep(a.start, a.end, c) + arcSweep(b.start, b.end, c) < Math.PI - OUTLINE_EPS;
    }
    return false;
  };
  if (outline.length < 2) return outline;
  const merged: PathSegment[] = [];
  for (const seg of outline) {
    const prev = merged[merged.length - 1];
    if (prev && canMerge(prev, seg)) {
      prev.end = [seg.end[0], seg.end[1]];
    } else {
      merged.push(seg);
    }
  }
  while (merged.length > 1 && canMerge(merged[merged.length - 1], merged[0])) {
    merged[0].start = [merged[merged.length - 1].start[0], merged[merged.length - 1].start[1]];
    merged.pop();
  }
  return merged;
}

/**
 * Chain an unordered bag of segments, merge coincident vertices,
 * and ensure clockwise winding for closed paths.
 * Returns a shallow copy of the input if segments cannot be chained.
 */
export function normalizeClosedSegments(segments: readonly PathSegment[]): PathSegment[] {
  if (segments.length === 0) return [];
  const chained = chainSegments(segments);
  if (!chained) return segments.map(s => ({ ...s }) as PathSegment);

  // Merge coincident vertices: snap each segment's start to the previous end
  for (let i = 1; i < chained.length; i++) {
    chained[i].start = [chained[i - 1].end[0], chained[i - 1].end[1]];
  }

  // Check closure
  const first = chained[0].start;
  const last = chained[chained.length - 1].end;
  const closed = Math.abs(first[0] - last[0]) <= 1e-6
              && Math.abs(first[1] - last[1]) <= 1e-6;
  if (closed) {
    // Close the loop exactly
    chained[0].start = [last[0], last[1]];
    // Ensure CW winding (positive signed area in screen-y-down)
    const area = computeSignedArea(chained);
    if (area < 0) {
      // Reverse to CW
      const reversed: PathSegment[] = [];
      for (let i = chained.length - 1; i >= 0; i--) {
        reversed.push(reverseSegment(chained[i]));
      }
      return reversed;
    }
  }
  return chained;
}
