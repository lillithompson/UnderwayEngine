jest.mock('react', () => jest.requireActual('../../../editor-ui/src/__tests__/hookRunner.test-utils').fakeReact());

import { runHook } from '@/editor-ui/__tests__/hookRunner.test-utils';
import type { CompositionState, RGBColor } from '@/engine/types';
import { makeBlankComposition } from '../blankComposition';
import { SHAPE_COMBINE_ACTIONS } from '../components/shapeCombineMeta';
import {
  buildPlaceLineShape, buildPlaceShape, commitEntry, createEditorSession, selectMany, type EditorSession,
  type SessionEntry,
} from '../editorSession';
import { multiCapsuleOptions } from '../multiSelectionCapsule';
import { useShapeCombine } from '../useShapeCombine';

// The Shape sheet's half of a shell (useShapeCombine.ts): which selection
// is offered it, what a press commits, and what one that makes nothing says.

const INK: RGBColor = { r: 40, g: 40, b: 40 };
type Box = [x: number, y: number, w: number, h: number];

/** A page of rectangles (and a line, where asked), every one selected, as a
 *  shell holds it. */
function page(boxes: Box[], opts: { line?: boolean; spends?: (state: CompositionState, ids: readonly string[]) => boolean } = {}) {
  let session = createEditorSession(makeBlankComposition('c1'));
  const ids: string[] = [];
  for (const [cellX, cellY, cellWidth, cellHeight] of boxes) {
    const placed = buildPlaceShape('rect', { cellX, cellY, cellWidth, cellHeight }, INK);
    session = commitEntry(session, placed);
    ids.push(placed.id!);
  }
  if (opts.line) {
    const placed = buildPlaceLineShape([30, 30], [34, 34], INK, 'line', 0)!;
    session = commitEntry(session, placed);
    ids.push(placed.id!);
  }
  session = selectMany(session, ids);
  const sessionRef: { current: EditorSession | null } = { current: session };
  const applied: SessionEntry[] = [];
  const applyEntry = (se: SessionEntry | null) => {
    if (!se) return;
    applied.push(se);
    sessionRef.current = commitEntry(sessionRef.current!, se);
  };
  const notices: string[] = [];
  const showNotice = (text: string) => { notices.push(text); };
  const hook = runHook(
    (shown: EditorSession | null) => useShapeCombine({
      session: shown, sessionRef, applyEntry, showNotice, spends: opts.spends,
    }),
    session as EditorSession | null,
  );
  return { hook, session, sessionRef, applied, notices, ids };
}

const OVERLAPPING: Box[] = [[0, 0, 10, 10], [5, 5, 10, 10]];
const APART: Box[] = [[0, 0, 4, 4], [20, 20, 4, 4]];
const nothingLeft = (op: string) => SHAPE_COMBINE_ACTIONS.find((a) => a.op === op)!.nothingLeft;

describe('which selection is offered Shape', () => {
  it('closed shapes and nothing else', () => {
    expect(page(OVERLAPPING).hook.result().canShape).toBe(true);
    // Apart or overlapping: what the operation would leave is the press's
    // to say, not the offer's.
    expect(page(APART).hook.result().canShape).toBe(true);
    expect(page(OVERLAPPING, { line: true }).hook.result().canShape).toBe(false);
  });

  it('not one shape, and not while the selection is not a multi-selection', () => {
    const one = page([[0, 0, 10, 10]]);
    expect(one.hook.result().canShape).toBe(false);
    const two = page(OVERLAPPING);
    expect(two.hook.rerender(selectMany(two.session, [two.ids[0]])).canShape).toBe(false);
    expect(two.hook.rerender(two.session).canShape).toBe(true);
    // A page still opening.
    expect(two.hook.rerender(null).canShape).toBe(false);
  });

  it('not what the host will not see spent', () => {
    const asked: (readonly string[])[] = [];
    const held = page(OVERLAPPING, { spends: (_state, ids) => { asked.push(ids); return false; } });
    expect(held.hook.result().canShape).toBe(false);
    expect(asked[0]).toEqual(held.ids);
    // …and a press that reached it all the same commits nothing.
    held.hook.result().onShapeCombine('union');
    expect(held.applied).toEqual([]);
    expect(held.notices).toEqual([]);
    expect(page(OVERLAPPING, { spends: () => true }).hook.result().canShape).toBe(true);
  });

  it('is what the capsule takes: Shape in Done’s seat', () => {
    const { canShape } = page(OVERLAPPING).hook.result();
    expect(multiCapsuleOptions({ isGroup: false, canMerge: true, canShape }).map((o) => o.label))
      .toEqual(['Group', 'Merge', 'Layout', 'Shape']);
  });
});

describe('the sheet', () => {
  it('opens and closes by the shell’s hand', () => {
    const { hook } = page(OVERLAPPING);
    expect(hook.result().shapeSheetOpen).toBe(false);
    hook.result().openShapeSheet();
    expect(hook.flush().shapeSheetOpen).toBe(true);
    hook.result().closeShapeSheet();
    expect(hook.flush().shapeSheetOpen).toBe(false);
  });

  it('closes when the selection under it stops being closed shapes', () => {
    const { hook, session } = page(OVERLAPPING);
    hook.result().openShapeSheet();
    expect(hook.flush().shapeSheetOpen).toBe(true);
    // An undo took a shape, say: the selection is no longer a multi one.
    expect(hook.rerender(selectMany(session, [])).shapeSheetOpen).toBe(false);
  });
});

describe('a press', () => {
  it.each([
    ['union', 175], ['subtract', 75], ['intersect', 25], ['exclude', 150],
  ] as const)('%s is one entry, which leaves one shape selected and the sheet down', (op, area) => {
    const { hook, sessionRef, applied } = page(OVERLAPPING);
    hook.result().openShapeSheet();
    hook.flush();
    hook.result().onShapeCombine(op);
    expect(applied).toHaveLength(1);
    const after = sessionRef.current!;
    expect(after.state.svgObjects).toHaveLength(1);
    // One thing selected, as any single selection is held.
    expect(after.selectedId).toBe(applied[0].id);
    expect(after.selectedIds).toEqual([]);
    const made = after.state.svgObjects[0];
    expect(made.id).toBe(applied[0].id);
    // The box alone tells the four apart but for Exclude, so: the area.
    expect(areaOf(made.segments)).toBeCloseTo(area, 6);
    expect(hook.flush().shapeSheetOpen).toBe(false);
  });

  it('that would leave nothing changes nothing, says why, and leaves the sheet up', () => {
    const { hook, applied, notices, sessionRef, session } = page(APART);
    hook.result().openShapeSheet();
    hook.flush();
    hook.result().onShapeCombine('intersect');
    expect(applied).toEqual([]);
    expect(notices).toEqual([nothingLeft('intersect')]);
    expect(sessionRef.current).toBe(session);
    expect(hook.flush().shapeSheetOpen).toBe(true);
    // The same two do union, into one object of two pieces.
    hook.result().onShapeCombine('union');
    expect(applied).toHaveLength(1);
    expect(sessionRef.current!.state.svgObjects).toHaveLength(1);
  });

  it('reads the selection as it stands at the press, not as it was rendered', () => {
    const { hook, sessionRef, applied, ids } = page(OVERLAPPING);
    // The selection fell to one shape since the render the sheet was drawn by.
    sessionRef.current = selectMany(sessionRef.current!, [ids[0]]);
    hook.result().onShapeCombine('union');
    expect(applied).toEqual([]);
  });
});

/** The shoelace area of an outline of straight sides. */
function areaOf(segments: readonly { start: [number, number]; end: [number, number] }[]): number {
  let twice = 0;
  for (const s of segments) twice += s.start[0] * s.end[1] - s.end[0] * s.start[1];
  return Math.abs(twice) / 2;
}
