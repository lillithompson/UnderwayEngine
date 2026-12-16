import type { Camera, PathSegment, Viewport } from '@/engine/types';
import { flattenArcs } from '@/engine/compositionArcMath';
import type { ScreenPoint } from './cameraMath';
import { pathPolylines } from './formats/svgImageGeometry';
import type { SelectionShapePath } from './selectionShapeOutline';

// A page a HOST draws BENT (`CanvasSurfaceProps.pageWarp`).
//
// A host that draws the page itself under a see-through surface
// (`pageHidden`) may draw it through a map that is no camera: Tessie's
// stage bulges, pinches and warps a tiling. The document stays flat: its
// cells, its snaps, its hit tests and every entry are as they were. Only
// WHERE a point of the flat page is seen changes, so the surface needs the
// map in two places and nowhere else:
//
//  - a finger is taken back to the point of the flat page it is ON, before
//    anything turns pixels into cells;
//  - what the surface draws in screen space over the page (the selection's
//    ring and handles, the paint veil's hole, a draft, a marquee) is put
//    where the page is SEEN.
//
// Both are in surface px under one camera and viewport, so the camera's
// own maths (cameraMath.ts) is untouched: a pan and a pinch read the raw
// finger. What is here is pure; CanvasSurface.tsx holds the wiring.

/**
 * A host's map between its flat page and the page as it is seen, in surface
 * px. The two undo each other. Where the page is not bent both hand their
 * point back. Called per pointer move and per camera frame, some hundreds
 * of times for one ring, so neither may allocate more than its answer.
 */
export interface PageWarp {
  /** Where the point the flat page has at (x, y) is seen. */
  toScreen(x: number, y: number, camera: Camera, viewport: Viewport): ScreenPoint;
  /** The point of the flat page seen at (x, y). */
  toPage(x: number, y: number, camera: Camera, viewport: Viewport): ScreenPoint;
}

/** One half of a warp with the view already in it. */
export type PointMap = (x: number, y: number) => ScreenPoint;

/** How long a straight piece of a bent line may be, in flat px. Short
 *  enough that a bend's curve reads as one, and a ring round the whole
 *  screen still costs a few hundred points. */
export const WARP_PIECE_PX = 8;
/** …and the most pieces one straight line is cut into, so a ring zoomed far
 *  past the screen costs what one the screen's size does. */
export const WARP_MAX_PIECES = 128;

const piecesFor = (length: number, piece: number): number =>
  Math.min(WARP_MAX_PIECES, Math.max(1, Math.ceil(length / piece)));

/** The `d` of a chain of straight lines through flat `points` (x0, y0, x1,
 *  y1, …), as it is seen. With no map it is the chain itself. */
export function seenPathD(points: ArrayLike<number>, closed: boolean, see: PointMap | null): string {
  const n = points.length / 2;
  if (n < 1) return '';
  const first = see ? see(points[0], points[1]) : { x: points[0], y: points[1] };
  let d = `M${first.x} ${first.y}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    const ax = points[2 * i], ay = points[2 * i + 1];
    const bx = points[2 * j], by = points[2 * j + 1];
    if (!see) {
      if (j !== 0) d += `L${bx} ${by}`;
      continue;
    }
    const pieces = piecesFor(Math.hypot(bx - ax, by - ay), WARP_PIECE_PX);
    // A closed chain's last point is its first, which the Z draws to.
    const stop = j === 0 ? pieces - 1 : pieces;
    for (let k = 1; k <= stop; k++) {
      const t = k / pieces;
      const at = see(ax + (bx - ax) * t, ay + (by - ay) * t);
      d += `L${at.x} ${at.y}`;
    }
  }
  return closed ? `${d}Z` : d;
}

/** The `d` of the box two opposite corners span in flat px, as it is seen:
 *  the marquee's and the drag-to-place box's. */
export function seenBoxD(a: ScreenPoint, b: ScreenPoint, see: PointMap | null): string {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return seenPathD([x0, y0, x1, y0, x1, y1, x0, y1], true, see);
}

/**
 * `segments` in pieces no longer than `maxCells`, every arc as the polyline
 * of its own curve: what a chain has to be before a map that is not a
 * similarity can carry it point by point.
 */
export function finePieces(segments: ReadonlyArray<PathSegment>, maxCells: number): PathSegment[] {
  const out: PathSegment[] = [];
  for (const seg of flattenArcs(segments)) {
    const [ax, ay] = seg.start;
    const [bx, by] = seg.end;
    const pieces = piecesFor(Math.hypot(bx - ax, by - ay), maxCells);
    if (pieces === 1) {
      out.push(seg);
      continue;
    }
    let start = seg.start;
    for (let k = 1; k <= pieces; k++) {
      const t = k / pieces;
      // The segment's own end, so a chain's joins stay exact.
      const end: [number, number] = k === pieces ? seg.end : [ax + (bx - ax) * t, ay + (by - ay) * t];
      out.push({ kind: 'line', start, end });
      start = end;
    }
  }
  return out;
}

/** How much larger the page is seen at the flat point (x, y): the square
 *  root of the area a small square there covers. What a draft's line width
 *  and a brush's disc are drawn by, each being one size for its whole
 *  length. */
export function seenScaleAt(see: PointMap | null, x: number, y: number): number {
  if (!see) return 1;
  const l = see(x - 1, y), r = see(x + 1, y), u = see(x, y - 1), v = see(x, y + 1);
  const area = ((r.x - l.x) * (v.y - u.y) - (r.y - l.y) * (v.x - u.x)) / 4;
  return Math.sqrt(Math.abs(area));
}

/**
 * The selection outline's element as it stands, in the world layer's px:
 * its box, and the matrix of its `transform`, which acts about the box's
 * centre (CSS `transform-origin: center`). Every live gesture writes these
 * two and nothing else, so what they say is where the selection is.
 */
export interface OutlinePlace {
  left: number; top: number; width: number; height: number;
  matrix: { a: number; b: number; c: number; d: number; e: number; f: number };
}

/** The flat surface px of the box's point (u, v), from (0, 0) at its top
 *  left to (1, 1) at its bottom right, under world transform `t`. */
export function outlinePoint(
  place: OutlinePlace, t: { translateX: number; translateY: number; scale: number }, u: number, v: number,
): ScreenPoint {
  const { left, top, width, height, matrix: m } = place;
  const dx = (u - 0.5) * width, dy = (v - 0.5) * height;
  const x = left + width / 2 + m.a * dx + m.c * dy + m.e;
  const y = top + height / 2 + m.b * dx + m.d * dy + m.f;
  return { x: t.translateX + x * t.scale, y: t.translateY + y * t.scale };
}

/** A chain of (u, v) points of the selection's box. */
export interface OutlineRing { points: readonly number[]; closed: boolean }

/** The box itself, as a ring. */
export const BOX_RING: readonly OutlineRing[] = [{ points: [0, 0, 1, 0, 1, 1, 0, 1], closed: true }];

/** The object's own border (`selectionShapePath`) as rings of its box, its
 *  curves sampled. A mirrored node's is turned over in the box, as the
 *  path's own `transform` turns it. */
export function shapeRings(shape: SelectionShapePath): readonly OutlineRing[] {
  const { x, y, width, height } = shape.units;
  const mirrored = shape.transform !== undefined;
  return pathPolylines(shape.d).map(({ points, closed }) => ({
    closed,
    points: points.map((at, i) => {
      if (i % 2 === 0) return (at - x) / width;
      const v = (at - y) / height;
      return mirrored ? 1 - v : v;
    }),
  }));
}

/** The `d` of the selection's rings as they are seen. */
export function seenRingD(
  rings: readonly OutlineRing[], place: OutlinePlace,
  t: { translateX: number; translateY: number; scale: number }, see: PointMap | null,
): string {
  let d = '';
  for (const { points, closed } of rings) {
    const flat = new Array<number>(points.length);
    for (let i = 0; i < points.length; i += 2) {
      const at = outlinePoint(place, t, points[i], points[i + 1]);
      flat[i] = at.x;
      flat[i + 1] = at.y;
    }
    d += seenPathD(flat, closed, see);
  }
  return d;
}
