// The Shape sheet's table: the four ways closed shapes combine into one, in
// the order the grid draws them, with each one's words and its picture.
// Kept component-free in its own .ts module so node tests can import it
// (the TOOL_META pattern, as layoutSheetMeta is for Layout).
//
// The operations are the engine's list (BOOLEAN_OPS), read here rather than
// restated, so the sheet can never offer one the engine does not have. And
// each cell's picture is what the engine makes of two circles by that very
// operation (booleanRegionContours): the sheet shows the cut it will make,
// not a drawing of one that could drift from it.

import { computeCircleSegments } from '@/engine/compositionArcMath';
import { BOOLEAN_OPS, type BooleanOp } from '@/engine/compositionGeometricUnion';
import { booleanRegionContours } from '@/engine/outlineUnion';
import { buildClosedFillPathD } from '@/engine/svgPathBuilder';

/** One row of four: the Shapes grid's own columns, so the cells are the
 *  size of its, Symmetry's and Layout's. */
export const SHAPE_SHEET_COLS = 4;

/** One cell of the Shape sheet. */
export interface ShapeCombineAction {
  op: BooleanOp;
  /** The word under the glyph. */
  label: string;
  /** What a press says when the operation would leave nothing: the shapes
   *  stay as they were, and the sheet stays up for another choice. */
  nothingLeft: string;
}

const WORDS: Record<BooleanOp, { label: string; nothingLeft: string }> = {
  union: { label: 'Union', nothingLeft: 'These shapes have no area to join.' },
  subtract: { label: 'Subtract', nothingLeft: 'Nothing would be left of the shape at the back.' },
  intersect: { label: 'Intersect', nothingLeft: 'These shapes do not all overlap.' },
  exclude: { label: 'Exclude', nothingLeft: 'Nothing would be left: these shapes cover each other.' },
};

/** The sheet's cells in display order: the engine's operations, each with
 *  its words. */
export const SHAPE_COMBINE_ACTIONS: readonly ShapeCombineAction[] =
  BOOLEAN_OPS.map((op) => ({ op, ...WORDS[op] }));

/** What a press says when the outlines would not resolve into a region at
 *  all (an outline that crosses itself in a way the cut cannot follow). */
export const SHAPE_COMBINE_FAILED = 'These shapes could not be combined.';

/** What a press that built nothing says: `nothingLeft` is whether the
 *  operation resolved and left no region. */
export function shapeCombineRefusal(op: BooleanOp, nothingLeft: boolean): string {
  return nothingLeft ? WORDS[op].nothingLeft : SHAPE_COMBINE_FAILED;
}

// ── The pictures ─────────────────────────────────────────────────────
// Two circles in a unit cell, the one behind up and to the left, the one
// in front down and to the right — the order Subtract reads them in, which
// cuts the one BEHIND. Path data comes out in the 256-unit box every tool
// glyph is drawn in (buildPathD's own scale: one cell is 256 units).

/** The glyph's box, for the <svg>'s viewBox. */
export const SHAPE_GLYPH_BOX = 256;

const BACK = computeCircleSegments(0.06, 0.06, 0.66, 0.66);
const FRONT = computeCircleSegments(0.34, 0.34, 0.94, 0.94);

/** A cell's picture: the two circles' outlines, and the region the
 *  operation leaves of them, both as path data in {@link SHAPE_GLYPH_BOX}. */
export interface ShapeCombineGlyph { outlines: string; region: string }

const glyphs = new Map<BooleanOp, ShapeCombineGlyph>();

/** `op`'s picture. Worked out once, the first time the sheet draws it: four
 *  cuts of two circles, and never again. */
export function shapeCombineGlyph(op: BooleanOp): ShapeCombineGlyph {
  let glyph = glyphs.get(op);
  if (!glyph) {
    glyph = {
      outlines: `${buildClosedFillPathD(BACK)} ${buildClosedFillPathD(FRONT)}`,
      region: buildClosedFillPathD(booleanRegionContours([BACK, FRONT], op) ?? []),
    };
    glyphs.set(op, glyph);
  }
  return glyph;
}
