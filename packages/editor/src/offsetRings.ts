import { drawnLeafOf } from './drawnPose';
import {
  copyRunName, sceneRunOf, steppedCopyInk, transformGhostId, TRANSFORM_COPIES_MAX,
  type CopyRunInk, type SessionEntry, type TransformGhost,
} from './editorSession';
import { graphOf } from './transformGestures';
import { applyCompOps, detachFromGroup, findItem, isItemLocked, SCENE_ADAPTERS } from '@/engine/compositionOps';
import { computeSVGBbox, getNode, mapSegments, worldMatrix } from '@/engine/sceneGraph';
import { offsetOutline, offsetSource, type OffsetSide, type OffsetSource } from '@/engine/pathOffset';
import { roundPathCorners, svgStrokeRadiusCells } from '@/engine/svgStroke';
import { svgIsFilled } from '@/engine/svgPathBuilder';
import { reverseSegment } from '@/engine/compositionArcMath';
import type { CompositionState, CompUndoEntry, PathSegment, SVGObject } from '@/engine/types';

// The Offset page's rings (editor-ui OffsetBar): shapes standing a fixed
// distance off a vector's edge, each as far past the one before. The
// geometry of one is engine/pathOffset.ts; here is which rings a request
// asks for, what they wear and where they go, for the press
// (buildOffsetCopies) and for the ghosts of it (offsetGhosts) alike.
//
// A ring of a long pencil line takes a few milliseconds to work out and a
// request is up to 24 of them, so they are kept (OffsetRings): the ghosts
// work out what is missing a few milliseconds at a time, a drag that comes
// back to a distance finds its rings made, and the press finds them all.

/** The Offset page's request (editor-ui OffsetCopiesSpec). */
export interface OffsetCopies extends CopyRunInk {
  count: number;
  side: OffsetSide;
  /** Cells between one ring and the next, and to the first. */
  distance: number;
}

/** The most path kept in rings, in segments: past it the rings the request
 *  in hand does not use are let go. A segment is some 200 bytes. */
const KEPT_SEGMENTS = 30_000;

/** One shape's outline, and the rings of it already worked out. */
interface ShapeRings {
  /** The shape as drawn: its corners rounded, posed on the page. */
  outline: PathSegment[];
  source: OffsetSource;
  rings: Map<string, PathSegment[] | null>;
}

/** The rings worked out so far, by shape. Holds a shape until it changes. */
export class OffsetRings {
  private shapes = new Map<string, ShapeRings>();
  private segments = 0;

  /** The shape's outline and rings, new ones if it has moved or changed. */
  shape(state: CompositionState, id: string): ShapeRings | null {
    const outline = outlineOf(state, id);
    if (!outline) return null;
    const held = this.shapes.get(id);
    if (held && sameSegments(held.outline, outline)) return held;
    const fresh: ShapeRings = { outline, source: offsetSource(outline), rings: new Map() };
    this.shapes.set(id, fresh);
    return fresh;
  }

  /** The ring `distance` off the shape; null when there is none there. */
  ring(shape: ShapeRings, side: OffsetSide, distance: number): PathSegment[] | null {
    const key = ringKey(side, distance);
    const held = shape.rings.get(key);
    if (held !== undefined) return held;
    const made = offsetOutline(shape.source, distance, side);
    shape.rings.set(key, made);
    this.segments += made?.length ?? 0;
    return made;
  }

  has(shape: ShapeRings, side: OffsetSide, distance: number): boolean {
    return shape.rings.has(ringKey(side, distance));
  }

  /** Let go of what `spec` over `ids` does not use, once there is too much. */
  trim(ids: readonly string[], spec: OffsetCopies): void {
    if (this.segments <= KEPT_SEGMENTS) return;
    const wanted = new Set(Array.from(
      { length: ringCount(spec) + 2 }, (_, i) => ringKey(spec.side, ringDistance(spec, i)),
    ));
    this.segments = 0;
    for (const [id, shape] of this.shapes) {
      if (!ids.includes(id)) { this.shapes.delete(id); continue; }
      for (const [key, ring] of shape.rings) {
        if (wanted.has(key)) this.segments += ring?.length ?? 0;
        else shape.rings.delete(key);
      }
    }
  }
}

const ringKey = (side: OffsetSide, distance: number): string => `${side}:${Math.round(distance * 1000)}`;

/** How far the i-th ring stands, to the thousandth, so that a ring two
 *  settings share is one ring. */
const ringDistance = (spec: OffsetCopies, i: number): number => Math.round(spec.distance * i * 1000) / 1000;

function ringCount(spec: OffsetCopies): number {
  const count = Math.min(TRANSFORM_COPIES_MAX, Math.floor(spec.count));
  return Number.isFinite(count) && count >= 1 && spec.distance > 0 ? count : 0;
}

function sameSegments(a: readonly PathSegment[], b: readonly PathSegment[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((s, i) => {
    const t = b[i];
    return s.start[0] === t.start[0] && s.start[1] === t.start[1]
      && s.end[0] === t.end[0] && s.end[1] === t.end[1]
      && (s.kind === 'arc'
        ? t.kind === 'arc' && s.center[0] === t.center[0] && s.center[1] === t.center[1]
        : t.kind === 'line');
  });
}

/** Whether a node can be offset: an unlocked vector that is not a repeating
 *  tiling, which has no outline of its own. */
export function canOffset(state: CompositionState, id: string): boolean {
  const ref = findItem(state, id);
  return ref?.kind === 'svg' && ref.item.tileMode !== 'repeat' && !isItemLocked(state, id);
}

/** A vector's outline where it is drawn: every colour's path of it, its
 *  corners as round as its Stroke page has them, through its own turn and
 *  its groups'. */
function outlineOf(state: CompositionState, id: string): PathSegment[] | null {
  if (!canOffset(state, id)) return null;
  const graph = graphOf(state);
  const node = getNode(graph, id);
  if (!node?.localSegments) return null;
  const svg = node.content as SVGObject;
  // A shape with colour parts draws those instead of its own path, and a
  // filled part lies on the same path as its outline: one of each segment.
  const parts = node.localSubpaths?.length
    ? node.localSubpaths.map((sub) => sub.segments) : [node.localSegments];
  const radius = svgStrokeRadiusCells(svg);
  const drawn = onceEach(parts.flatMap((segs) => roundPathCorners(segs, radius)));
  return mapSegments(drawn, worldMatrix(graph, id));
}

/** The segments with a repeat of one, either way round, left out. */
function onceEach(segments: readonly PathSegment[]): PathSegment[] {
  const seen = new Set<string>();
  return segments.filter((s) => {
    const a = s.start.join();
    const b = s.end.join();
    const key = `${a < b ? `${a}:${b}` : `${b}:${a}`}:${s.kind === 'arc' ? s.center.join() : ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The rings a request gives one shape, nearest first, and whether that is
 *  all of them: one not made yet is worked out only if `mayWork` says so,
 *  asked before each. Two empty places in a row are the middle of the shape; one alone
 *  is a ring the geometry could not close, and is passed over. */
function ringsOf(
  cache: OffsetRings, shape: ShapeRings, spec: OffsetCopies, mayWork?: () => boolean,
): { rings: PathSegment[][]; done: boolean } {
  const rings: PathSegment[][] = [];
  let empty = 0;
  for (let i = 1; i <= ringCount(spec); i++) {
    const d = ringDistance(spec, i);
    if (mayWork && !cache.has(shape, spec.side, d) && !mayWork()) {
      return { rings, done: false };
    }
    const ring = cache.ring(shape, spec.side, d);
    if (ring) { rings.push(ring); empty = 0; continue; }
    empty += 1;
    if (spec.side === 'inside' && empty === 2) break;
  }
  return { rings, done: true };
}

/** One ring as an object: the original's look on the ring's path. What
 *  belonged to the original's own path is left off it (its colour parts, its
 *  ends, the brushwork on it, the rounding already in the ring). */
function ringObject(
  from: SVGObject, segments: PathSegment[], id: string, i: number, count: number, spec: OffsetCopies,
): SVGObject {
  const adapter = SCENE_ADAPTERS.find((a) => a.kind === 'svg')!;
  const copy = adapter.cloneItem(from as never) as SVGObject;
  detachFromGroup(copy, 'svg');
  for (const key of RING_DROPS) delete copy[key];
  if (copy.stroke) {
    const { radius: _baked, ...stroke } = copy.stroke;
    copy.stroke = stroke;
  }
  copy.id = id;
  copy.name = copyRunName('svg', from, i);
  copy.segments = segments;
  Object.assign(copy, computeSVGBbox(segments));
  return steppedCopyInk(copy, 'svg', i, count, spec) as SVGObject;
}

const RING_DROPS = [
  'shapeKind', 'subpaths', 'localSubpaths', 'locked', 'hidden', 'angleDeg', 'shear', 'endpoints',
  'paintOverlay', 'lineDirection', 'creationBox', 'isMask', 'isPatternFill', 'patternFileId',
  'segmentOverrides', 'preGroupName', 'identityCellX', 'identityCellY',
] as const satisfies readonly (keyof SVGObject)[];

/**
 * Create (the Offset page): the rings of every vector in the selection, one
 * undo step. Each is a loose object beside its original: rings outside it
 * go behind it, the widest furthest back, and rings inside it in front, so
 * a filled run shows as bands. Null when there is nothing to lay down.
 */
export function buildOffsetCopies(
  state: CompositionState, ids: readonly string[], spec: OffsetCopies, cache = new OffsetRings(),
): SessionEntry | null {
  const adapter = SCENE_ADAPTERS.find((a) => a.kind === 'svg')!;
  const entry: CompUndoEntry = [];
  let cur = state;
  for (const id of ids) {
    const shape = cache.shape(state, id);
    const ref = findItem(state, id);
    if (!shape || ref?.kind !== 'svg') continue;
    const { rings } = ringsOf(cache, shape, spec);
    const run = sceneRunOf(cur, [id]);
    const ops: CompUndoEntry = rings.map((ring, k) => ({
      op: 'placeObject',
      kind: 'svg',
      item: ringObject(ref.item, ring, adapter.mintId(), k + 1, rings.length, spec),
      // Each outside ring goes under the one before it, each inside one over.
      sceneOrderIndex: spec.side === 'outside' ? run.first : run.last + 1 + k,
    }));
    cur = applyCompOps(cur, ops);
    entry.push(...ops);
  }
  return entry.length > 0 ? { entry } : null;
}

/** Work out a request's rings until `until` (a `performance.now()`), for a
 *  later call to find made, and one at least: a frame whose time went on
 *  reading the shapes would otherwise get no further, nor the next. True
 *  once there are none left to make. */
export function workOutRings(
  state: CompositionState, ids: readonly string[], spec: OffsetCopies, cache: OffsetRings, until: number,
): boolean {
  let began = false;
  const mayWork = () => {
    if (began) return performance.now() < until;
    began = true;
    return true;
  };
  return ids.every((id) => {
    const shape = cache.shape(state, id);
    return !shape || ringsOf(cache, shape, spec, mayWork).done;
  });
}

/** What the canvas shows of a request before it is pressed. */
export interface OffsetPreview {
  ghosts: TransformGhost[];
  /** Whether every ring is in it. */
  done: boolean;
  /** How many rings the shape had room for, once it is known; not said of
   *  several shapes at once, which may each have room for a different number. */
  fit?: number;
}

/**
 * The ghosts of {@link buildOffsetCopies}, back to front, with the rings
 * there was time for before `until`. The ghosts lie over the page, where
 * the rings will be laid in under their original, so a filled one is shown
 * as the band of it that will be seen: less the ring it has in front of it.
 */
export function offsetGhosts(
  state: CompositionState, ids: readonly string[], spec: OffsetCopies, cache: OffsetRings, until?: number,
): OffsetPreview {
  cache.trim(ids, spec);
  const mayWork = until === undefined ? undefined : () => performance.now() < until;
  const out: OffsetPreview = { ghosts: [], done: true };
  for (const id of ids) {
    const shape = cache.shape(state, id);
    const ref = findItem(state, id);
    if (!shape || ref?.kind !== 'svg') continue;
    const { rings, done } = ringsOf(cache, shape, spec, mayWork);
    out.done = out.done && done;
    if (done && ids.length === 1) out.fit = rings.length;
    const count = done ? rings.length : ringCount(spec);
    const filled = svgIsFilled(ref.item) || !!ref.item.patternFill;
    const outside = spec.side === 'outside';
    const ghosts = rings.map((ring, k): TransformGhost => {
      const front = outside ? (k === 0 ? shape.source.filled.flat() : rings[k - 1]) : rings[k + 1];
      const path = filled && front ? [...ring, ...front.map(reverseSegment)] : ring;
      const item = ringObject(ref.item, path, transformGhostId(id, k + 1), k + 1, count, spec);
      return { kind: 'svg', drawn: drawnLeafOf('svg', item) };
    });
    out.ghosts.push(...(outside ? ghosts.reverse() : ghosts));
  }
  return out;
}
