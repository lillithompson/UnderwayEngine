import type { RGBColor, TextObject } from '@/engine/types';
import { findItem } from '@/engine/compositionOps';
import { __resetGridSnapStoreForTest } from '@/engine/gridSnapStore';
import { makeBlankComposition } from '@/editor/blankComposition';
import {
  buildGroupSelectedMulti, buildManipulateNodes, buildPlaceLineShape, buildPlacePhotoPlaceholder,
  buildPlacePolyline, buildPlaceShape, buildPlaceText, buildRotateNodeFree,
  buildStraightenSelectedMulti, buildToggleLock, commitEntry, createEditorSession,
  resolveMultiSelectionBox, resolveSelectionBox, undo, type EditorSession, type SessionEntry,
} from '../editorSession';
import { snapBoxToGrid } from '../gridSnap';
import { TEST_PHOTO_PLACEHOLDER, turnOf } from './test-utils';

// The Layout sheet's Straighten squares a selection up AND puts it on the
// grid (DrawBots report 34a81dc8: "After straighten everything should be
// perfectly grid aligned"). It turned every unit to its nearest quarter and
// changed nothing else, so a shape drawn freehand came out upright and still
// between the gridlines. Each unit's box is now landed on the composition's
// visible grid: every corner on an intersection where the unit can take the
// box that asks for, its top-left corner there where it cannot.

const INK: RGBColor = { r: 40, g: 40, b: 40 };
const STYLE = { fontId: 'system', size: 2, color: INK } as TextObject['style'];

/** A blank page whose visible grid is `gridLevel` (step 2^gridLevel cells). */
function page(gridLevel = 0): EditorSession {
  return createEditorSession({ ...makeBlankComposition('straighten'), gridLevel });
}
function put(s: EditorSession, se: SessionEntry): [EditorSession, string] {
  return [commitEntry(s, se), se.id!];
}
const rect = (x: number, y: number, w: number, h: number) =>
  buildPlaceShape('rect', { cellX: x, cellY: y, cellWidth: w, cellHeight: h }, INK);
const turned = (s: EditorSession, id: string, deg: number) =>
  commitEntry(s, buildRotateNodeFree(s.state, id, deg)!);
const straightened = (s: EditorSession, ids: string[]) =>
  commitEntry(s, buildStraightenSelectedMulti(s.state, ids)!);
/** The box `ids` are DRAWN in, as [x, y, width, height]. Rounded at the
 *  ninth place: a box read back off a resize can stand a rounding's width
 *  from the one asked for. */
function ink(s: EditorSession, ids: string[]): number[] {
  const b = resolveMultiSelectionBox(s.state, ids)!;
  return [b.cellX, b.cellY, b.cellWidth, b.cellHeight].map((n) => +n.toFixed(9));
}

describe('snapBoxToGrid lands a box on the grid whole', () => {
  const box = (cellX: number, cellY: number, cellWidth: number, cellHeight: number) =>
    ({ cellX, cellY, cellWidth, cellHeight });

  test('each edge goes to its nearest gridline, at the grid\'s own step', () => {
    const b = box(2.9, 5.2, 4.4, 3.4);
    expect(snapBoxToGrid(b, 0)).toEqual(box(3, 5, 4, 4));
    expect(snapBoxToGrid(b, 1)).toEqual(box(2, 6, 6, 2));
    expect(snapBoxToGrid(b, -1)).toEqual(box(3, 5, 4.5, 3.5));
  });

  test('a box already on the grid comes back as it is', () => {
    expect(snapBoxToGrid(box(4, 8, 6, 2), 1)).toEqual(box(4, 8, 6, 2));
  });

  test('two edges nearest one gridline open to the grid square the middle is in', () => {
    // Both of x's edges are nearest 4, the middle past it; both of y's
    // nearest 2, the middle short of it.
    expect(snapBoxToGrid(box(3.9, 1.1, 0.6, 0.5), 1)).toEqual(box(4, 0, 2, 2));
    // Never thinner than one step, at any step.
    expect(snapBoxToGrid(box(50.6, 0.6, 0.3, 0.3), 3)).toEqual(box(48, 0, 8, 8));
  });

  test('an axis with no extent stays flat, on its nearest gridline', () => {
    expect(snapBoxToGrid(box(2.4, 20.7, 6.9, 0), 1)).toEqual(box(2, 20, 8, 0));
    expect(snapBoxToGrid(box(30.6, 2.2, 0, 6.9), 1)).toEqual(box(30, 2, 0, 8));
  });

  test('a coordinate rounded up to the origin is zero, not minus zero', () => {
    const b = snapBoxToGrid(box(-0.3, -0.2, 3.1, 0), 0);
    expect(Object.is(b.cellX, 0)).toBe(true);
    expect(Object.is(b.cellY, 0)).toBe(true);
  });
});

describe('Straighten squares a unit up and lands it on the visible grid', () => {
  test('a shape turned off the quarters: upright, every corner on an intersection', () => {
    let s = page();
    let a: string, b: string;
    [s, a] = put(s, rect(0.2, 0.3, 3.3, 1.9));
    [s, b] = put(s, rect(20.2, 0.3, 3.3, 1.9));
    s = turned(s, a, 37);
    const after = straightened(s, [a, b]);
    expect(turnOf(after.state, a)).toBeCloseTo(0);
    expect(ink(after, [a])).toEqual([0, 0, 4, 2]);
    // One that was upright all along is landed the same.
    expect(ink(after, [b])).toEqual([20, 0, 4, 2]);
  });

  test('a shape nearest an odd quarter lands the box it stands in there', () => {
    let s = page();
    let a: string, b: string;
    [s, a] = put(s, rect(10.4, 3.3, 2.7, 1.2));
    [s, b] = put(s, rect(0, 0, 2, 2));
    s = turned(s, a, 100);
    const after = straightened(s, [a, b]);
    // On its side about (11.75, 3.9): 1.2 wide and 2.7 tall, then landed.
    expect(turnOf(after.state, a)).toBeCloseTo(90);
    expect(ink(after, [a])).toEqual([11, 3, 1, 2]);
    // Its own box is still spelled upright: the long side is its width.
    const own = resolveSelectionBox(after.state, a)!;
    expect(own.bbox.cellWidth).toBeCloseTo(2);
    expect(own.bbox.cellHeight).toBeCloseTo(1);
  });

  test('the grid is the one the page shows: its level sets the step', () => {
    const landedAt = (level: number) => {
      let s = page(level);
      let a: string, b: string;
      [s, a] = put(s, rect(2.9, 5.2, 4.4, 3.4));
      [s, b] = put(s, rect(40, 40, 8, 8));
      return ink(straightened(s, [a, b]), [a]);
    };
    expect(landedAt(0)).toEqual([3, 5, 4, 4]);
    expect(landedAt(1)).toEqual([2, 6, 6, 2]);
    expect(landedAt(-1)).toEqual([3, 5, 4.5, 3.5]);
  });

  test('a shape thinner than a grid step takes one grid square', () => {
    let s = page(1);
    let a: string, b: string;
    [s, a] = put(s, rect(50.6, 0.6, 0.3, 0.3));
    [s, b] = put(s, rect(0, 0, 2, 2));
    expect(ink(straightened(s, [a, b]), [a])).toEqual([50, 0, 2, 2]);
  });

  test('square and on the grid already: nothing to do, and a second Straighten is null', () => {
    let s = page(1);
    let a: string, b: string;
    [s, a] = put(s, rect(4, 8, 6, 2));
    [s, b] = put(s, rect(20, 20, 2, 4));
    expect(buildStraightenSelectedMulti(s.state, [a, b])).toBeNull();
    [s, a] = put(s, rect(30.3, 0.4, 3.3, 2.6));
    s = turned(s, a, 37);
    const after = straightened(s, [a, b]);
    expect(buildStraightenSelectedMulti(after.state, [a, b])).toBeNull();
  });

  test('the turn and the landing are one undo step', () => {
    let s = page();
    let a: string, b: string;
    [s, a] = put(s, rect(0.2, 0.3, 3.3, 1.9));
    [s, b] = put(s, rect(10.4, 3.3, 2.7, 1.2));
    s = turned(turned(s, a, 37), b, 100);
    const before = [ink(s, [a]), ink(s, [b])];
    const back = undo(straightened(s, [a, b]));
    expect([ink(back, [a]), ink(back, [b])]).toEqual(before);
    expect(turnOf(back.state, a)).toBeCloseTo(37);
    expect(turnOf(back.state, b)).toBeCloseTo(100);
  });

  test('it lands the same with the Grid Snap preference off', () => {
    const landed = () => {
      let s = page();
      let a: string, b: string;
      [s, a] = put(s, rect(0.2, 0.3, 3.3, 1.9));
      [s, b] = put(s, rect(10.4, 3.3, 2.7, 1.2));
      const after = straightened(s, [a, b]);
      return [ink(after, [a]), ink(after, [b])];
    };
    try {
      __resetGridSnapStoreForTest(false);
      expect(landed()).toEqual([[0, 0, 4, 2], [10, 3, 3, 2]]);
      __resetGridSnapStoreForTest(true);
      expect(landed()).toEqual([[0, 0, 4, 2], [10, 3, 3, 2]]);
    } finally {
      __resetGridSnapStoreForTest();
    }
  });

  test('a locked member is left where it stands, turn and all', () => {
    let s = page();
    let a: string, b: string;
    [s, a] = put(s, rect(0.2, 0.3, 3.3, 1.9));
    [s, b] = put(s, rect(10.6, 0.6, 3.3, 3.3));
    s = turned(s, b, 30);
    s = commitEntry(s, buildToggleLock(s.state, b)!);
    const before = ink(s, [b]);
    const after = straightened(s, [a, b]);
    expect(ink(after, [b])).toEqual(before);
    expect(turnOf(after.state, b)).toBeCloseTo(30);
    expect(ink(after, [a])).toEqual([0, 0, 4, 2]);
  });
});

describe('Straighten lands a simple H/V line by its stroke', () => {
  test('both ends on intersections and the stroke along a gridline', () => {
    let s = page(1);
    let h: string, v: string;
    [s, h] = put(s, buildPlaceLineShape([2.4, 20.7], [9.3, 20.7], INK, 'line', 1)!);
    [s, v] = put(s, buildPlaceLineShape([30.6, 2.2], [30.6, 9.1], INK, 'line', 1)!);
    const after = straightened(s, [h, v]);
    expect(ink(after, [h])).toEqual([2, 20, 8, 0]);
    expect(ink(after, [v])).toEqual([30, 2, 0, 8]);
    // The box each is SELECTED by still straddles its stroke, a step thick:
    // half a step off the grid, which is what leaves the stroke on it.
    expect(resolveSelectionBox(after.state, h)!.bbox)
      .toEqual({ cellX: 2, cellY: 19, cellWidth: 8, cellHeight: 2 });
    expect(resolveSelectionBox(after.state, v)!.bbox)
      .toEqual({ cellX: 29, cellY: 2, cellWidth: 2, cellHeight: 8 });
    expect(resolveSelectionBox(after.state, h)!.freeAxis).toBe('x');
    expect(buildStraightenSelectedMulti(after.state, [h, v])).toBeNull();
  });

  test('a line turned off its axis is stood on the nearer one, on the grid', () => {
    let s = page();
    let h: string, b: string;
    [s, h] = put(s, buildPlaceLineShape([2.3, 8.4], [8.6, 8.4], INK, 'line', 0)!);
    [s, b] = put(s, rect(20, 20, 2, 2));
    s = turned(s, h, 80);
    const after = straightened(s, [h, b]);
    // Upright about its middle (5.45, 8.4): x 5.45, y 5.25 to 11.55.
    expect(turnOf(after.state, h)).toBeCloseTo(90);
    expect(ink(after, [h])).toEqual([5, 5, 0, 7]);
  });
});

describe('Straighten keeps what a new box would spoil, and moves it instead', () => {
  test('a picture is reframed onto the grid, and type in a drawn box reflows there', () => {
    let s = page();
    let img: string, txt: string;
    [s, img] = put(s, buildPlacePhotoPlaceholder(
      { cellX: 30.3, cellY: 0.4, cellWidth: 3.3, cellHeight: 2.6 }, TEST_PHOTO_PLACEHOLDER));
    [s, txt] = put(s, buildPlaceText('hello', STYLE, 0, 0,
      { bbox: { cellX: 20.3, cellY: 10.4, cellWidth: 5.4, cellHeight: 2.2 } }));
    const after = straightened(s, [img, txt]);
    expect(ink(after, [img])).toEqual([30, 0, 4, 3]);
    expect(ink(after, [txt])).toEqual([20, 10, 6, 3]);
    const item = findItem(after.state, txt)!.item as TextObject;
    expect(item.fixedSize).toBe(true);
    expect(item.style.size).toBe(2);
  });

  test('type that sizes itself keeps hugging its words: moved, never boxed', () => {
    let s = page();
    let txt: string, b: string;
    [s, txt] = put(s, buildPlaceText('hello', STYLE, 20.3, 20.3));
    [s, b] = put(s, rect(0, 0, 2, 2));
    const [x, y, w, h] = ink(s, [txt]);
    expect(Number.isInteger(x) && Number.isInteger(y)).toBe(false);
    const after = straightened(s, [txt, b]);
    expect(ink(after, [txt])).toEqual([Math.round(x), Math.round(y), w, h]);
    expect((findItem(after.state, txt)!.item as TextObject).fixedSize).toBeUndefined();
    expect(buildStraightenSelectedMulti(after.state, [txt, b])).toBeNull();
  });

  test('a node held to its aspect keeps its size and lands its top-left corner', () => {
    let s = page();
    let stk: string, b: string;
    [s, stk] = put(s, buildPlaceText('sun', STYLE, 30.3, 10.3, { sticker: true }));
    [s, b] = put(s, rect(0, 0, 2, 2));
    const [x, y, w, h] = ink(s, [stk]);
    const after = straightened(s, [stk, b]);
    expect(ink(after, [stk])).toEqual([Math.round(x), Math.round(y), w, h]);
  });

  test('a figure, which nothing resizes, the same', () => {
    let s: EditorSession = createEditorSession({
      ...makeBlankComposition('straighten-figure'),
      gridLevel: 0,
      figures: [{ id: 'fig1', name: 'Star', cellX: 0.3, cellY: 0.4, cellWidth: 2, cellHeight: 2 } as never],
      sceneOrder: ['fig1'],
    });
    let b: string;
    [s, b] = put(s, rect(10, 10, 2, 2));
    expect(ink(straightened(s, ['fig1', b]), ['fig1'])).toEqual([0, 0, 2, 2]);
  });

  test('a stroke with no width to scale is moved onto a gridline', () => {
    let s = page();
    let pl: string, b: string;
    // A freehand stroke that happens to be dead upright: no H/V line's
    // special editing, and a box nothing can stretch.
    [s, pl] = put(s, buildPlacePolyline([[20.3, 2.4], [20.3, 6.7]], INK)!);
    [s, b] = put(s, rect(0, 0, 2, 2));
    expect(ink(straightened(s, [pl, b]), [pl])).toEqual([20, 2, 0, 4.3]);
  });
});

describe('Straighten lands a wholly selected group as one piece', () => {
  /** Two rectangles side by side, bound: a piece 5 wide and 2.6 tall. */
  function grouped(level: number) {
    let s = page(level);
    let g1: string, g2: string;
    [s, g1] = put(s, rect(6.4, 10.2, 2, 2));
    [s, g2] = put(s, rect(9.4, 10.2, 2, 2.6));
    s = commitEntry(s, buildGroupSelectedMulti(s.state, [g1, g2])!);
    return { s, g1, g2 };
  }

  test('squared up about its middle, then its box put on the grid', () => {
    const { s, g1, g2 } = grouped(1);
    const askew = commitEntry(s, buildManipulateNodes(s.state, [g1, g2], 1, 20)!);
    const after = straightened(askew, [g1, g2]);
    expect(turnOf(after.state, g1)).toBeCloseTo(0);
    expect(turnOf(after.state, g2)).toBeCloseTo(0);
    expect(ink(after, [g1, g2])).toEqual([6, 10, 6, 2]);
    // Its members rode the one map: each keeps its place within the piece.
    const [x1, y1, w1, h1] = ink(after, [g1]);
    const [x2, y2, w2, h2] = ink(after, [g2]);
    expect([x1, y1, w1]).toEqual([6, 10, 2.4]);
    expect(h1).toBeCloseTo(2 * (2 / 2.6));
    expect([x2, y2, w2, h2]).toEqual([9.6, 10, 2.4, 2]);
    expect(buildStraightenSelectedMulti(after.state, [g1, g2])).toBeNull();
    // One step back: askew again, where it was.
    expect(ink(undo(after), [g1, g2])).toEqual(ink(askew, [g1, g2]));
  });

  test('a group holding a picture is moved and not stretched', () => {
    let s = page();
    let p1: string, p2: string;
    [s, p1] = put(s, rect(40.4, 10.2, 2, 2));
    [s, p2] = put(s, buildPlacePhotoPlaceholder(
      { cellX: 43.3, cellY: 10.4, cellWidth: 3.3, cellHeight: 2.6 }, TEST_PHOTO_PLACEHOLDER));
    s = commitEntry(s, buildGroupSelectedMulti(s.state, [p1, p2])!);
    const after = straightened(s, [p1, p2]);
    expect(ink(after, [p1, p2])).toEqual([40, 10, 6.2, 2.8]);
    expect(ink(after, [p1])).toEqual([40, 10, 2, 2]);
    expect(ink(after, [p2])).toEqual([42.9, 10.2, 3.3, 2.6]);
  });

  test('a member of a group not selected whole lands by itself', () => {
    const { s: start, g1, g2 } = grouped(1);
    const [s, a] = put(start, rect(20.2, 0.3, 3.3, 1.9));
    const after = straightened(s, [a, g1]);
    expect(ink(after, [g1])).toEqual([6, 10, 2, 2]);
    expect(ink(after, [g2])).toEqual([9.4, 10.2, 2, 2.6]);
  });
});
