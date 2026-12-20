import React from 'react';
import type { BooleanOp } from '@/engine/compositionGeometricUnion';
import { ToolGridSheet, type ToolGridCell } from './ToolGridSheet';
import {
  SHAPE_COMBINE_ACTIONS, SHAPE_GLYPH_BOX, SHAPE_SHEET_COLS, shapeCombineGlyph,
} from './shapeCombineMeta';

// The multi-selection's Shape options: the four ways closed shapes combine
// into one — Union, Subtract, Intersect, Exclude. Reached from the floating
// capsule's Shape segment, which a selection of closed shapes and nothing
// else is offered in Done's place (multiSelectionCapsule.ts). The table,
// its order and its pictures are shapeCombineMeta's.
//
// A SHEET rising from the bottom, as Layout, Shapes and Symmetry are — the
// one shared grid sheet (ToolGridSheet), which owns the cells, their sizing
// and their styles. The shapes about to be combined stay in view above it.
//
// Every cell is a MOMENTARY action: a tap is one finished edit (one undo
// step). Unlike Layout's aligns it does not stack — the shapes it was
// offered on are spent, and one shape is left selected — so the shell
// closes the sheet with the press (useShapeCombine). It stays up only when
// the press could make nothing, and the notice says why.

/** One cell's glyph: the two circles' outlines, faint, and over them the
 *  region the operation leaves, solid. Inline <svg>: the editor is a DOM
 *  tree (see ShapePickerModal), and this sheet never mounts under the RN
 *  renderer. */
function CombineGlyph({ op, size, color }: { op: BooleanOp; size: number; color: string }) {
  const { outlines, region } = shapeCombineGlyph(op);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${SHAPE_GLYPH_BOX} ${SHAPE_GLYPH_BOX}`} fill="none">
      <path d={outlines} stroke={color} strokeWidth={12} opacity={0.4} />
      <path d={region} fill={color} fillRule="nonzero" />
    </svg>
  );
}

export function ShapeCombineModal({ visible, onCombine, onDismiss, bottomInset }: {
  visible: boolean;
  /** Fires once per tap: one operation, one finished edit. */
  onCombine: (op: BooleanOp) => void;
  onDismiss: () => void;
  /** Home-indicator clearance under the grid. */
  bottomInset?: number;
}) {
  // The sheet has no heading, so a screen reader is told the subject with
  // each cell's name ("Shape: Union"), as Blend's cells are.
  const cells: ToolGridCell[] = SHAPE_COMBINE_ACTIONS.map((a) => ({
    key: a.op,
    label: a.label,
    accessibilityLabel: `Shape: ${a.label}`,
    momentary: true,
    onPress: () => onCombine(a.op),
    glyph: (size, color) => <CombineGlyph op={a.op} size={size} color={color} />,
  }));
  return (
    <ToolGridSheet
      visible={visible}
      onDismiss={onDismiss}
      bottomInset={bottomInset}
      cols={SHAPE_SHEET_COLS}
      cells={cells}
    />
  );
}
