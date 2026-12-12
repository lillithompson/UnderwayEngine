import fs from 'fs';
import path from 'path';
import { MAT_IDENTITY, matMul, type Mat2D } from '@/engine/sceneTransform';
import type { Camera, Viewport } from '@/engine/types';
import { worldToScreen } from '../cameraMath';
import {
  INSERT_NONE, INSERT_PIECE_HALVES, INSERT_WHOLE_PIECE, POINT_HANDLE_HIT_RADIUS_PX,
  cameraScreenMatrix, hitPointHandle, layoutPointHandles, type InsertSpan, type PointHandle,
  type PointHandleLit,
} from '../pointHandles';

// The point handles' two pure parts: the layout of one polyline's handles
// at a zoom, and the hit test a press is answered by. The overlay that
// draws them is pointHandleOverlay.test.

// Points in world cells, through a camera over a view 320 px wide: 32
// cells span zoom × 320 px, so a cell is 10 px at zoom 1.
const VIEWPORT: Viewport = { width: 320, height: 480, topInset: 0, rightInset: 0, bottomInset: 0, leftInset: 0 };
const cameraAt = (zoom: number): Camera => ({ zoom, offsetX: 0, offsetY: 0 });
const atZoom = (zoom: number) => cameraScreenMatrix(cameraAt(zoom), VIEWPORT);

/** An L: a piece 4 cells long, then one 3 cells long. */
const L: readonly (readonly [number, number])[] = [[2, 2], [6, 2], [6, 5]];

const kinds = (hs: readonly PointHandle[]) => hs.map((h) => h.kind);
const inserts = (hs: readonly PointHandle[]) => hs.filter((h) => h.kind === 'insert');

describe('cameraScreenMatrix', () => {
  it('maps world cells where worldToScreen does, at any camera', () => {
    const cams: Camera[] = [cameraAt(1), { zoom: 2.5, offsetX: 37, offsetY: -12 }, { zoom: 0.2, offsetX: -5, offsetY: 90 }];
    for (const cam of cams) {
      const m = cameraScreenMatrix(cam, VIEWPORT);
      for (const [x, y] of [[0, 0], [16, 16], [-3.5, 40]]) {
        const want = worldToScreen(x, y, cam, VIEWPORT);
        expect(m.a * x + m.c * y + m.e).toBeCloseTo(want.x, 9);
        expect(m.b * x + m.d * y + m.f).toBeCloseTo(want.y, 9);
      }
    }
  });

  it('is a fresh matrix each call, not a view of its scratch', () => {
    const one = cameraScreenMatrix(cameraAt(1), VIEWPORT);
    const two = cameraScreenMatrix(cameraAt(3), VIEWPORT);
    expect(one.a).toBeCloseTo(10, 9);
    expect(two.a).toBeCloseTo(30, 9);
  });
});

describe('layoutPointHandles', () => {
  it('lists each point and then the "+" of the piece after it, in screen px', () => {
    const hs = layoutPointHandles(L, atZoom(2), { minPiecePx: 40 });
    // At zoom 2 a cell is 20 px: the pieces are 80 and 60 px.
    const m = atZoom(2);
    const at = (x: number, y: number) => ({ x: m.a * x + m.e, y: m.d * y + m.f });
    expect(hs).toEqual([
      { kind: 'pinned', index: 0, ...at(2, 2) },
      { kind: 'insert', piece: 0, part: 0, ...at(4, 2) },
      { kind: 'point', index: 1, ...at(6, 2), lit: 'none' },
      { kind: 'insert', piece: 1, part: 0, ...at(6, 3.5) },
      { kind: 'pinned', index: 2, ...at(6, 5) },
    ]);
  });

  it('offers a "+" only on a piece at least minPiecePx long on screen, so it comes and goes with the zoom', () => {
    // Zoom 0.5: 20 and 15 px. Zoom 1: 40 and 30 px. Zoom 2: 80 and 60 px.
    expect(inserts(layoutPointHandles(L, atZoom(0.5), { minPiecePx: 40 }))).toEqual([]);
    expect(inserts(layoutPointHandles(L, atZoom(1), { minPiecePx: 40 })).map((h) => h.kind === 'insert' && h.piece))
      .toEqual([0]);
    expect(inserts(layoutPointHandles(L, atZoom(2), { minPiecePx: 40 })).map((h) => h.kind === 'insert' && h.piece))
      .toEqual([0, 1]);
    // The points themselves are there at every zoom.
    for (const zoom of [0.5, 1, 2]) {
      expect(kinds(layoutPointHandles(L, atZoom(zoom), { minPiecePx: 40 })).filter((k) => k !== 'insert'))
        .toEqual(['pinned', 'point', 'pinned']);
    }
  });

  it('counts a piece exactly minPiecePx long as long enough', () => {
    const hs = layoutPointHandles([[0, 0], [40, 0]], MAT_IDENTITY, { minPiecePx: 40 });
    expect(inserts(hs)).toHaveLength(1);
    expect(inserts(layoutPointHandles([[0, 0], [39.99, 0]], MAT_IDENTITY, { minPiecePx: 40 }))).toEqual([]);
  });

  it('measures a piece as drawn, through a map that turns and scales it', () => {
    // A quarter turn and a scale of 10: a piece 5 units long is 50 px, in y.
    const turn: Mat2D = { a: 0, b: 10, c: -10, d: 0, e: 100, f: 100 };
    const hs = layoutPointHandles([[0, 0], [5, 0]], turn, { minPiecePx: 50 });
    expect(hs).toEqual([
      { kind: 'pinned', index: 0, x: 100, y: 100 },
      { kind: 'insert', piece: 0, part: 0, x: 100, y: 125 },
      { kind: 'pinned', index: 1, x: 100, y: 150 },
    ]);
    // A line held in a frame of its own, composed onto the camera.
    const frame: Mat2D = { a: 4, b: 0, c: 0, d: 4, e: 2, f: 2 };
    const composed = layoutPointHandles([[0, 0], [1, 0]], matMul(atZoom(1), frame), { minPiecePx: 40 });
    expect(inserts(composed)).toHaveLength(1); // 4 cells at 10 px a cell
  });

  it('pins the two ends by default, and a lone point is a pinned mark', () => {
    const hs = layoutPointHandles([[0, 0], [10, 0], [20, 0], [30, 0]], MAT_IDENTITY, { minPiecePx: 100 });
    expect(kinds(hs)).toEqual(['pinned', 'point', 'point', 'pinned']);
    expect(layoutPointHandles([[5, 5]], MAT_IDENTITY, { minPiecePx: 1 }))
      .toEqual([{ kind: 'pinned', index: 0, x: 5, y: 5 }]);
    expect(layoutPointHandles([], MAT_IDENTITY, { minPiecePx: 1 })).toEqual([]);
  });

  it('pins exactly the points the caller says', () => {
    const line: [number, number][] = [[0, 0], [10, 0], [20, 0]];
    expect(kinds(layoutPointHandles(line, MAT_IDENTITY, { minPiecePx: 100, pinned: () => false })))
      .toEqual(['point', 'point', 'point']);
    expect(kinds(layoutPointHandles(line, MAT_IDENTITY, { minPiecePx: 100, pinned: (i) => i === 1 })))
      .toEqual(['point', 'pinned', 'point']);
  });

  it('lights the points the caller says, and never a pinned mark', () => {
    const line: [number, number][] = [[0, 0], [10, 0], [20, 0], [30, 0]];
    const lit = (i: number): PointHandleLit => (i === 1 ? 'selected' : i === 2 || i === 3 ? 'linked' : 'none');
    const hs = layoutPointHandles(line, MAT_IDENTITY, { minPiecePx: 100, lit });
    expect(hs.map((h) => (h.kind === 'point' ? h.lit : h.kind))).toEqual(['pinned', 'selected', 'linked', 'pinned']);
  });

  it('puts a "+" at the middle of each half of a piece that offers halves, each half held to the minimum on its own', () => {
    const line: [number, number][] = [[0, 0], [100, 0], [160, 0]];
    const halves = (piece: number) => (piece === 0 ? INSERT_PIECE_HALVES : INSERT_WHOLE_PIECE);
    // Piece 0 is 100 px, so each half is 50: two "+". Piece 1 is 60: one.
    expect(inserts(layoutPointHandles(line, MAT_IDENTITY, { minPiecePx: 40, inserts: halves }))).toEqual([
      { kind: 'insert', piece: 0, part: 0, x: 25, y: 0 },
      { kind: 'insert', piece: 0, part: 1, x: 75, y: 0 },
      { kind: 'insert', piece: 1, part: 0, x: 130, y: 0 },
    ]);
    // At minPiecePx 60 the halves (50 each) are too short while the whole
    // of piece 1 (60) is not.
    expect(inserts(layoutPointHandles(line, MAT_IDENTITY, { minPiecePx: 60, inserts: halves }))).toEqual([
      { kind: 'insert', piece: 1, part: 0, x: 130, y: 0 },
    ]);
  });

  it('offers no "+" on a piece the caller suppresses, and spans of the caller’s own where it gives them', () => {
    const line: [number, number][] = [[0, 0], [100, 0], [200, 0]];
    const none = layoutPointHandles(line, MAT_IDENTITY, { minPiecePx: 10, inserts: () => INSERT_NONE });
    expect(inserts(none)).toEqual([]);
    expect(kinds(none)).toEqual(['pinned', 'point', 'pinned']);
    const own: readonly InsertSpan[] = [[0, 0.2], [0.6, 1]];
    const hs = layoutPointHandles(line, MAT_IDENTITY, {
      minPiecePx: 10, inserts: (piece) => (piece === 1 ? own : INSERT_NONE),
    });
    expect(inserts(hs)).toEqual([
      { kind: 'insert', piece: 1, part: 0, x: 110, y: 0 },
      { kind: 'insert', piece: 1, part: 1, x: 180, y: 0 },
    ]);
  });

  it('offers no "+" on a piece of no length, whatever the minimum', () => {
    const hs = layoutPointHandles([[3, 3], [3, 3]], MAT_IDENTITY, { minPiecePx: 0 });
    expect(inserts(hs)).toEqual([]);
  });
});

describe('hitPointHandle', () => {
  const point = (index: number, x: number, y: number): PointHandle => ({ kind: 'point', index, x, y, lit: 'none' });
  const plus = (piece: number, x: number, y: number): PointHandle => ({ kind: 'insert', piece, part: 0, x, y });

  it('grabs the nearest handle within the radius', () => {
    const hs = [point(0, 0, 0), point(1, 20, 0), plus(0, 10, 0)];
    expect(hitPointHandle(hs, 17, 0)).toBe(hs[1]);
    expect(hitPointHandle(hs, 2, 1)).toBe(hs[0]);
    expect(hitPointHandle(hs, 10, 3)).toBe(hs[2]);
  });

  it('answers null outside the radius, and grabs on its very edge', () => {
    const hs = [point(0, 100, 100)];
    expect(POINT_HANDLE_HIT_RADIUS_PX).toBe(18);
    expect(hitPointHandle(hs, 100 + 18, 100)).toBe(hs[0]);
    expect(hitPointHandle(hs, 100 + 18.01, 100)).toBeNull();
    expect(hitPointHandle(hs, 100 + 13, 100 + 13)).toBeNull(); // 18.4 px away
    expect(hitPointHandle([], 0, 0)).toBeNull();
  });

  it('takes a radius of the caller’s own', () => {
    const hs = [point(0, 0, 0)];
    expect(hitPointHandle(hs, 25, 0)).toBeNull();
    expect(hitPointHandle(hs, 25, 0, 30)).toBe(hs[0]);
  });

  it('prefers a point over a "+" at the same distance, in either order', () => {
    const p = point(1, 0, 0);
    const i = plus(0, 10, 0);
    expect(hitPointHandle([p, i], 5, 0)).toBe(p);
    expect(hitPointHandle([i, p], 5, 0)).toBe(p);
    // A pinned mark too: it is answered so a caller can decline it by name.
    const pin: PointHandle = { kind: 'pinned', index: 0, x: 0, y: 0 };
    expect(hitPointHandle([i, pin], 5, 0)).toBe(pin);
  });

  it('still lets a nearer "+" win over a farther point', () => {
    const p = point(1, 0, 0);
    const i = plus(0, 10, 0);
    expect(hitPointHandle([p, i], 6, 0)).toBe(i);
  });

  it('takes the first listed of two of the same standing at the same distance', () => {
    const a = point(1, 0, 0);
    const b = point(2, 10, 0);
    expect(hitPointHandle([a, b], 5, 0)).toBe(a);
    expect(hitPointHandle([b, a], 5, 0)).toBe(b);
  });

  it('reads a caller’s own handle type, and hands back the caller’s own object', () => {
    type Mine = { kind: 'corner' | 'insert'; x: number; y: number; tag: string };
    const hs: Mine[] = [{ kind: 'insert', x: 0, y: 0, tag: 'plus' }, { kind: 'corner', x: 4, y: 0, tag: 'c' }];
    const got: Mine | null = hitPointHandle(hs, 2, 0);
    expect(got?.tag).toBe('c');
  });

  it('is the radius the selection’s corner handles are grabbed by', () => {
    const SRC = fs.readFileSync(path.join(__dirname, '..', 'components', 'CanvasSurface.tsx'), 'utf8');
    expect(SRC).toContain(`const HANDLE_HIT_RADIUS_PX = ${POINT_HANDLE_HIT_RADIUS_PX};`);
  });
});
