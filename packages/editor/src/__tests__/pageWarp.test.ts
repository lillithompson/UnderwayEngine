import { readFileSync } from 'fs';
import { join } from 'path';
import { computeSVGBbox } from '@/engine/sceneGraph';
import type { PathSegment } from '@/engine/types';
import {
  BOX_RING, WARP_MAX_PIECES, WARP_PIECE_PX, finePieces, outlinePoint, seenBoxD, seenPathD, seenRingD, seenScaleAt, shapeRings,
  type OutlinePlace, type PointMap,
} from '../pageWarp';
import { declarationBody, sliceBetween } from './sourceSlice';

/** The body of a plain arrow `const <name> = (…) => {`, to its own close. */
const arrowBody = (src: string, name: string) => sliceBetween(src, `\n  const ${name} = (`, '\n  };\n');

// A page a host draws bent (pageWarp.ts): the maths of what is drawn over
// it, and, as there is no renderer, the surface's wiring by its source.

/** A map that leans a line over, and is its own kind of not-a-similarity. */
const bow: PointMap = (x, y) => ({ x: x + (y * y) / 100, y });

const numbers = (d: string) => (d.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);

describe('a line as it is seen', () => {
  test('with no map it is the line itself', () => {
    expect(seenPathD([0, 0, 10, 0, 10, 20], false, null)).toBe('M0 0L10 0L10 20');
    expect(seenPathD([0, 0, 10, 0, 10, 20], true, null)).toBe('M0 0L10 0L10 20Z');
    expect(seenPathD([], true, null)).toBe('');
  });

  test('with one it is cut short enough to curve, and every point of it is mapped', () => {
    const d = seenPathD([0, 0, 0, 80], false, bow);
    const at = numbers(d);
    expect(at.length / 2).toBe(80 / WARP_PIECE_PX + 1);
    for (let i = 0; i < at.length; i += 2) expect(at[i]).toBeCloseTo((at[i + 1] * at[i + 1]) / 100, 9);
    expect(at.slice(-2)).toEqual([64, 80]);
  });

  test('a closed one is closed by its Z, with no second copy of its first point', () => {
    const at = numbers(seenPathD([0, 0, 16, 0, 16, 16, 0, 16], true, (x, y) => ({ x, y })));
    // Two pieces a side: four corners and four middles.
    expect(at.length / 2).toBe(8);
  });

  test('a line zoomed far past the screen costs no more than the most pieces', () => {
    expect(numbers(seenPathD([0, 0, 1e6, 0], false, bow)).length / 2).toBe(WARP_MAX_PIECES + 1);
  });

  test('a box is the same from any two of its opposite corners', () => {
    expect(seenBoxD({ x: 30, y: 40 }, { x: 10, y: 5 }, null)).toBe('M10 5L30 5L30 40L10 40Z');
    expect(seenBoxD({ x: 10, y: 40 }, { x: 30, y: 5 }, null)).toBe('M10 5L30 5L30 40L10 40Z');
  });
});

describe('a draft in pieces', () => {
  const line: PathSegment = { kind: 'line', start: [0, 0], end: [4, 0] };
  const arc: PathSegment = { kind: 'arc', start: [1, 0], end: [0, 1], center: [0, 0] };

  test('a long line is cut and a short one is handed back', () => {
    const cut = finePieces([line], 1);
    expect(cut).toHaveLength(4);
    expect(cut[0].start).toEqual([0, 0]);
    expect(cut[3].end).toBe(line.end);
    expect(finePieces([line], 10)[0]).toBe(line);
  });

  test('an arc goes over as its own curve: no piece keeps a radius', () => {
    const cut = finePieces([arc], 0.1);
    expect(cut.every((s) => s.kind === 'line')).toBe(true);
    for (const s of cut) expect(Math.hypot(s.end[0], s.end[1])).toBeGreaterThan(0.99);
    expect(cut[cut.length - 1].end).toEqual([0, 1]);
    const { cellWidth, cellHeight } = computeSVGBbox(cut);
    expect([cellWidth, cellHeight]).toEqual([1, 1]);
  });
});

describe('how large the page is seen', () => {
  test('is 1 with no map, and the root of the area a map makes of a square', () => {
    expect(seenScaleAt(null, 3, 4)).toBe(1);
    expect(seenScaleAt((x, y) => ({ x: 3 * x, y: 3 * y }), 3, 4)).toBeCloseTo(3, 9);
    expect(seenScaleAt((x, y) => ({ x: 4 * x, y }), 3, 4)).toBeCloseTo(2, 9);
    // A map that turns the page over has a size all the same.
    expect(seenScaleAt((x, y) => ({ x: -x, y }), 3, 4)).toBeCloseTo(1, 9);
  });
});

describe('the selection’s outline, read off its element', () => {
  const flat = { translateX: 100, translateY: 200, scale: 2 };
  const place = (matrix: Partial<OutlinePlace['matrix']> = {}): OutlinePlace => ({
    left: 10, top: 20, width: 40, height: 30, matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, ...matrix },
  });

  test('a point of the box goes through the world layer’s transform', () => {
    expect(outlinePoint(place(), flat, 0, 0)).toEqual({ x: 120, y: 240 });
    expect(outlinePoint(place(), flat, 1, 1)).toEqual({ x: 200, y: 300 });
  });

  test('the element’s own transform acts about its centre, as CSS has it', () => {
    // A quarter turn clockwise on a y-down screen: the top left goes to the top right.
    const turned = outlinePoint(place({ a: 0, b: 1, c: -1, d: 0 }), flat, 0, 0);
    expect(turned).toEqual({ x: 100 + (30 + 15) * 2, y: 200 + (35 - 20) * 2 });
    expect(outlinePoint(place({ e: 5, f: -5 }), flat, 0, 0)).toEqual({ x: 130, y: 230 });
  });

  test('the box’s ring is its four corners, mapped', () => {
    expect(seenRingD(BOX_RING, place(), flat, null)).toBe('M120 240L200 240L200 300L120 300Z');
    const at = numbers(seenRingD(BOX_RING, place(), flat, bow));
    expect(at.length / 2).toBe(2 * (80 / WARP_PIECE_PX + Math.ceil(60 / WARP_PIECE_PX)));
    for (let i = 0; i < at.length; i += 2) {
      expect(at[i] - (at[i + 1] * at[i + 1]) / 100).toBeGreaterThan(119.9);
    }
  });

  test('the object’s own border is stretched over the box, and turned over where the node is', () => {
    const shape = { d: 'M 0,0 L 10,0 L 10,20 Z', units: { x: 0, y: 0, width: 10, height: 20 } };
    expect(shapeRings(shape)[0].points.slice(0, 6)).toEqual([0, 0, 1, 0, 1, 1]);
    expect(shapeRings({ ...shape, transform: 'matrix(1 0 0 -1 0 20)' })[0].points.slice(0, 6)).toEqual([0, 1, 1, 1, 1, 0]);
  });
});

describe('CanvasSurface on a bent page', () => {
  const SRC = readFileSync(join(__dirname, '..', 'components', 'CanvasSurface.tsx'), 'utf8');
  const press = sliceBetween(SRC, 'const onPointerDown = (e: React.PointerEvent) => {', 'const onPointerMove = (');
  const move = sliceBetween(SRC, 'const onPointerMove = (e: React.PointerEvent) => {', '/** A settled tap (no drag) on the canvas');
  const release = sliceBetween(SRC, 'const endGesture = (e: React.PointerEvent', "// Disarm iOS's text-selection loupe");

  test('the prop is optional, and left out every point is handed back as it came', () => {
    const props = sliceBetween(SRC, '\ninterface CanvasSurfaceProps {', '\n}\n');
    expect(props).toMatch(/\*\/\n {2}pageWarp\?: PageWarp \| null;\n/);
    expect(sliceBetween(SRC, '\nexport function CanvasSurface({', '}: CanvasSurfaceProps)')).toContain(' pageWarp = null,');
    expect(arrowBody(SRC, 'onPage')).toMatch(/return warp \? .* : pt;/);
    expect(arrowBody(SRC, 'seenAt')).toMatch(/return warp \? .* : pt;/);
    expect(arrowBody(SRC, 'writeSeenOutline')).toContain('if (!see || !group || !outline) return;');
  });

  test('every pointer event is read as the finger, and as the point of the page under it', () => {
    for (const body of [press, move, release]) {
      expect(body).toContain('const seen = localPoint(e);');
      expect(body).toContain('const pt = onPage(seen);');
      expect(body).not.toContain('const pt = localPoint(e)');
    }
    // The fingers themselves are what a pinch and a multi-finger tap read.
    expect(press).toContain('pointersRef.current.set(e.pointerId, seen);');
    expect(move).toContain('pointers.set(e.pointerId, seen);');
  });

  test('the host’s hooks and the camera get the finger, and never the point of the page', () => {
    for (const body of [press, move, release]) {
      expect(body).not.toMatch(/(?:onPointerMove|onPointerUp|onPointerDown|beforePick|onLongPressMove|onSuperLongPressMove)\?\.\(pt\./);
    }
    expect(press).not.toMatch(/mode: 'pan'[^}]*startX: pt\.x/);
    expect(press).not.toContain('beginMiddlePan(e, pt)');
    expect(sliceBetween(move, "case 'pan': {", 'return;')).toContain('const dx = seen.x - g.startX;');
  });

  test('the tap slop is the finger’s own travel, wherever it presses', () => {
    expect(move).not.toMatch(/Math\.hypot\([^)]*\) <=? TAP_SLOP_PX/);
    expect(move.match(/travelled\(\) <=? TAP_SLOP_PX/g)!.length).toBeGreaterThanOrEqual(10);
    expect(press).toContain('pressSeenRef.current = seen;');
  });

  test('the ring is written after a render, a move, a release and a camera frame', () => {
    expect(SRC).toContain('useLayoutEffect(() => { writeSeenOutline(); });');
    expect(declarationBody(SRC, 'applyLiveCamera')).toContain('writeSeenOutline();');
    expect(move).toContain('writeSeenOutline();');
    expect(SRC).toContain('onPointerUp={(e) => { endGesture(e, false); writeSeenOutline(); }}');
    // And the flat page's outline, which it is read from, goes unseen.
    expect(SRC).toContain("...(pageWarp ? { visibility: 'hidden' } : null),");
  });

  test('what the hidden world layer alone would show is handed to the host', () => {
    expect(arrowBody(SRC, 'previewWhileHidden')).toContain('if (!pageHiddenRef.current) return;');
    expect(move.match(/previewWhileHidden\(/g)).toHaveLength(2);
    for (const end of ['resetDragEl', 'dropFramePreview']) expect(arrowBody(SRC, end)).toContain('endHiddenPreview();');
    expect(arrowBody(SRC, 'stampPaintAt')).toContain("if (pageHiddenRef.current && g.kind !== 'push') {");
    // The preview's entry is the release's own.
    expect(arrowBody(SRC, 'finishPaintStroke').match(/brushEntry\(g\)/g)).toHaveLength(2);
  });
});

describe('the eyedropper over a bent page', () => {
  const EYEDROPPER = readFileSync(join(__dirname, '..', 'components', 'EyedropperLayer.tsx'), 'utf8');

  test('samples the point of the flat page under its crosshair, and the crosshair’s own with no bend', () => {
    const moved = sliceBetween(EYEDROPPER, 'const onPositionChange = useCallback(', '}, [state, snapshotRef, pageWarp]);');
    expect(moved).toContain('const at = pageWarp ? pageWarp.toPage(localX, localY, camera, viewport) : { x: localX, y: localY };');
    expect(moved).toContain('screenToWorld(at.x, at.y, camera, viewport)');
    expect(EYEDROPPER).toContain('pageWarp = null,');
  });
});
