import {
  CompositionFigure,
  CompositionState,
  CompUndoEntry,
  PathSegment,
  SVGObject,
} from './types';
import { chainSegmentsLoops, isClosedPath } from './compositionArcMath';
import { booleanRegionContours, type RegionOp } from './outlineUnion';
import {
  applyCompOps,
  buildRemoveObjectOps,
  computeSVGBbox,
  clonePathSegment,
  mergeIdsIntoSceneOrder,
  reflowSceneOrderForGroups,
} from './compositionOps';
import { spentSourceLook } from './compositionMergeObjects';
import { findPatternFillInfo } from './patternFill';
import { graphOf } from './sceneHitFrame';
import { worldSegments } from './sceneGraph';
import { nextFigureName, nextGroupName } from './sceneOutlineHelpers';

/**
 * The boolean family: combine overlapping closed shapes into ONE closed
 * shape, by what they fill. Union is what any of them fills; Subtract what
 * the back-most fills and none in front of it does; Intersect what all of
 * them fill; Exclude what an odd number of them fill (of two shapes, either
 * but not both). Distinct from Join (engine/compositionJoin.ts), which only
 * concatenates strokes end-to-end, and from Merge
 * (engine/compositionMergeObjects.ts), which makes one object of several
 * and resolves nothing.
 *
 * The heavy lifting lives in `booleanRegionContours` (engine/outlineUnion.ts):
 * given each shape's closed loops it returns the region's clean
 * non-self-intersecting contours — outer loops (CW, +area) first, then holes
 * (CCW, −area) — rendered correctly with `fill-rule="nonzero"`. Arcs stay
 * exact. A region in several pieces is still one object: a compound path.
 *
 * A shape is read where it is DRAWN ({@link drawnOutline}): its free turn
 * and a group's stretch are in the outline combined, so a shape turned by
 * the Rotate slider is cut where it shows and not where its stored points
 * lie.
 *
 * What the result wears is one source's look (`spentSourceLook`, the rule
 * a merge hands its own on by): the FRONT-MOST source's, but for Subtract,
 * where the shapes in front are only cutters and what is left is the
 * back-most shape, so it keeps that shape's. It stands at the back-most
 * source's place in the paint order, as a merge's object does, and in the
 * group every source was in, where one still stands.
 *
 * A selection may contain *pattern fills* of the old kind — a closed mask
 * shape (`isPatternFill`) grouped with a sibling `tileMode:'repeat'` figure
 * (see `engine/patternFill.ts`). The operation runs on the mask outlines;
 * the result's fill follows one rule: when EVERY shape is pattern-filled it
 * adopts the pattern of the shape it takes after (tile params + background
 * fill + paint, kept world-anchored); a mixed selection drops all pattern
 * fills. A shape's own `patternFill` (the Pattern page's) is part of its
 * look and comes with it.
 */

/** The four operations ({@link RegionOp}, by the name a selection knows them). */
export type BooleanOp = RegionOp;

/** The operations in the order a menu lists them. */
export const BOOLEAN_OPS: readonly BooleanOp[] = ['union', 'subtract', 'intersect', 'exclude'];

/**
 * Whether a vector is a closed shape the family can combine: every chain of
 * its path closes, it is not a repeating tiling (a tiling is not an
 * outline), it draws in one look (a shape in colour parts has no one look
 * to hand on, nor one outline: it draws its parts), and it is not the mask
 * of a group, which clips what stands beside it — but a pattern fill's
 * mask, which IS the shape.
 */
export function isBooleanShape(svg: SVGObject): boolean {
  if (svg.tileMode === 'repeat') return false; // pattern tiles aren't simple outlines
  if (svg.subpaths && svg.subpaths.length > 0) return false;
  if (svg.isMask && !svg.isPatternFill) return false;
  return isClosedPath(svg.segments);
}

/** True when every item is a closed shape ({@link isBooleanShape}) and there are ≥2 of them. */
export function canUnion(items: readonly SVGObject[]): boolean {
  return items.length >= 2 && items.every(isBooleanShape);
}

/**
 * One shape's outline where it is drawn, as the closed loops its fill is
 * painted in. A shape's stored points ARE where it is drawn, quarter turns
 * and its groups' moves baked in, unless it carries a free turn or a lean:
 * those are layered at render time, and read here through the scene graph
 * as the canvas reads them (a lean flattens its arcs, as it does on
 * screen). Null when the path does not close.
 *
 * The loops keep the way the stored path turns, which is the way its fill
 * is painted: a hole stays a hole.
 */
function drawnOutline(state: CompositionState, svg: SVGObject): PathSegment[] | null {
  const drawn = svg.angleDeg || svg.shear ? worldSegments(graphOf(state), svg.id) : [];
  const loops = chainSegmentsLoops(drawn.length > 0 ? drawn : svg.segments.map(clonePathSegment));
  return loops ? loops.flat() : null;
}

/** The sources back to front, as the scene paints them. */
function backToFront(state: CompositionState, sources: readonly SVGObject[]): SVGObject[] {
  const rank = new Map(state.sceneOrder.map((id, i) => [id, i]));
  return sources
    .map((svg, i) => ({ svg, at: rank.get(svg.id) ?? state.sceneOrder.length + i }))
    .sort((a, b) => a.at - b.at)
    .map((s) => s.svg);
}

/** The combined outline, and the source the result takes after. */
interface BooleanGeometry {
  segments: PathSegment[];
  bbox: { cellX: number; cellY: number; cellWidth: number; cellHeight: number };
  /** The source whose look the result wears: the shape Subtract cuts, the
   *  back-most; for every other operation the front-most. */
  look: SVGObject;
}

/**
 * Shared geometric core: combine the shape outlines and pick the source the
 * result takes after. `'empty'` when the operation leaves nothing (shapes
 * that do not overlap intersected, a shape cut by a larger one over it);
 * null when the inputs can't be combined at all.
 */
function computeBooleanGeometry(
  state: CompositionState,
  shapes: readonly SVGObject[],
  op: BooleanOp,
): BooleanGeometry | 'empty' | null {
  if (!canUnion(shapes)) return null;
  const sources = backToFront(state, shapes);
  const outlines: PathSegment[][] = [];
  for (const svg of sources) {
    const outline = drawnOutline(state, svg);
    if (!outline) return null;
    outlines.push(outline);
  }
  const segments = booleanRegionContours(outlines, op);
  if (!segments) return null;
  if (segments.length === 0) return 'empty';
  if (!isClosedPath(segments)) return null;
  return {
    segments,
    bbox: computeSVGBbox(segments),
    look: op === 'subtract' ? sources[0] : sources[sources.length - 1],
  };
}

/** Build the result SVGObject (the combined outline), in the look of the
 *  source it takes after. Whatever fill that source carries comes with it:
 *  a pattern fill's mask reads as unfilled, and its solid colour is the
 *  tiles' background. */
function buildResultShape(geom: BooleanGeometry, suffix: string): SVGObject {
  return {
    id: `svg_${Date.now()}_${suffix}`,
    segments: geom.segments,
    ...spentSourceLook(geom.look, true),
    ...geom.bbox,
  };
}

/** The id's tail by operation, so a result's id says how it was made. */
const RESULT_SUFFIX: Record<BooleanOp, string> = {
  union: 'un', subtract: 'sb', intersect: 'ix', exclude: 'xc',
};

/**
 * Build the undo entry that replaces `sourceSVGs` with their geometric union.
 * Returns null if the inputs can't be unioned or the result is empty.
 * The result inherits stroke color + fill from the top-most source.
 *
 * SVG-only fast path (no pattern fills): a single `unionObjects` op.
 */
export function buildUnionFromSources(
  state: CompositionState,
  sourceSVGs: SVGObject[],
  sourceSVGIndices: number[],
): CompUndoEntry | null {
  const geom = computeBooleanGeometry(state, sourceSVGs, 'union');
  if (!geom || geom === 'empty') return null;
  const result = buildResultShape(geom, RESULT_SUFFIX.union);
  return [{
    op: 'unionObjects',
    sourceSVGs,
    sourceSVGIndices,
    result,
    resultInsertIndex: sourceSVGIndices[0] ?? 0,
    oldSceneOrder: state.sceneOrder.slice(),
  }];
}

/**
 * The closed shapes a selection resolves to, plus the pattern-fill
 * bookkeeping needed to rebuild/dissolve fills. A pattern fill of the old
 * kind selects as a group (mask + tiled figure), so the tiled figures are
 * folded into their mask shape rather than counted as separate objects.
 */
interface BooleanSelection {
  valid: boolean;
  shapes: SVGObject[];                 // the closed mask/plain shapes to combine
  sourceFigureIds: string[];           // tiled figures backing selected pattern fills
  patternFigureByShape: Map<string, string>; // shape id → its tiled figure id
  allPatternFilled: boolean;           // every shape is a pattern fill
}

/**
 * Resolve a raw selection into the closed shapes to combine. Handles
 * pattern-fill groups: the mask is the shape, its sibling
 * `tileMode:'repeat'` figure is consumed (not a shape). Marks `valid=false`
 * when the selection holds anything that is not one of the two: a shape the
 * family cannot take ({@link isBooleanShape}), a plain figure, an orphan
 * tiled figure whose mask isn't selected, or any id that is no vector at
 * all — an image, a text, a pattern, brushwork, a thing of the host's own.
 * Nothing selected is ever left behind by an operation that spends the
 * selection.
 */
function resolveBooleanSelection(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
): BooleanSelection {
  const invalid: BooleanSelection = {
    valid: false, shapes: [], sourceFigureIds: [],
    patternFigureByShape: new Map(), allPatternFilled: false,
  };
  const shapes: SVGObject[] = [];
  const sourceFigureIds: string[] = [];
  const patternFigureByShape = new Map<string, string>();
  // Tiled figures that belong to a selected pattern fill (consumed, not shapes).
  const consumedFigureIds = new Set<string>();
  let patternCount = 0;

  for (const svg of state.svgObjects) {
    if (!selectedIds.has(svg.id)) continue;
    if (!isBooleanShape(svg)) return invalid;
    shapes.push(svg);
    if (svg.isPatternFill) {
      const info = findPatternFillInfo(state, svg.id);
      if (!info) return invalid; // flagged pattern fill with no tiled sibling
      patternCount++;
      patternFigureByShape.set(svg.id, info.figureId);
      sourceFigureIds.push(info.figureId);
      consumedFigureIds.add(info.figureId);
    }
  }

  // Every selected figure must be a tiled member consumed by a selected mask;
  // any other figure (plain sprite, orphan tile) disqualifies the selection.
  let figures = 0;
  for (const fig of state.figures) {
    if (!selectedIds.has(fig.id)) continue;
    if (!consumedFigureIds.has(fig.id)) return invalid;
    figures++;
  }
  // …and those are everything selected.
  if (shapes.length + figures !== selectedIds.size) return invalid;

  return {
    valid: shapes.length >= 2,
    shapes,
    sourceFigureIds,
    patternFigureByShape,
    allPatternFilled: patternCount === shapes.length && shapes.length >= 2,
  };
}

/** True when the given selection can be combined: ≥2 closed shapes
 *  ({@link isBooleanShape}), possibly pattern fills, and nothing else. The
 *  same answer for all four operations — whether one of them leaves anything
 *  is {@link booleanLeavesNothing}'s to say. */
export function canBooleanSelection(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
): boolean {
  return resolveBooleanSelection(state, selectedIds).valid;
}

/** True when `op` would leave nothing of a selection that can be combined:
 *  shapes that do not overlap intersected, a shape cut by a larger one over
 *  it. Why a press that built no entry built none. */
export function booleanLeavesNothing(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
  op: BooleanOp,
): boolean {
  const sel = resolveBooleanSelection(state, selectedIds);
  return sel.valid && computeBooleanGeometry(state, sel.shapes, op) === 'empty';
}

/**
 * The innermost group every source is in that still stands once they are
 * spent — the group the result belongs in, a frame's shapes staying the
 * frame's. Undefined when they share none, or shared only groups the
 * removal emptied.
 */
function sharedStandingGroup(
  state: CompositionState,
  cleaned: CompositionState,
  sources: readonly SVGObject[],
): string | undefined {
  const parentOf = new Map(state.groups.map((g) => [g.id, g.parentGroupId]));
  /** A source's groups, innermost first. */
  const chainOf = (groupId: string | undefined): string[] => {
    const chain: string[] = [];
    for (let g = groupId; g && !chain.includes(g); g = parentOf.get(g)) chain.push(g);
    return chain;
  };
  let shared = chainOf(sources[0].groupId);
  for (const svg of sources.slice(1)) {
    const chain = new Set(chainOf(svg.groupId));
    shared = shared.filter((g) => chain.has(g));
  }
  const standing = new Set(cleaned.groups.map((g) => g.id));
  return shared.find((g) => standing.has(g));
}

/** Clone the pattern fill's tiled figure onto the combined result's bbox,
 *  axis-aligned. Tile params (key/file/resolution/tile size) are preserved; the
 *  tile offsets phase-match the source's world tile grid so the pattern doesn't
 *  jump (unless the source is rotated/mirrored, where we centre instead). */
function buildUnionTiledFigure(
  src: CompositionFigure,
  bbox: { cellX: number; cellY: number; cellWidth: number; cellHeight: number },
  figureId: string,
  name: string,
): CompositionFigure {
  const tileWidthL0 = src.tileWidthL0 ?? bbox.cellWidth;
  const tileHeightL0 = src.tileHeightL0 ?? bbox.cellHeight;
  const axisAligned = (src.rotation ?? 0) === 0 && !src.mirrorH && !src.mirrorV;
  const srcOffX = src.tileOffsetXL0 ?? 0;
  const srcOffY = src.tileOffsetYL0 ?? 0;
  const tileOffsetXL0 = axisAligned
    ? srcOffX - (bbox.cellX - src.cellX) // keep world tile lines fixed
    : (bbox.cellWidth - tileWidthL0) / 2;
  const tileOffsetYL0 = axisAligned
    ? srcOffY - (bbox.cellY - src.cellY)
    : (bbox.cellHeight - tileHeightL0) / 2;
  return {
    id: figureId,
    figureKey: src.figureKey,
    name,
    cellX: bbox.cellX,
    cellY: bbox.cellY,
    cellWidth: bbox.cellWidth,
    cellHeight: bbox.cellHeight,
    resolutionX: src.resolutionX,
    resolutionY: src.resolutionY,
    tileMode: 'repeat',
    tileWidthL0,
    tileHeightL0,
    tileOffsetXL0,
    tileOffsetYL0,
    ...(src.fileId ? { fileId: src.fileId } : {}),
    ...(src.placementLevel != null ? { placementLevel: src.placementLevel } : {}),
  };
}

/**
 * Build the undo entry for combining a selection by `op`, handling pattern
 * fills: one `replaceScene` snapshot that removes every source (and, for a
 * pattern fill of the old kind, its tiled figure and its group), inserts the
 * combined shape where the back-most source stood, in the group the sources
 * shared if one still stands ({@link sharedStandingGroup}), and — when EVERY shape was pattern-filled —
 * re-creates a pattern fill on the result from the shape it takes after
 * (tiled figure + group + flags). Returns the entry plus the combined
 * shape's id (so the caller can select it — the `replaceScene` op doesn't
 * update selection). Null when the selection can't be combined, or the
 * operation leaves nothing ({@link booleanLeavesNothing}).
 */
export function buildBooleanEntry(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
  op: BooleanOp,
): { entry: CompUndoEntry; resultId: string } | null {
  const sel = resolveBooleanSelection(state, selectedIds);
  if (!sel.valid) return null;
  const geom = computeBooleanGeometry(state, sel.shapes, op);
  if (!geom || geom === 'empty') return null;

  // Remove every source mask and every tiled figure; a group the removal
  // empties is pruned by buildRemoveObjectOps (undo restores it).
  const removeIds = [...sel.shapes.map(s => s.id), ...sel.sourceFigureIds];
  const cleaned = applyCompOps(state, buildRemoveObjectOps(state, removeIds));

  // The combined shape joins the group the sources shared, where one still
  // stands: a leaf's membership is its `groupId` and nothing else, its
  // stored points being where it is drawn whatever the group's pose.
  const groupId = sharedStandingGroup(state, cleaned, sel.shapes);
  const result: SVGObject = {
    ...buildResultShape(geom, RESULT_SUFFIX[op]),
    ...(groupId ? { groupId } : null),
  };

  // Insert it at the back-most source's z-slot. Shapes from several groups
  // leave the result loose, and a group whose run it landed in is drawn
  // back together.
  const allSourceIds = new Set(removeIds);
  let next: CompositionState = reflowSceneOrderForGroups({
    ...cleaned,
    svgObjects: [...cleaned.svgObjects, result],
    sceneOrder: mergeIdsIntoSceneOrder(state.sceneOrder, allSourceIds, result.id),
  });

  if (sel.allPatternFilled) {
    // Adopt the pattern fill of the shape the result takes after.
    const lookFigureId = sel.patternFigureByShape.get(geom.look.id);
    const srcFigure = lookFigureId
      ? state.figures.find(f => f.id === lookFigureId)
      : undefined;
    if (srcFigure) {
      const figureId = `fig_${Date.now()}_${RESULT_SUFFIX[op]}`;
      const tiled = buildUnionTiledFigure(
        srcFigure, geom.bbox, figureId, nextFigureName(next.figures, 'Pattern'),
      );
      // Figure paints just under the mask outline.
      const maskIdx = next.sceneOrder.indexOf(result.id);
      const order = next.sceneOrder.slice();
      order.splice(maskIdx < 0 ? order.length : maskIdx, 0, figureId);
      const withFigure: CompositionState = {
        ...next,
        figures: [...next.figures, tiled],
        sceneOrder: order,
      };
      const grouped = applyCompOps(withFigure, [{
        op: 'groupFigures',
        figureIds: [figureId, result.id],
        groupId: `grp_${Date.now()}_${RESULT_SUFFIX[op]}`,
        groupName: nextGroupName(withFigure.figures),
      }]);
      // Flag the result as a pattern fill (its solid fillColor — inherited
      // from the shape it takes after — is preserved as the tile background).
      next = {
        ...grouped,
        svgObjects: grouped.svgObjects.map(s => s.id === result.id
          ? { ...s, isMask: true as const, isPatternFill: true as const }
          : s),
      };
    }
  }

  return {
    entry: [
      {
        op: 'replaceScene',
        oldFigures: state.figures, newFigures: next.figures,
        oldSVGObjects: state.svgObjects, newSVGObjects: next.svgObjects,
        oldImages: state.images ?? [], newImages: next.images ?? [],
        oldGroups: state.groups, newGroups: next.groups,
        oldSceneOrder: state.sceneOrder, newSceneOrder: next.sceneOrder,
      },
    ],
    resultId: result.id,
  };
}
