import { makeBlankComposition } from '@/editor/blankComposition';
import { buildGroupSelectedMulti, buildPlacePolyline, commitEntry, createEditorSession, type EditorSession } from '../editorSession';
import { findSelectableAtCell } from '../groupHit';

// What a press selects (groupHit.ts), and what `pixelsOnly` takes off it: the
// empty space in a line's own box, where a host has something of its own to
// be picked behind the drawing (CanvasSurface's `pickInkOnly`).

const INK = { r: 10, g: 20, b: 30 };

/** A corner of two lines whose box has nothing drawn in its lower left. */
const placed = (session: EditorSession, at: number) => {
  const se = buildPlacePolyline([[at, at], [at + 8, at], [at + 8, at + 8]], INK)!;
  const next = commitEntry(session, se);
  return { session: next, id: next.selectedId! };
};

describe('findSelectableAtCell', () => {
  const { session, id } = placed(createEditorSession(makeBlankComposition('c')), 8);

  test('a line answers for its box where nothing else is there, and with pixelsOnly for its ink alone', () => {
    expect(findSelectableAtCell(session.state, 10, 14)?.id).toBe(id);
    expect(findSelectableAtCell(session.state, 10, 14, { pixelsOnly: true })).toBeNull();
    expect(findSelectableAtCell(session.state, 12, 8, { pixelsOnly: true })?.id).toBe(id);
  });

  test('a group answers for its whole box either way', () => {
    const two = placed(session, 12);
    const grouped = commitEntry(two.session, buildGroupSelectedMulti(two.session.state, [id, two.id])!);
    expect(findSelectableAtCell(grouped.state, 10, 18, { pixelsOnly: true })).not.toBeNull();
  });
});
