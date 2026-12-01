import { useEffect, useRef } from 'react';
import { followDraft, followedSig } from '../logic/draftFollow';

/**
 * A drafted page of the properties panel follows its object: while the page
 * is open, a change to the object's value made anywhere else (an Undo, a
 * Redo) is taken into the page's draft (logic/draftFollow.ts; DrawBots
 * report bb01ecb3).
 *
 * What is NOT a change from elsewhere is the page's own writing, and there
 * are two of it:
 *
 *  · a drag's moves. `held` is the panel's, set while a slider on it moves:
 *    each move's echo reaches the model a frame late, and following it would
 *    pull the thumb back under the finger. While held the followed value is
 *    not even worked out, so a drag costs this nothing per frame.
 *  · a release. It writes the draft and commits in one handler, so they
 *    render together; whatever the object says in a render where the draft
 *    was just written is that write's echo — rounded or wrapped, maybe, by
 *    the host's store (a Rotation let go at 360 is stored 0), which is no
 *    reason to move the thumb.
 *
 * Keyed on the VALUE followed, which is the one thing that can say the
 * object changed (the model is rebuilt every render), and on the draft.
 * `setDraft` takes an update, as a state setter does (the glows' pair and
 * the Fill page wrap theirs).
 */
export function useFollowDraft<T extends object>(
  open: boolean | undefined,
  model: T | null | undefined,
  keep: readonly (keyof T)[],
  draft: T | null,
  setDraft: (update: (draft: T | null) => T | null) => void,
  held: { readonly current: boolean },
): void {
  const sigRef = useRef('');
  if (!held.current) sigRef.current = open ? followedSig(model, keep) : '';
  const sig = sigRef.current;
  const seen = useRef(draft);
  useEffect(() => {
    const wrote = draft !== seen.current;
    seen.current = draft;
    if (wrote || !sig || held.current) return;
    setDraft((d) => followDraft(d, model, keep));
    // The followed value and the draft are the key: `model` is a new object
    // every render, and `keep` and `setDraft` say nothing those do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, draft]);
}
