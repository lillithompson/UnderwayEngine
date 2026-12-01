import {
  SessionEntry, buildForEachNode, buildSetTextStyle, withState,
  type EditorSession,
} from './editorSession';
import { shouldRememberFont } from './fontPreference';
import { editTargetIds } from './panelModel';
import { textStyleModelToStyle } from './textStyleModel';
import { TextStyleModel } from '@/editor-ui/adapter';
import { applyCompOps } from '@/engine/compositionOps';
import { CompositionState } from '@/engine/types';
import { useCallback } from 'react';

// Writing a text style, and remembering the font it used. The BACK half of
// the default-font group: `onTextStyle` is the live-preview-and-commit
// dance for every text style the editor writes, so it reads the commit
// pipeline, and `rememberFont` writes the app's own store.
//
// `updateSettings` is the app's store handed in — 6.5b.2's rule for what
// the package cannot import. Everything else is one of the allowed inputs
// or a name `useDefaultFontState` hands back.
//
// A drag's moves (the Text pages' Size, spacing and Bend sliders) preview
// through `previewSession` where the host hands one, else through
// `setSession` (DrawBots report 2bc2e2d3; `useStrokeBar`'s header says what
// it is).

export function useDefaultFontCommit<S extends EditorSession>({
  sessionRef, setSession, previewSession, applyEntry, updateSettings, fontTouchedRef,
  setDefaultFontId, textStyleBaseRef,
}: {
  sessionRef: { current: S | null };
  setSession: (next: S) => void;
  /** A drag move's non-undoable preview; `setSession` when absent. */
  previewSession?: (next: S) => void;
  applyEntry: (se: SessionEntry | null) => void;
  updateSettings: (patch: { lastFontId: string }) => Promise<unknown>;
  fontTouchedRef: { current: boolean };
  setDefaultFontId: (id: string) => void;
  textStyleBaseRef: { current: CompositionState | null };
}) {
  // Remember a chosen font so the next new text starts in it: update the
  // session default and persist it (best-effort) as the user setting.
  const rememberFont = useCallback((fontId: string) => {
    fontTouchedRef.current = true;
    setDefaultFontId(fontId);
    void updateSettings({ lastFontId: fontId });
    // `updateSettings` and `setDefaultFontId` join the deps, where the shell
    // had `[]`. In the shell both were module-scope or a stable setter, so an
    // empty list was correct; here they are PARAMETERS, and omitting them
    // captures the first ones forever — a latent stale closure for any
    // consumer whose `updateSettings` is not stable. This is the same
    // deviation `useBarColorState` made at 6.5b.3 for the same reason, and it
    // is recorded in §4.2 item 6 as 6.5b.5's second.
  }, [updateSettings, setDefaultFontId]);

  const preview = previewSession ?? setSession;
  const onTextStyle = useCallback((m: TextStyleModel, committed: boolean) => {
    const s = sessionRef.current;
    if (!s) return;
    const ids = editTargetIds(s);
    if (ids.length === 0) return;
    // Per target: fold the bar's model into that object's OWN style, so a
    // multi-edit changes the tracked params on every text without flattening
    // the fields the bar doesn't carry.
    const entryFrom = (state: CompositionState): SessionEntry | null =>
      buildForEachNode(state, ids, (st, id) => {
        const t = st.texts?.find((x) => x.id === id);
        if (!t) return null;
        return buildSetTextStyle(st, id, textStyleModelToStyle(m, t.style));
      });
    if (!committed) {
      if (!textStyleBaseRef.current) textStyleBaseRef.current = s.state;
      const se = entryFrom(s.state);
      if (se) preview(withState(s, applyCompOps(s.state, se.entry)));
      return;
    }
    const base = textStyleBaseRef.current ?? s.state;
    textStyleBaseRef.current = null;
    setSession(withState(s, base));
    applyEntry(entryFrom(base));
    // A committed change that switched the font family becomes the new default
    // for future text (size/color/weight-only commits leave it untouched).
    const prevFontId = base.texts?.find((x) => x.id === ids[0])?.style.fontId;
    if (shouldRememberFont(prevFontId, m.fontId)) rememberFont(m.fontId);
  }, [setSession, preview, applyEntry, rememberFont]);

  return {
    onTextStyle,
  };
}
