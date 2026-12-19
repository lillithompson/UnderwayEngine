import { makeBlankComposition } from '../blankComposition';
import {
  buildGroupSelectedMulti, buildPlaceShape, buildToggleLock, commitEntry,
  createEditorSession, selectMany, undo, withState, type EditorSession,
} from '../editorSession';
import {
  buildOffsetCopies, canOffset, offsetGhosts, OffsetRings, workOutRings, type OffsetCopies,
} from '../offsetRings';
import { findItem } from '@/engine/compositionOps';
import type { CompositionState, RGBColor, SVGObject } from '@/engine/types';

// The Offset page's rings on the page (offsetRings.ts). What one ring is
// shaped like is engine/pathOffset.ts's own suite.

const INK: RGBColor = { r: 40, g: 40, b: 40 };
const WHITE: RGBColor = { r: 255, g: 255, b: 255 };

const spec = (over: Partial<OffsetCopies> = {}): OffsetCopies => (
  { count: 2, side: 'outside', distance: 1, finalFade: 0, finalOpacity: 1, fadeColor: WHITE, ...over }
);

function page(kind: 'rect' | 'ellipse' = 'rect') {
  let session: EditorSession = createEditorSession(makeBlankComposition('c1'));
  const se = buildPlaceShape(kind, { cellX: 4, cellY: 4, cellWidth: 8, cellHeight: 6 }, INK);
  session = commitEntry(session, se);
  return { session, id: se.id! };
}

const svg = (state: CompositionState, id: string) => findItem(state, id)!.item as SVGObject;
const boxOf = (s: SVGObject) => [s.cellX, s.cellY, s.cellWidth, s.cellHeight].map((n) => Math.round(n * 1000) / 1000);
const patched = (session: EditorSession, id: string, patch: Partial<SVGObject>): EditorSession => withState(session, {
  ...session.state,
  svgObjects: session.state.svgObjects.map((s) => (s.id === id ? { ...s, ...patch } : s)),
});
const made = (before: EditorSession, after: EditorSession) => {
  const had = new Set(before.state.svgObjects.map((s) => s.id));
  return after.state.svgObjects.filter((s) => !had.has(s.id));
};

describe('Create', () => {
  it('lays rings outside a shape, each a distance past the last, behind it, in one undo step', () => {
    const { session, id } = page();
    const next = commitEntry(session, buildOffsetCopies(session.state, [id], spec({ count: 3 }))!);
    const rings = made(session, next);
    expect(rings.map(boxOf)).toEqual([[3, 3, 10, 8], [2, 2, 12, 10], [1, 1, 14, 12]]);
    // The widest is furthest back, and the original in front of them all.
    expect(next.state.sceneOrder).toEqual([rings[2].id, rings[1].id, rings[0].id, id]);
    expect(undo(next).state.svgObjects.map((s) => s.id)).toEqual([id]);
  });

  it('lays rings inside in front of it, and stops where there is no more room', () => {
    const { session, id } = page();
    const next = commitEntry(session, buildOffsetCopies(session.state, [id], spec({ count: 9, side: 'inside' }))!);
    const rings = made(session, next);
    // Six cells high: two whole rings, and nothing at the third.
    expect(rings.map(boxOf)).toEqual([[5, 5, 6, 4], [6, 6, 4, 2]]);
    expect(next.state.sceneOrder).toEqual([id, rings[0].id, rings[1].id]);
  });

  it('walks the fade and the opacity to the last ring that was laid', () => {
    const { session, id } = page();
    const next = commitEntry(session, buildOffsetCopies(
      session.state, [id], spec({ count: 9, side: 'inside', finalFade: 1, finalOpacity: 0.5 }),
    )!);
    const [first, last] = made(session, next);
    expect(last.color).toEqual(WHITE);
    expect(last.opacity).toBe(0.5);
    expect(first.opacity).toBe(0.75);
    expect(first.color.r).toBeGreaterThan(INK.r);
    expect(first.color.r).toBeLessThan(255);
  });

  it('gives a ring the shape’s look, and nothing that belonged to its path', () => {
    const { session, id } = page();
    const s = patched(session, id, {
      fillColor: INK, stroke: { width: 0.4, radius: 0.5 } as never, shapeKind: 'rectangle',
    });
    const [ring] = made(s, commitEntry(s, buildOffsetCopies(s.state, [id], spec({ count: 1 }))!));
    expect([ring.color, ring.fillColor]).toEqual([INK, INK]);
    expect(ring.stroke).toEqual({ width: 0.4 });
    expect(ring.shapeKind).toBeUndefined();
    // The rounding is in the ring's own path.
    expect(ring.segments.some((seg) => seg.kind === 'arc')).toBe(true);
    expect(ring.name).toMatch(/ 1$/);
  });

  it('offsets a shape where it is drawn: turned, and inside a group', () => {
    const { session, id } = page();
    const turned = patched(session, id, { angleDeg: 90 });
    const [ring] = made(turned, commitEntry(turned, buildOffsetCopies(turned.state, [id], spec({ count: 1 }))!));
    expect(boxOf(ring)).toEqual([4, 2, 8, 10]);
    expect(ring.angleDeg).toBeUndefined();

    const other = buildPlaceShape('rect', { cellX: 20, cellY: 4, cellWidth: 2, cellHeight: 2 }, INK);
    let s = commitEntry(session, other);
    s = commitEntry(s, buildGroupSelectedMulti(s.state, [id, other.id!])!);
    const next = commitEntry(s, buildOffsetCopies(s.state, [id], spec({ count: 1 }))!);
    const [loose] = made(s, next);
    expect(loose.groupId).toBeUndefined();
    // Behind the whole group, not in among its members.
    expect(next.state.sceneOrder[0]).toBe(loose.id);
  });

  it('gives every shape of a selection rings of its own', () => {
    const { session, id } = page();
    const other = buildPlaceShape('ellipse', { cellX: 20, cellY: 4, cellWidth: 4, cellHeight: 4 }, INK);
    const s = selectMany(commitEntry(session, other), [id, other.id!]);
    const next = commitEntry(s, buildOffsetCopies(s.state, s.selectedIds, spec())!);
    expect(made(s, next).map(boxOf)).toEqual([[3, 3, 10, 8], [2, 2, 12, 10], [19, 3, 6, 6], [18, 2, 8, 8]]);
    const order = next.state.sceneOrder;
    expect(order.indexOf(id)).toBe(2);
    expect(order.indexOf(other.id!)).toBe(5);
  });

  it('has nothing to lay for a count of none, a locked shape or a repeating one', () => {
    const { session, id } = page();
    expect(buildOffsetCopies(session.state, [id], spec({ count: 0 }))).toBeNull();
    const locked = commitEntry(session, buildToggleLock(session.state, id)!);
    expect(canOffset(locked.state, id)).toBe(false);
    expect(buildOffsetCopies(locked.state, [id], spec())).toBeNull();
    expect(canOffset(patched(session, id, { tileMode: 'repeat' }).state, id)).toBe(false);
  });

  it('reads a merged shape’s colour parts once, however many lie on one path', () => {
    const { session, id } = page();
    const segments = svg(session.state, id).segments;
    const merged = patched(session, id, {
      subpaths: [{ segments, color: INK, fill: true }, { segments, color: WHITE }],
    });
    const [ring] = made(merged, commitEntry(merged, buildOffsetCopies(merged.state, [id], spec({ count: 1 }))!));
    expect(boxOf(ring)).toEqual([3, 3, 10, 8]);
    expect(ring.subpaths).toBeUndefined();
  });
});

describe('the ghosts', () => {
  it('stand where Create lays the rings, back to front', () => {
    const { session, id } = page('ellipse');
    const cache = new OffsetRings();
    const preview = offsetGhosts(session.state, [id], spec({ count: 3 }), cache);
    const rings = made(session, commitEntry(session, buildOffsetCopies(session.state, [id], spec({ count: 3 }), cache)!));
    expect(preview).toMatchObject({ done: true, fit: 3 });
    expect(preview.ghosts.map((g) => g.drawn.node.id)).toEqual([3, 2, 1].map((i) => `ghost:${id}:${i}`));
    expect(preview.ghosts.map((g) => boxOf(g.drawn.node.content as SVGObject)))
      .toEqual([...rings].reverse().map(boxOf));
  });

  it('show a filled ring as a band, with the one in front of it cut out', () => {
    const { session, id } = page();
    const filled = patched(session, id, { fillColor: INK });
    const [wide, near] = offsetGhosts(filled.state, [id], spec(), new OffsetRings()).ghosts
      .map((g) => g.drawn.node.content as SVGObject);
    expect([wide.segments.length, near.segments.length]).toEqual([8, 8]);
    expect(offsetGhosts(session.state, [id], spec(), new OffsetRings()).ghosts
      .map((g) => (g.drawn.node.content as SVGObject).segments.length)).toEqual([4, 4]);
  });

  it('come as far as there was time for, and the rest later', () => {
    const { session, id } = page();
    const cache = new OffsetRings();
    const early = offsetGhosts(session.state, [id], spec({ count: 4 }), cache, -1);
    expect(early).toEqual({ ghosts: [], done: false });
    expect(workOutRings(session.state, [id], spec({ count: 4 }), cache, Infinity)).toBe(true);
    // All made now: no time is needed for them.
    expect(offsetGhosts(session.state, [id], spec({ count: 4 }), cache, -1)).toMatchObject({ done: true, fit: 4 });
    // A shape that has moved has none of them.
    const moved = patched(session, id, {
      segments: svg(session.state, id).segments.map((seg) => (
        { ...seg, start: [seg.start[0] + 1, seg.start[1]], end: [seg.end[0] + 1, seg.end[1]] } as typeof seg)),
      cellX: 5,
    });
    expect(offsetGhosts(moved.state, [id], spec({ count: 4 }), cache, -1).done).toBe(false);
  });

  it('get one ring further in a frame whose time is already gone, so they are always finished', () => {
    const { session, id } = page();
    const cache = new OffsetRings();
    const calls = [1, 2, 3].map(() => workOutRings(session.state, [id], spec({ count: 3 }), cache, -1));
    expect(calls).toEqual([false, false, true]);
  });

  it('say how many fit inside one shape', () => {
    const { session, id } = page();
    expect(offsetGhosts(session.state, [id], spec({ count: 9, side: 'inside' }), new OffsetRings()).fit).toBe(2);
  });
});
