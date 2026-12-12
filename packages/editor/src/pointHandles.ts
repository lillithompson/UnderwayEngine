import type { Camera, Viewport } from '@/engine/types';
import { matApplyPoint, type Mat2D } from '@/engine/sceneTransform';
import { cameraMatrixInto } from './cameraMath';

// The POINT HANDLES of a line: what editing a polyline by its points looks
// like and how a finger grabs it, the same in every app of the family.
// Three parts:
//
//  · the layout (`layoutPointHandles`, here): where the handles of one
//    open polyline stand on screen. A pinned mark at each pinned point (by
//    default the two ends), a handle at every other point, and a "+" at
//    the middle of every piece that is long enough on screen to take one.
//  · the hit test (`hitPointHandle`, here): which handle a press grabs,
//    inside the touch radius the selection's corner handles use.
//  · the overlay (`pointHandleOverlay.ts`): the handles drawn into the
//    canvas's layer slot, by reference, never through React state.
//
// Everything here is in screen px, the surface's own space (the space the
// canvas's gesture hooks report: the container's top-left is 0,0), so the
// handles keep one size at every zoom and a finger's reach is the same on a
// line drawn small or large. The line's points come in whatever units the
// caller holds them in, with the one affine map that takes them to the
// screen; `cameraScreenMatrix` is that map for points in world cells.
//
// What the handles MEAN is the caller's: which points a line has, which of
// them may not move, which pieces offer a "+" and where, and what a grab
// does. The engine's model already has the undoable op for a moved point
// (`editSVGSegments`). Wiring these handles into Arrange for every drawn
// line is a later piece of its own.

/**
 * How far from a handle's centre a press still grabs it, in screen px: the
 * selection's corner handles' grab radius (CanvasSurface's
 * `HANDLE_HIT_RADIUS_PX`, which the suite holds this to), wider than any
 * handle so a fingertip catches it.
 */
export const POINT_HANDLE_HIT_RADIUS_PX = 18;

/**
 * How a point handle is lit. `selected` is the point in hand; `linked` is
 * a point that moves with it, wherever the caller's rules put one.
 */
export type PointHandleLit = 'none' | 'selected' | 'linked';

/**
 * One handle of a polyline, in screen px.
 *
 *  · `pinned` a point that does not move: a mark, never a handle to drag.
 *    The hit test still answers it, so a caller can decline it by name.
 *  · `point`  a point that moves, `index` into the line's points.
 *  · `insert` a "+" on piece `piece` (from point `piece` to point
 *    `piece + 1`). `part` is which of the piece's insert spans it stands
 *    in, in the order the caller gave them (0 when the piece has one).
 */
export type PointHandle =
  | { kind: 'pinned'; index: number; x: number; y: number }
  | { kind: 'point'; index: number; x: number; y: number; lit: PointHandleLit }
  | { kind: 'insert'; piece: number; part: number; x: number; y: number };

/**
 * A stretch of a piece that offers a "+" at its middle: from and to, as
 * fractions of the piece from its start (0) to its end (1). The stretch is
 * held to the minimum length on its own.
 */
export type InsertSpan = readonly [from: number, to: number];

/** One "+" at the middle of the whole piece: the default. */
export const INSERT_WHOLE_PIECE: readonly InsertSpan[] = [[0, 1]];

/** Two "+", one at the middle of each half of the piece. */
export const INSERT_PIECE_HALVES: readonly InsertSpan[] = [[0, 0.5], [0.5, 1]];

/** No "+" on the piece. */
export const INSERT_NONE: readonly InsertSpan[] = [];

/** What a caller says about its line beyond the points themselves. */
export interface PointHandleOptions {
  /**
   * The shortest stretch, in screen px, that offers a "+" at its middle.
   * A piece shorter than this on screen has no "+", so the "+" comes and
   * goes with the zoom. The caller's: each app sets its own.
   */
  minPiecePx: number;
  /** Is point `index` pinned? Default: the first and the last point. */
  pinned?: (index: number) => boolean;
  /** How point `index` is lit. Default: `'none'` for every point. */
  lit?: (index: number) => PointHandleLit;
  /**
   * The spans of piece `piece` that offer a "+". Default:
   * {@link INSERT_WHOLE_PIECE}. Return {@link INSERT_NONE} for a piece
   * that offers none, or spans of the caller's own; a span offers its "+"
   * only when it is at least `minPiecePx` long on screen. A module
   * constant, not a fresh array, keeps a frame from allocating one.
   */
  inserts?: (piece: number) => readonly InsertSpan[];
}

/**
 * The handles of the open polyline `points`, in screen px, listed along
 * the line: each point, then the "+" of the piece after it. `toScreen`
 * maps the points' units to screen px; lengths are measured after it, so
 * a map that turns or scales the line is measured as drawn.
 */
export function layoutPointHandles(
  points: readonly (readonly [number, number])[],
  toScreen: Mat2D,
  options: PointHandleOptions,
): PointHandle[] {
  const count = points.length;
  const last = count - 1;
  const isPinned = options.pinned ?? ((i: number) => i === 0 || i === last);
  const screen = points.map(([x, y]) => matApplyPoint(toScreen, x, y));
  const out: PointHandle[] = [];
  for (let i = 0; i < count; i++) {
    const [x, y] = screen[i];
    if (isPinned(i)) out.push({ kind: 'pinned', index: i, x, y });
    else out.push({ kind: 'point', index: i, x, y, lit: options.lit ? options.lit(i) : 'none' });
    if (i === last) break;
    const [bx, by] = screen[i + 1];
    const dx = bx - x;
    const dy = by - y;
    const length = Math.hypot(dx, dy);
    const spans = options.inserts ? options.inserts(i) : INSERT_WHOLE_PIECE;
    for (let part = 0; part < spans.length; part++) {
      const [from, to] = spans[part];
      const spanPx = Math.abs(to - from) * length;
      if (!(spanPx > 0) || spanPx < options.minPiecePx) continue;
      const mid = (from + to) / 2;
      out.push({ kind: 'insert', piece: i, part, x: x + dx * mid, y: y + dy * mid });
    }
  }
  return out;
}

/** The least a hit test reads of a handle: a caller's own handle type passes as it is. */
export interface HandleAt {
  readonly kind: string;
  readonly x: number;
  readonly y: number;
}

/**
 * The handle a press at screen (x, y) grabs, or null when none is within
 * `radiusPx` (inclusive). The nearest wins. At an equal distance a handle
 * of any other kind wins over an `insert`, so a point is never lost under
 * a "+"; between two of the same standing, the first listed wins. Generic,
 * so a caller may hand in its own handle list, as long as it spells its
 * "+" as `insert` and leaves out what may never be grabbed.
 */
export function hitPointHandle<H extends HandleAt>(
  handles: readonly H[],
  x: number,
  y: number,
  radiusPx: number = POINT_HANDLE_HIT_RADIUS_PX,
): H | null {
  const r2 = radiusPx * radiusPx;
  let best: H | null = null;
  let bestD2 = Infinity;
  for (const h of handles) {
    const dx = h.x - x;
    const dy = h.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 > r2) continue;
    if (d2 < bestD2 || (d2 === bestD2 && best?.kind === 'insert' && h.kind !== 'insert')) {
      best = h;
      bestD2 = d2;
    }
  }
  return best;
}

const cameraScratch = new Float64Array(6);

/**
 * World cells to screen px at `camera` over `viewport`, as a matrix: the
 * map `worldToScreen` applies, for a caller that composes it with a map of
 * its own (a line held in some local frame) before laying out handles.
 */
export function cameraScreenMatrix(camera: Camera, viewport: Viewport): Mat2D {
  cameraMatrixInto(cameraScratch, 0, camera, viewport, 1);
  const [a, b, c, d, e, f] = cameraScratch;
  return { a, b, c, d, e, f };
}
