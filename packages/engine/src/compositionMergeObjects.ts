import {
  CompositionState,
  CompUndoEntry,
  PaintObject,
  PathSegment,
  SVGObject,
  SVGSubpath,
} from './types';
import { segmentsAsDrawn } from './compositionArcMath';
import {
  applyCompOps,
  buildRemoveObjectOps,
  clonePathSegment,
  computeSVGBbox,
  mergeIdsIntoSceneOrder,
} from './compositionOps';
import { canMergePaintObjects, mergePaintObjects, mintPaintObjectId } from './paintObject';
import { patternSVGView } from './patternObjectRender';
import { positivelyWoundSegments, svgIsFilled, svgIsStroked } from './svgPathBuilder';
import { tintFillToPaint } from './imageTintFill';

/**
 * Merge (flatten): make ONE svg object out of several. A structural operation
 * — after it the scene outline holds one row where it held five, and that row
 * selects, transforms and moves as a single thing.
 *
 * NOT a boolean shape operation. The boolean family (union / subtract /
 * intersect / exclude — see `compositionGeometricUnion.ts`) resolves the
 * OVERLAPS of closed regions into a new region, and asks its sources to BE
 * regions. Merge asks nothing of its sources' geometry: every segment
 * survives exactly where it was, open or closed, overlapping or scattered.
 * Two crossing lines merge into one object holding two crossing lines; a
 * boolean union of them is meaningless.
 *
 * What survives: every source's geometry. What it wears: the FRONT-MOST
 * source's style — the first row of the Scene Outline, which lists front to
 * back. Its stroke color and width/dash (a width of 0, the Fill bar's "no
 * outline", included), its fill in whichever field carries it (the Fill bar's
 * `fill`, a flattened `fillPaint`, the legacy `fillColor`), its pattern fill,
 * effects, opacity, fade and name ({@link spentSourceLook}). Merge two filled, outline-less shapes and you get
 * one filled, outline-less shape; the fill paints every loop the merged
 * geometry closes (`buildClosedFillPathD`), and a loose line simply has no
 * interior to paint. Paint overlays are dropped: they are laid over one box
 * and have no meaning stretched across a new one.
 *
 * The exception is a front-most source that already draws in SEVERAL colors
 * through `subpaths` (a previous merge from before the style rule, a join of
 * differently colored objects, a baked rig or pattern). It has no one style
 * to hand on, so each source keeps its own stroke color and solid fill as
 * sub-paths, the per-color mechanism join uses.
 *
 * What CAN merge besides svg objects: a pattern object, which joins as the
 * svg view it already bakes to (see resolveMergeSelection). The result is an
 * ordinary vector, so the tile grid is spent along with it.
 *
 * What cannot merge: a REPEATING tiling — a pattern object in repeat mode, a
 * pattern-filled mask, a legacy tiled vector — because a tiling is not an
 * outline and flattening one would collapse it to a single tile. Nor, at the
 * selection level, text, images or figures: those are not svg objects, and a
 * merge that quietly left one behind would read as a bug.
 */

/** A source's segments in the space they are DRAWN in (`segmentsAsDrawn`:
 *  free rotation is layered at render time about the bbox center). The
 *  merged object has one geometry and no per-source angle to layer, so the
 *  angle is baked here — otherwise a twisted shape would snap upright the
 *  moment it merged. Fresh copies, the merge's to keep. */
function drawnSegments(svg: SVGObject, segments: readonly PathSegment[]): PathSegment[] {
  return segmentsAsDrawn(svg, segments.map(clonePathSegment));
}

/** The colored sub-paths one source contributes. Its solid fill comes first
 *  (fill sub-paths render beneath stroked ones), then its stroke — or its own
 *  sub-paths, when it already carries them (a previous merge, or a join of
 *  different-colored objects). */
function subpathsForSource(svg: SVGObject): SVGSubpath[] {
  const out: SVGSubpath[] = [];
  const fillColor = svgSolidFillColor(svg);
  if (fillColor) {
    out.push({ segments: drawnSegments(svg, svg.segments), color: fillColor, fill: true });
  }
  if (svg.subpaths && svg.subpaths.length > 0) {
    for (const sub of svg.subpaths) {
      out.push({
        segments: drawnSegments(svg, sub.segments),
        color: { ...sub.color },
        ...(sub.fill ? { fill: true as const } : null),
        ...(sub.ink ? { ink: true as const } : null),
      });
    }
    return out;
  }
  // "No outline" (the Fill bar's width 0) contributes no stroke: as a
  // sub-path under a stroked front-most source it would suddenly draw one.
  if (svgIsStroked(svg)) {
    out.push({ segments: drawnSegments(svg, svg.segments), color: { ...svg.color } });
  }
  return out;
}

/** The one color a source's interior is painted, for a fill SUB-PATH (which
 *  holds a color, not a paint): the Fill bar's solid, or a gradient's first
 *  stop; a flattened solid `fillPaint`; the legacy `fillColor`. Null when the
 *  source paints no interior. */
export function svgSolidFillColor(svg: SVGObject): SVGSubpath['color'] | null {
  if (!svgIsFilled(svg)) return null;
  const paint = svg.fill ? tintFillToPaint(svg.fill) : svg.fillPaint;
  const c = paint
    ? (paint.kind === 'solid' ? paint.color : paint.stops[0]?.color)
    : svg.fillColor;
  return c ? { r: c.r, g: c.g, b: c.b } : null;
}

/** True when these objects can be flattened into one: ≥2 of them, each with
 *  geometry, none a pattern (a tile or the mask of a pattern fill). Nothing is
 *  asked of the geometry itself — that is the whole point of a merge. */
export function canMergeObjects(items: readonly SVGObject[]): boolean {
  if (items.length < 2) return false;
  for (const it of items) {
    if (it.tileMode === 'repeat' || it.isPatternFill) return false;
    if (it.segments.length === 0) return false;
  }
  return true;
}

/** The one object `sources` (given back-to-front) flatten into.
 *
 *  `groupSurvives` says whether the sources' shared group still has members
 *  once they are spent: merging a group's LAST objects empties it, the removal
 *  prunes it, and the merged object must not be left pointing at a group that
 *  is gone. The caller knows (it holds the post-removal scene); a lone flatten
 *  outside any group doesn't care either way. */
export function mergedSVGObject(
  sources: readonly SVGObject[],
  id: string,
  groupSurvives = true,
): SVGObject {
  const top = sources[sources.length - 1];
  // A front-most source drawing in several colors has no one style to hand
  // on; every other front-most source's style is the merged object's.
  const perSourceColors = !!(top.subpaths && top.subpaths.length > 0);
  const filled = !perSourceColors && svgIsFilled(top);
  const segments: PathSegment[] = [];
  const subpaths: SVGSubpath[] = [];
  for (const src of sources) {
    const drawn = drawnSegments(src, src.segments);
    // One fill now paints every source's loops under `fill-rule="nonzero"`,
    // so each source turns the same way: a mirrored shape overlapping an
    // unmirrored one would otherwise cancel into a hole where they meet.
    segments.push(...(filled ? positivelyWoundSegments(drawn) : drawn));
    if (perSourceColors) subpaths.push(...subpathsForSource(src));
  }
  // The merged object keeps its group ONLY when every source was in the same
  // one and each has the local geometry that group transforms re-derive from:
  // the locals concatenate in the same order as the world segments, so the two
  // stay parallel. Anything else (mixed groups, a freely-rotated member whose
  // bake has no local equivalent) and the merged object leaves the group
  // rather than carrying a local list that doesn't match what's on screen.
  const groupId = groupSurvives
    && sources.every((s) => s.groupId && s.groupId === top.groupId && s.localSegments && !s.angleDeg)
    ? top.groupId
    : undefined;
  const localSegments = groupId
    ? sources.flatMap((s) => (s.localSegments ?? []).map(clonePathSegment))
    : undefined;
  return {
    id,
    segments,
    ...(perSourceColors ? { subpaths } : null),
    ...spentSourceLook(top, filled),
    ...(groupId ? { groupId, localSegments } : null),
    ...computeSVGBbox(segments),
  };
}

/**
 * What an object made by spending others wears of the one it takes after:
 * its stroke colour and its width / dash / rounding, its name, its effects
 * and its opacity, and — when `filled` — its fill in whichever field carries
 * it (the Fill bar's `fill`, a flattened `fillPaint`, the legacy
 * `fillColor`). A merge takes after its front-most source, and so does a
 * boolean combination, but a subtraction, which takes after the shape that
 * was cut (compositionGeometricUnion.ts).
 *
 * Its PATTERN fill comes on the same rule as its stroke and its effects:
 * the new object is that object, wearing what it wore, on another outline.
 * The tile repeats across the new box and clips to whatever the new
 * geometry encloses.
 *
 * What is NOT handed on is what belonged to the old outline itself: colour
 * parts, the brushwork laid over its box (`paintOverlay`), the ends of a
 * line, its place in a group.
 */
export function spentSourceLook(top: SVGObject, filled: boolean): Partial<SVGObject> & Pick<SVGObject, 'color'> {
  return {
    color: { ...top.color },
    ...(top.name ? { name: top.name } : null),
    ...(filled && top.fill ? { fill: { ...top.fill, stops: top.fill.stops.map((st) => ({ ...st })) } } : null),
    ...(filled && top.fillPaint ? { fillPaint: top.fillPaint } : null),
    ...(filled && top.fillColor ? { fillColor: { ...top.fillColor } } : null),
    ...(filled && top.fillOpacity != null ? { fillOpacity: top.fillOpacity } : null),
    ...(top.stroke ? { stroke: { ...top.stroke } } : null),
    ...(top.effects ? { effects: { ...top.effects } } : null),
    ...(top.opacity != null ? { opacity: top.opacity } : null),
    // Its fade too: left behind, a faded shape came out of a merge in its
    // full colours.
    ...(top.fade ? { fade: top.fade } : null),
    ...(top.fade && top.fadeColor ? { fadeColor: { ...top.fadeColor } } : null),
    ...(top.patternFill ? { patternFill: top.patternFill } : null),
  };
}

/** What a selection resolves to for Merge: its svg objects in back-to-front
 *  order, or null when the selection holds something that cannot be flattened
 *  into an svg object (text, an image, a figure).
 *
 *  A PATTERN joins as the svg object it already bakes to. Nothing special
 *  happens to it: `patternSVGView` is the same derived view the canvas draws
 *  and the exporter writes, so what merges is exactly what was on screen,
 *  cells and per-cell inks and all. After the merge it is an ordinary vector
 *  — which is the point of flattening, and also the trade: the tile grid
 *  underneath it is spent, and Tiles / Tools / Symmetry have nothing left to
 *  edit. */
function resolveMergeSelection(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
): SVGObject[] | null {
  for (const fig of state.figures) if (selectedIds.has(fig.id)) return null;
  for (const img of state.images ?? []) if (selectedIds.has(img.id)) return null;
  for (const text of state.texts ?? []) if (selectedIds.has(text.id)) return null;

  const rank = new Map(state.sceneOrder.map((id, i) => [id, i]));
  const sources: SVGObject[] = state.svgObjects.filter((svg) => selectedIds.has(svg.id));
  for (const pat of state.patternObjects ?? []) {
    if (!selectedIds.has(pat.id)) continue;
    const view = patternSVGView(pat);
    // An EMPTY pattern bakes to nothing. Merging would spend it and get no
    // geometry back, leaving the selection quietly one object short — which
    // this module calls a bug, so the whole merge is refused instead.
    // (A REPEAT-mode pattern is refused too, one level down: its view wears
    // `tileMode`, and canMergeObjects has always held that a tiling is not
    // an outline. Flattening one would collapse the repeat to a single
    // tile.)
    if (!view) return null;
    sources.push(view);
  }
  sources.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  return canMergeObjects(sources) ? sources : null;
}

/** True when the given selection can be merged into one svg object. */
export function canMergeSelection(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
): boolean {
  return resolveMergeSelection(state, selectedIds) !== null;
}

/**
 * Build the undo entry that replaces the selected svg objects with the single
 * object they flatten into, at the front-most source's z-slot. Null when the
 * selection can't merge.
 */
export function buildMergeEntry(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
): { entry: CompUndoEntry; resultId: string } | null {
  const sources = resolveMergeSelection(state, selectedIds);
  if (!sources) return null;

  const sourceIds = sources.map((s) => s.id);
  // Spend the sources first: the removal prunes any group they emptied, and
  // whether that group is still standing decides if the merged object may
  // claim it.
  const cleaned = applyCompOps(state, buildRemoveObjectOps(state, sourceIds));
  const sharedGroupId = sources[sources.length - 1].groupId;
  const groupSurvives = !sharedGroupId || cleaned.groups.some((g) => g.id === sharedGroupId);
  const result = mergedSVGObject(sources, `svg_${Date.now()}_mg`, groupSurvives);

  const next: CompositionState = {
    ...cleaned,
    svgObjects: [...cleaned.svgObjects, result],
    sceneOrder: mergeIdsIntoSceneOrder(state.sceneOrder, new Set(sourceIds), result.id),
  };

  return {
    entry: [{
      op: 'replaceScene',
      oldFigures: state.figures, newFigures: next.figures,
      oldSVGObjects: state.svgObjects, newSVGObjects: next.svgObjects,
      oldImages: state.images ?? [], newImages: next.images ?? [],
      oldGroups: state.groups, newGroups: next.groups,
      oldSceneOrder: state.sceneOrder, newSceneOrder: next.sceneOrder,
      // A merged-in pattern is SPENT — its grid is gone and its picture now
      // lives in the result's segments. Leaving the patterns unnamed here
      // would apply the removal to nothing, so the flattened pattern would
      // go on drawing itself underneath the vector it had become.
      oldPatterns: state.patternObjects ?? [], newPatterns: next.patternObjects ?? [],
    }],
    resultId: result.id,
  };
}

// ── Paint islands ───────────────────────────────────────────────────

/** The selection's paint islands in back-to-front order, or null when the
 *  selection holds anything that isn't a paint island or the islands can't
 *  flatten. Paint merges never mix kinds: raster brushwork can't join an
 *  svg flatten, and vice versa. */
function resolvePaintMergeSelection(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
): PaintObject[] | null {
  const paints = (state.paintObjects ?? []).filter((p) => selectedIds.has(p.id));
  if (paints.length !== selectedIds.size) return null;
  const rank = new Map(state.sceneOrder.map((id, i) => [id, i]));
  paints.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  return canMergePaintObjects(paints) ? paints : null;
}

/** True when the given selection is ≥2 paint islands that can flatten. */
export function canMergePaintSelection(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
): boolean {
  return resolvePaintMergeSelection(state, selectedIds) !== null;
}

/**
 * Build the undo entry that replaces the selected paint islands with the
 * single island they flatten into (source-over in z-order, per-island
 * opacity baked — see {@link mergePaintObjects}), at the front-most
 * source's z-slot. Null when the selection isn't an all-paint flatten.
 */
export function buildMergePaintEntry(
  state: CompositionState,
  selectedIds: ReadonlySet<string>,
): { entry: CompUndoEntry; resultId: string } | null {
  const sources = resolvePaintMergeSelection(state, selectedIds);
  if (!sources) return null;

  const sourceIds = sources.map((s) => s.id);
  // Spend the sources first so any group they emptied is pruned before the
  // result lands (the merged island never claims a group — its resample is
  // baked world geometry with no pre-group locals to carry).
  const cleaned = applyCompOps(state, buildRemoveObjectOps(state, sourceIds));
  const result = mergePaintObjects(sources, mintPaintObjectId());
  if (!result) return null;

  const next: CompositionState = {
    ...cleaned,
    paintObjects: [...(cleaned.paintObjects ?? []), result],
    sceneOrder: mergeIdsIntoSceneOrder(state.sceneOrder, new Set(sourceIds), result.id),
  };

  return {
    entry: [{
      op: 'replaceScene',
      oldFigures: state.figures, newFigures: next.figures,
      oldSVGObjects: state.svgObjects, newSVGObjects: next.svgObjects,
      oldImages: state.images ?? [], newImages: next.images ?? [],
      oldGroups: state.groups, newGroups: next.groups,
      oldSceneOrder: state.sceneOrder, newSceneOrder: next.sceneOrder,
      oldPaints: state.paintObjects ?? [], newPaints: next.paintObjects ?? [],
    }],
    resultId: result.id,
  };
}
