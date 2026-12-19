jest.mock('react', () => ({
  ...jest.requireActual('../../../editor-ui/src/__tests__/hookRunner.test-utils').fakeReact(),
  // What the page remembers (editorPrefs.ts), which no case here changes.
  useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
}));

import { useState } from 'react';
import { runHook } from '@/editor-ui/__tests__/hookRunner.test-utils';
import type { RGBColor } from '@/engine/types';
import { makeBlankComposition } from '../blankComposition';
import {
  buildPlaceShape, commitEntry, createEditorSession, selectMany, type EditorSession, type SessionEntry,
} from '../editorSession';
import type { OffsetCopies } from '../offsetRings';
import { useOffsetBar } from '../useOffsetBar';

// The Offset page's half of a shell (useOffsetBar.ts): where its draft is
// shown, on a canvas that draws its own page and on one whose host does.

const INK: RGBColor = { r: 40, g: 40, b: 40 };
const WHITE: RGBColor = { r: 255, g: 255, b: 255 };
const DRAFT: OffsetCopies = {
  count: 2, side: 'outside', distance: 1, finalFade: 0, finalOpacity: 1, fadeColor: WHITE,
};

type Shown = (() => SessionEntry | null) | null;

// The rings are worked out against a clock (RINGS_FRAME_MS), so it stands
// still here: how busy the machine is decides nothing.
let tick = 0;
let clock = 0;
let frames: (() => void)[] = [];
beforeEach(() => {
  tick = 0;
  clock = 0;
  frames = [];
  jest.spyOn(performance, 'now').mockImplementation(() => (clock += tick));
  Object.assign(globalThis, {
    requestAnimationFrame: (step: () => void) => frames.push(step), cancelAnimationFrame: () => undefined,
  });
});
afterEach(() => { jest.restoreAllMocks(); });

/** The page open over one selected rectangle, as a shell holds it. */
function open(showEntry?: (entry: Shown) => void) {
  const blank = createEditorSession(makeBlankComposition('c1'));
  const placed = buildPlaceShape('rect', { cellX: 4, cellY: 4, cellWidth: 8, cellHeight: 6 }, INK);
  const session = selectMany(commitEntry(blank, placed), [placed.id!]);
  const sessionRef: { current: EditorSession | null } = { current: session };
  const applyEntry = jest.fn();
  const page = runHook(() => {
    const [offsetDraft, setOffsetDraft] = useState<OffsetCopies | null>(null);
    return useOffsetBar({
      session, sessionRef, applyEntry, offsetOpen: true, offsetDraft, setOffsetDraft,
      fadeTarget: WHITE, fadeTargetRef: { current: WHITE }, showEntry,
    });
  }, undefined);
  return { page, session, applyEntry };
}

describe('the draft of the Offset page', () => {
  it('is ghosts on a canvas that draws its own page, and none once it ends', () => {
    const { page } = open();
    expect(page.result().offsetRingGhosts).toBeNull();
    page.result().onOffsetCopiesPreview(DRAFT);
    page.flush();
    expect(page.result().offsetRingGhosts?.length).toBeGreaterThan(0);
    page.result().onOffsetCopiesPreview(null);
    page.flush();
    expect(page.result().offsetRingGhosts).toBeNull();
  });

  it('is the press’s own entry where the host draws the page, and null once it ends', () => {
    const shown: Shown[] = [];
    const { page, session } = open((entry) => shown.push(entry));
    page.result().onOffsetCopiesPreview(DRAFT);
    page.flush();
    // The ghosts would be hidden with the page, so none are made to mount.
    expect(page.result().offsetRingGhosts).toBeNull();
    const entry = shown[shown.length - 1]!();
    expect(commitEntry(session, entry!).state.svgObjects).toHaveLength(3);
    page.result().onOffsetCopiesPreview(null);
    page.flush();
    expect(shown[shown.length - 1]).toBeNull();
  });

  it('waits for rings there was no time for, a little each frame, and is shown once they are all there', () => {
    const shown: Shown[] = [];
    const { page, session } = open((entry) => shown.push(entry));
    const before = shown.length;
    tick = 10;   // every look at the clock finds the frame's time spent
    page.result().onOffsetCopiesPreview(DRAFT);
    page.flush();
    expect(shown.slice(before)).toEqual([]);
    expect(frames).toHaveLength(1);
    for (let n = 0; n < 50 && frames.length > 0; n++) {
      for (const step of frames.splice(0)) step();
      page.flush();
    }
    expect(frames).toEqual([]);
    expect(shown).toHaveLength(before + 1);
    expect(commitEntry(session, shown[before]!()!).state.svgObjects).toHaveLength(3);
  });

  it('stands down as Create lays the rings', () => {
    const shown: Shown[] = [];
    const { page, session, applyEntry } = open((entry) => shown.push(entry));
    page.result().onOffsetCopiesPreview(DRAFT);
    page.flush();
    page.result().onOffsetCopies(DRAFT);
    page.flush();
    expect(applyEntry).toHaveBeenCalledTimes(1);
    expect(commitEntry(session, applyEntry.mock.calls[0][0]).state.svgObjects).toHaveLength(3);
    expect(shown[shown.length - 1]).toBeNull();
  });

  it('stays, saying how many fit, where Create has nothing to lay', () => {
    const { page, applyEntry } = open();
    const tooFar: OffsetCopies = { ...DRAFT, side: 'inside', distance: 4 };
    page.result().onOffsetCopiesPreview(tooFar);
    page.flush();
    page.result().onOffsetCopies(tooFar);
    page.flush();
    expect(applyEntry).not.toHaveBeenCalled();
    expect(page.result().offsetFit).toBe(0);
  });
});
