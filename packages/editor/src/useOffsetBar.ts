import { rememberedOffset } from '@/editor-ui/logic/offset';
import type { RGBColor } from '@/engine/types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { offsetStickyPref, useEditorPref } from './editorPrefs';
import type { EditorSession, SessionEntry } from './editorSession';
import {
  buildOffsetCopies, offsetGhosts, OffsetRings, workOutRings, type OffsetCopies,
} from './offsetRings';
import { editTargetIds } from './panelModel';

// The Offset page's half of a shell: the ghosts of its draft, its press,
// and what it remembers. The shell keeps the open flag and the draft, which
// its one list of pages closes (`closeAllPages`).

/** Main-thread time one frame may give to rings that are still missing. */
const RINGS_FRAME_MS = 6;
/** How often the rings finished so far are shown, while more are to come.
 *  Not each frame: showing them renders the whole shell. */
const RINGS_SHOWN_MS = 120;

export function useOffsetBar<S extends EditorSession>({
  session, sessionRef, applyEntry, offsetOpen, offsetDraft, setOffsetDraft, fadeTarget, fadeTargetRef, showEntry,
}: {
  session: EditorSession | null;
  sessionRef: { current: S | null };
  /** The shell's commit for a press that multiplies geometry. Stable. */
  applyEntry: (se: SessionEntry | null) => void;
  offsetOpen: boolean;
  offsetDraft: OffsetCopies | null;
  /** A `useState` setter: stable. */
  setOffsetDraft: (spec: OffsetCopies | null) => void;
  fadeTarget: RGBColor;
  fadeTargetRef: { current: RGBColor };
  /** For a host that draws the page itself (`CanvasSurface`'s `pageHidden`,
   *  which hides the ghosts with the page): shows an entry not yet committed
   *  until it is told another, or null to stop. It is told of a change alone,
   *  so what it shows must stand through the shell's other renders. It is
   *  handed the press the draft would make in place of the ghosts. Stable. */
  showEntry?: (entry: (() => SessionEntry | null) | null) => void;
}) {
  const ringsRef = useRef<OffsetRings | null>(null);
  const rings = (ringsRef.current ??= new OffsetRings());
  // Every ring kept goes when the page does.
  useEffect(() => { if (!offsetOpen) ringsRef.current = null; }, [offsetOpen]);

  const [shown, setShown] = useState(0);
  const preview = useMemo(() => {
    if (!offsetOpen || !offsetDraft || !session) return null;
    return offsetGhosts(
      session.state, editTargetIds(session), { ...offsetDraft, fadeColor: fadeTarget }, rings,
      performance.now() + RINGS_FRAME_MS,
    );
    // `shown` asks for the rings made since.
  }, [offsetOpen, offsetDraft, fadeTarget, session, rings, shown]);

  // What there was no time for, a little each frame, until it is done.
  const working = !!preview && !preview.done;
  useEffect(() => {
    if (!working || !offsetDraft || !session) return undefined;
    const ids = editTargetIds(session);
    const since = performance.now();
    let frame = 0;
    const step = () => {
      const now = performance.now();
      const done = workOutRings(session.state, ids, offsetDraft, rings, now + RINGS_FRAME_MS);
      if (done || now - since > RINGS_SHOWN_MS) setShown((n) => n + 1);
      else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [working, offsetDraft, session, rings, shown]);

  // A shape's rings are shown once they are all there, as the press would
  // lay them, so what stands there meanwhile is the last whole run.
  useEffect(() => {
    if (!showEntry || working) return;
    showEntry(preview && offsetDraft && session && preview.ghosts.length > 0
      ? () => buildOffsetCopies(
        session.state, editTargetIds(session), { ...offsetDraft, fadeColor: fadeTarget }, rings,
      ) : null);
  }, [showEntry, working, preview]);

  const onOffsetCopiesPreview = useCallback((spec: OffsetCopies | null) => {
    setOffsetDraft(spec);
  }, []);

  // One undo step for the whole set. The selection stays, so the page does,
  // and the ghosts stand down for the rings they became.
  const onOffsetCopies = useCallback((spec: OffsetCopies) => {
    const s = sessionRef.current;
    if (!s) return;
    const entry = buildOffsetCopies(
      s.state, editTargetIds(s), { ...spec, fadeColor: fadeTargetRef.current }, ringsRef.current ?? undefined,
    );
    // Nothing fits: the draft stays, and the page goes on saying so.
    if (!entry) return;
    applyEntry(entry);
    setOffsetDraft(null);
  }, [applyEntry]);

  const offsetSticky = useEditorPref(offsetStickyPref);
  const onOffsetSticky = useCallback((patch: Partial<OffsetCopies>) => {
    offsetStickyPref.set(rememberedOffset(offsetStickyPref.get(), patch));
  }, []);

  return {
    offsetRingGhosts: showEntry ? null : preview?.ghosts ?? null,
    offsetFit: preview?.fit,
    onOffsetCopies, onOffsetCopiesPreview, offsetSticky, onOffsetSticky,
  };
}
