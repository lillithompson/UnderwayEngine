import { readFileSync } from 'fs';
import { join } from 'path';
import { TRI_ROW } from '@/engine/compositionCellMath';
import type { CompositionState, GridKind } from '@/engine/types';
import type { CommonEditorConfig } from '../formats/editorConfig';
import { stateOnGridKind } from '../gridLevel';
import {
  SNAP_ANGLE_DEG, SNAP_ANGLE_DEG_TRIANGLES, snapAngleDeg, snapAngleStepDeg, snapBoxToGrid, snapDragDelta,
  snapPoint, snapScaleFactor, snapTwistDeltaDeg,
} from '../gridSnap';

// Grid Snap on a grid of TRIANGLES (`CompositionState.gridKind`): where a
// point, a drag and a turn land, what is left as it is, and that a page of
// squares is snapped exactly as it was before there were kinds.

const BOX = { cellX: 0.3, cellY: 1.7, cellWidth: 2.4, cellHeight: 1.1 };
/** A lattice point: row j is half a side over, and TRI_ROW of a side down. */
const at = (i: number, j: number, step = 1) => ({ cellX: (i + j / 2) * step, cellY: j * TRI_ROW * step });
const near = (got: { cellX: number; cellY: number }, want: { cellX: number; cellY: number }) => {
  expect(got.cellX).toBeCloseTo(want.cellX, 12);
  expect(got.cellY).toBeCloseTo(want.cellY, 12);
};

describe('a page of squares', () => {
  it('snaps the same whether its kind is unsaid or said', () => {
    for (const [x, y, level] of [[0.3, 0.8, 0], [5.49, -2.51, 1], [-7.2, 3.3, -1]]) {
      expect(snapPoint(x, y, level, true, 'squares')).toEqual(snapPoint(x, y, level, true));
      expect(snapDragDelta(BOX, x, y, level, true, { kind: 'squares' })).toEqual(snapDragDelta(BOX, x, y, level, true));
      expect(snapDragDelta(BOX, x, y, level, true, { angleDeg: 30, kind: 'squares' }))
        .toEqual(snapDragDelta(BOX, x, y, level, true, { angleDeg: 30 }));
      expect(snapBoxToGrid(BOX, level, 'squares')).toEqual(snapBoxToGrid(BOX, level));
      expect(snapScaleFactor(BOX, 1.37, level, true, 'squares')).toBe(snapScaleFactor(BOX, 1.37, level, true));
    }
    for (const deg of [-100, -30, 10, 22.4, 22.6, 200]) {
      expect(snapAngleDeg(deg, true, 'squares')).toBe(snapAngleDeg(deg, true));
      expect(snapTwistDeltaDeg(10, deg, true, 'squares')).toBe(snapTwistDeltaDeg(10, deg, true));
    }
    expect(snapAngleStepDeg()).toBe(SNAP_ANGLE_DEG);
    expect(snapAngleStepDeg('squares')).toBe(45);
  });
});

describe('a page of triangles', () => {
  const KIND: GridKind = 'triangles';

  it('snaps a point to the nearest point of the lattice, at the level’s step', () => {
    near(snapPoint(0.2, 0.1, 0, true, KIND), at(0, 0));
    near(snapPoint(0.5, 0.7, 0, true, KIND), at(0, 1));
    near(snapPoint(0.45, 0.8, 0, true, KIND), at(0, 1));
    // A level up the side is 2: (2.1, 1.6) is by the point one row down.
    near(snapPoint(1.1, 1.6, 1, true, KIND), at(0, 1, 2));
    near(snapPoint(-0.3, 0.2, -1, true, KIND), at(-1, 1, 0.5));
  });

  it('passes a point through with snap off', () => {
    expect(snapPoint(0.2, 0.1, 0, false, KIND)).toEqual({ cellX: 0.2, cellY: 0.1 });
  });

  it('moves a drag by a vector of the lattice, whatever the box and its turn', () => {
    const want = at(1, 1);
    for (const opts of [{}, { angleDeg: 37 }, { halfStepAxis: 'x' as const }]) {
      const d = snapDragDelta(BOX, 1.4, 0.9, 0, true, { ...opts, kind: KIND });
      expect(d.dxCells).toBeCloseTo(want.cellX, 12);
      expect(d.dyCells).toBeCloseTo(want.cellY, 12);
    }
  });

  it('so what is on the lattice stays on it, and what is off it stays as far off', () => {
    // A hexagon about a lattice point: none of its box's corners is a lattice point.
    const hexagonBox = { cellX: -1, cellY: -TRI_ROW, cellWidth: 2, cellHeight: 2 * TRI_ROW };
    const d = snapDragDelta(hexagonBox, 2.6, 1.9, 0, true, { kind: KIND });
    const centre = snapPoint(d.dxCells, d.dyCells, 0, true, KIND);
    expect(centre.cellX).toBeCloseTo(d.dxCells, 12);
    expect(centre.cellY).toBeCloseTo(d.dyCells, 12);
    // No drag, no pull: a thing is not tugged onto the lattice by being touched.
    expect(snapDragDelta(BOX, 0, 0, 0, true, { kind: KIND })).toEqual({ dxCells: 0, dyCells: 0 });
  });

  it('lands a turn on a twelfth', () => {
    expect(SNAP_ANGLE_DEG_TRIANGLES).toBe(30);
    expect(snapAngleStepDeg(KIND)).toBe(30);
    expect(snapAngleDeg(50, true, KIND)).toBe(60);
    expect(snapAngleDeg(-20, true, KIND)).toBe(-30);
    expect(snapAngleDeg(44, true, KIND)).toBe(30);
    expect(snapAngleDeg(50, false, KIND)).toBe(50);
    // A unit standing at 10° twisted by 40° lands ON 60°, not 40° further on.
    expect(snapTwistDeltaDeg(10, 40, true, KIND)).toBe(50);
    expect(snapTwistDeltaDeg(10, 40, false, KIND)).toBe(40);
  });

  it('leaves a size and a box as they are', () => {
    expect(snapScaleFactor(BOX, 1.37, 0, true, KIND)).toBe(1.37);
    expect(snapBoxToGrid(BOX, 0, KIND)).toBe(BOX);
  });
});

describe('who says which kind', () => {
  const src = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

  it('every snap the canvas and Straighten make reads the page’s own', () => {
    // A call that left the kind out would snap a page of triangles to squares.
    const surface = src('components/CanvasSurface.tsx');
    const calls = [...surface.matchAll(/\bsnap(?:Point|DragDelta|AngleDeg|TwistDeltaDeg|ScaleFactor)\([^;]*;/g)].map((m) => m[0]);
    expect(calls.length).toBeGreaterThanOrEqual(10);
    for (const call of calls) expect(call).toMatch(/gridKind/);
    const session = src('editorSession.ts');
    const landed = [...session.matchAll(/\bsnap(?:DragDelta|BoxToGrid)\([^;]*;/g)].map((m) => m[0]);
    expect(landed).toHaveLength(5);
    for (const call of landed) expect(call).toMatch(/state\.gridKind/);
  });

  it('a format offers kinds on its canvas, and one that names none offers none', () => {
    const none: CommonEditorConfig['canvas'] = { aspect: 1 };
    const both: CommonEditorConfig['canvas'] = { aspect: 1, gridKinds: ['squares', 'triangles'] };
    expect(none.gridKinds).toBeUndefined();
    expect(both.gridKinds).toEqual(['squares', 'triangles']);
  });
});

describe('turning a page to another kind', () => {
  const page = (gridKind?: GridKind) => ({ gridLevel: 2, gridKind } as CompositionState);
  const BOTH: readonly GridKind[] = ['squares', 'triangles'];

  it('sets the kind and nothing else', () => {
    const turned = stateOnGridKind(page(), 'triangles', BOTH);
    expect(turned).toEqual({ gridLevel: 2, gridKind: 'triangles' });
  });

  it('writes squares as no field, so the page saves what it saved before', () => {
    const back = stateOnGridKind(page('triangles'), 'squares', BOTH);
    expect(back).not.toBeNull();
    expect(back!.gridKind).toBeUndefined();
  });

  it('does nothing on a format that does not offer the kind, or a page already on it', () => {
    expect(stateOnGridKind(page(), 'triangles', undefined)).toBeNull();
    expect(stateOnGridKind(page(), 'triangles', ['squares'])).toBeNull();
    expect(stateOnGridKind(page(), 'squares', BOTH)).toBeNull();
    expect(stateOnGridKind(page('triangles'), 'triangles', BOTH)).toBeNull();
  });
});
