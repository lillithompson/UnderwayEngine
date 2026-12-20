import type { BooleanOp } from '@/engine/compositionGeometricUnion';
import type { CompositionState } from '@/engine/types';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { shapeCombineRefusal } from './components/shapeCombineMeta';
import {
  booleanSelectedLeavesNothing, buildBooleanSelectedMulti, canBooleanSelectedMulti,
  type EditorSession, type SessionEntry,
} from './editorSession';

// The Shape sheet's half of a shell: whether the multi-selection is offered
// it, whether it is up, and its press. One call, so every app's shell — and
// every page of one — combines shapes by the same rule and the same words:
// the capsule model takes `canShape` (multiSelectionCapsule.ts), the sheet
// takes `shapeSheetOpen` and `onShapeCombine` (components/ShapeCombineModal).

export function useShapeCombine<S extends EditorSession>({
  session, sessionRef, applyEntry, showNotice, spends,
}: {
  session: EditorSession | null;
  sessionRef: { current: S | null };
  /** The shell's commit. Stable. */
  applyEntry: (se: SessionEntry | null) => void;
  /** The shell's notice, for a press that could make nothing. Stable. */
  showNotice: (text: string) => void;
  /** The host's own say over a selection the engine would combine: false
   *  where it holds a thing the page must not see spent (a part the host
   *  names, a node an activity is nothing without). A combine REPLACES its
   *  sources with a new object, so what the host knows a source by is gone
   *  with it. Left out, every selection the engine takes is taken. */
  spends?: (state: CompositionState, ids: readonly string[]) => boolean;
}) {
  // Asked per selection and per edit, never per frame: it reads every
  // selected outline once (whether it closes). The page and the
  // multi-selection on it are each the same object until they change, so
  // a render that changed neither asks nothing.
  const state = session?.state;
  const ids = session && session.selectedIds.length >= 2 ? session.selectedIds : null;
  const canShape = useMemo(
    () => !!state && !!ids && (spends?.(state, ids) ?? true) && canBooleanSelectedMulti(state, ids),
    [state, ids, spends],
  );

  const [shapeSheetOpen, setShapeSheetOpen] = useState(false);
  const openShapeSheet = useCallback(() => setShapeSheetOpen(true), []);
  const closeShapeSheet = useCallback(() => setShapeSheetOpen(false), []);
  // The sheet acts on a selection of closed shapes; if that stops being one
  // under it (an undo, a delete, its own press), it has nothing to combine.
  useEffect(() => {
    if (!canShape) setShapeSheetOpen(false);
  }, [canShape]);

  // One undo step: the shapes are replaced by the one they make, which
  // comes up selected. A press that makes nothing changes nothing and says
  // why, and the sheet stays for another choice.
  const onShapeCombine = useCallback((op: BooleanOp) => {
    const s = sessionRef.current;
    if (!s || s.selectedIds.length < 2) return;
    if (spends && !spends(s.state, s.selectedIds)) return;
    if (!canBooleanSelectedMulti(s.state, s.selectedIds)) return;
    const entry = buildBooleanSelectedMulti(s.state, s.selectedIds, op);
    if (!entry) {
      showNotice(shapeCombineRefusal(op, booleanSelectedLeavesNothing(s.state, s.selectedIds, op)));
      return;
    }
    applyEntry(entry);
    setShapeSheetOpen(false);
  }, [applyEntry, showNotice, spends]);

  return { canShape, shapeSheetOpen, openShapeSheet, closeShapeSheet, onShapeCombine };
}
