// A drafted page's sliders, against the object they edit.
//
// Each drafted page of the properties panel — the Effects family, Border,
// Stroke, the pattern's line, Opacity, Text, Fill — seeds a DRAFT from the
// object when it opens, and from then on the draft owns the sliders'
// values, so a drag's live preview (which reaches the model a frame late,
// or rounded) never fights the thumb under the finger. Seeded on the open
// alone, though, the draft never heard of a change made anywhere else while
// the page was up: Undo put the object back and the slider went on reading
// the value it had been dragged to (DrawBots report bb01ecb3), and the next
// nudge started from there.
//
// So a page FOLLOWS its object: when the object's value changes from
// elsewhere, the draft takes the object's value. The page's own writing is
// never followed — a drag's moves, nor its release
// (components/useFollowDraft.ts says how it tells them apart). What a page
// keeps of its own through a follow is named by the page: the colours,
// which it reads off the model anyway (the full-screen picker changes
// them), the Opacity page's Fade, which is RELATIVE to the colours the page
// opened on and has no counterpart on the object, and the Fill page's
// selected stop, which is the page's and not the shape's.
//
// Pure, so it is tested in node (the opacityEdit.ts / tint.ts pattern).

import { samePlainData } from '@/engine/samePlainData';

/** The value the page follows: the model, less the fields the page keeps.
 *  Shallow — a kept name is a top-level field of the model. */
function followed<T extends object>(model: T, keep: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = { ...model };
  for (const k of keep) delete out[k];
  return out;
}

/** A signature of what the page follows — the key of its effect, which
 *  must change when the object's followed value does. The model is rebuilt
 *  every render, so its identity says nothing. Empty for no model. A model
 *  rebuilt with its keys in another order changes it too, with nothing
 *  moved: the follow it runs then compares by value (`samePlainData`) and
 *  hands the same draft back, which renders nothing. */
export function followedSig<T extends object>(
  model: T | null | undefined, keep: readonly (keyof T)[],
): string {
  return model ? JSON.stringify(followed(model, keep)) : '';
}

/**
 * The page's draft after its object changed: the object's value in every
 * field but the ones the page keeps, which stay the draft's.
 *
 * The SAME draft when nothing it follows differs — the echo of the page's
 * own release, or a change to a kept field alone — so a state setter handed
 * this renders nothing. A page with no draft yet (it reads the model
 * straight) and a page whose object has none of this (an absent effect)
 * keep what they have: there is nothing to follow, or no draft to move.
 */
export function followDraft<T extends object>(
  draft: T | null, model: T | null | undefined, keep: readonly (keyof T)[],
): T | null {
  if (!draft || !model) return draft;
  const next: T = { ...draft };
  let moved = false;
  const keys = new Set([...Object.keys(draft), ...Object.keys(model)] as (keyof T)[]);
  for (const k of keys) {
    if (keep.includes(k) || samePlainData(draft[k], model[k])) continue;
    moved = true;
    if (k in model) next[k] = model[k];
    else delete next[k];
  }
  return moved ? next : draft;
}
