import fs from 'fs';
import path from 'path';
import { FakeEl } from './test-utils';
import type { PointHandle } from '../pointHandles';
import {
  INSERT_CROSS_SIZE_PX, INSERT_CROSS_WIDTH_PX, INSERT_HANDLE_SIZE_PX, PINNED_MARK_SIZE_PX, POINT_HANDLE_BORDER,
  POINT_HANDLE_BORDER_PX, POINT_HANDLE_FILL, POINT_HANDLE_LAYERS, POINT_HANDLE_SIZE_PX, mountPointHandleOverlay,
  pointHandlePaths,
} from '../pointHandleOverlay';
import { SELECTION_BORDER_PX, SELECTION_COLOR } from '../selectionOutline';

// The point handles' overlay: six paths in one <svg> in the canvas's layer
// slot, written by reference. There is no renderer here, so the overlay is
// mounted on FakeEl (test-utils) and read back off it.

/** A layer slot: a FakeEl with the document the overlay mints its elements from. */
function fakeSlot(): FakeEl & { ownerDocument: { createElementNS(ns: string, tag: string): FakeEl } } {
  return Object.assign(new FakeEl('div'), {
    ownerDocument: {
      createElementNS: (ns: string, tag: string) => {
        expect(ns).toBe('http://www.w3.org/2000/svg');
        return new FakeEl(tag);
      },
    },
  });
}

const mount = (slot: FakeEl) => mountPointHandleOverlay(slot as unknown as HTMLElement);
const pathOf = (slot: FakeEl, layer: string) =>
  slot.children[0].children[0].children.find((p) => p.getAttribute('data-point-handles') === layer)!;

const PIN: PointHandle = { kind: 'pinned', index: 0, x: 10, y: 20 };
const POINT: PointHandle = { kind: 'point', index: 1, x: 50, y: 20, lit: 'none' };
const PLUS: PointHandle = { kind: 'insert', piece: 0, part: 0, x: 30, y: 20 };
const SELECTED: PointHandle = { kind: 'point', index: 2, x: 90, y: 60, lit: 'selected' };
const LINKED: PointHandle = { kind: 'point', index: 3, x: 130, y: 60, lit: 'linked' };

describe('pointHandlePaths', () => {
  it('draws a point as a square whose outer edge is the corner handle’s size', () => {
    // Side 10 less the 1 px edge, centred on (50, 20).
    expect(pointHandlePaths([POINT]).point).toBe('M45.5 15.5h9v9h-9Z');
    const side = POINT_HANDLE_SIZE_PX - POINT_HANDLE_BORDER_PX;
    expect(side + POINT_HANDLE_BORDER_PX).toBe(POINT_HANDLE_SIZE_PX);
  });

  it('draws a pinned mark as a smaller square, a "+" as a disc and a cross', () => {
    const d = pointHandlePaths([PIN, PLUS]);
    const pin = (PINNED_MARK_SIZE_PX - POINT_HANDLE_BORDER_PX) / 2;
    expect(d.pinned).toBe(`M${10 - pin} ${20 - pin}h${2 * pin}v${2 * pin}h${-2 * pin}Z`);
    const r = (INSERT_HANDLE_SIZE_PX - POINT_HANDLE_BORDER_PX) / 2;
    expect(d.insert).toBe(`M${30 - r} 20a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`);
    const c = INSERT_CROSS_SIZE_PX / 2;
    expect(d.insertCross).toBe(`M${30 - c} 20h${2 * c}M30 ${20 - c}v${2 * c}`);
    expect(d.point).toBe('');
  });

  it('sends a lit point to its own look, the linked one inset for its wider edge', () => {
    const d = pointHandlePaths([POINT, SELECTED, LINKED]);
    expect(d.point).toBe('M45.5 15.5h9v9h-9Z');
    expect(d.selected).toBe('M85.5 55.5h9v9h-9Z');
    const side = POINT_HANDLE_SIZE_PX - SELECTION_BORDER_PX;
    expect(d.linked).toBe(`M${130 - side / 2} ${60 - side / 2}h${side}v${side}h${-side}Z`);
  });

  it('runs every handle of a look into its one path', () => {
    const d = pointHandlePaths([POINT, { ...POINT, x: 70 }]);
    expect(d.point).toBe('M45.5 15.5h9v9h-9ZM65.5 15.5h9v9h-9Z');
  });

  it('is empty for every look when there are no handles', () => {
    const d = pointHandlePaths([]);
    for (const layer of POINT_HANDLE_LAYERS) expect(d[layer]).toBe('');
  });
});

describe('mountPointHandleOverlay', () => {
  it('mounts one pointer-inert <svg> filling the slot, with the six looks in drawing order', () => {
    const slot = fakeSlot();
    const overlay = mount(slot);
    expect(slot.children).toHaveLength(1);
    const svg = slot.children[0];
    expect(overlay.svg).toBe(svg);
    expect(svg.tag).toBe('svg');
    const style = svg.getAttribute('style')!;
    for (const rule of ['position:absolute', 'width:100%', 'height:100%', 'overflow:visible', 'pointer-events:none']) {
      expect(style).toContain(rule);
    }
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    const group = svg.children[0];
    expect(group.tag).toBe('g');
    expect(group.children.map((p) => p.getAttribute('data-point-handles')))
      .toEqual(['pinned', 'insert', 'insertCross', 'point', 'linked', 'selected']);
    expect(group.children.every((p) => p.tag === 'path' && p.getAttribute('d') === '')).toBe(true);
  });

  it('paints each look once, at mount, in the corner handle’s inks and the selection blue', () => {
    const slot = fakeSlot();
    mount(slot);
    const paint = (layer: string) => {
      const p = pathOf(slot, layer);
      return [p.getAttribute('fill'), p.getAttribute('stroke'), p.getAttribute('stroke-width')];
    };
    expect(paint('point')).toEqual([POINT_HANDLE_FILL, POINT_HANDLE_BORDER, '1']);
    expect(paint('pinned')).toEqual([POINT_HANDLE_BORDER, POINT_HANDLE_FILL, '1']);
    expect(paint('insert')).toEqual([POINT_HANDLE_FILL, POINT_HANDLE_BORDER, '1']);
    expect(paint('insertCross')).toEqual(['none', SELECTION_COLOR, String(INSERT_CROSS_WIDTH_PX)]);
    expect(paint('selected')).toEqual([SELECTION_COLOR, POINT_HANDLE_BORDER, '1']);
    expect(paint('linked')).toEqual([POINT_HANDLE_FILL, SELECTION_COLOR, String(SELECTION_BORDER_PX)]);
  });

  it('draws by reference: the same elements every frame, and only a look that changed is rewritten', () => {
    const slot = fakeSlot();
    const overlay = mount(slot);
    const group = slot.children[0].children[0];
    const elements = [...group.children];
    overlay.draw([PIN, PLUS, POINT]);
    const d = pointHandlePaths([PIN, PLUS, POINT]);
    for (const layer of POINT_HANDLE_LAYERS) expect(pathOf(slot, layer).getAttribute('d')).toBe(d[layer]);

    const writes = elements.map((el) => jest.spyOn(el, 'setAttribute'));
    // A frame that moves only the point rewrites only the point's path.
    overlay.draw([PIN, PLUS, { ...POINT, x: 52 }]);
    expect(writes.map((w) => w.mock.calls.length)).toEqual([0, 0, 0, 1, 0, 0]);
    expect(pathOf(slot, 'point').getAttribute('d')).toBe(pointHandlePaths([{ ...POINT, x: 52 }]).point);
    // The same frame again writes nothing.
    overlay.draw([PIN, PLUS, { ...POINT, x: 52 }]);
    expect(writes.map((w) => w.mock.calls.length)).toEqual([0, 0, 0, 1, 0, 0]);
    expect(group.children).toHaveLength(elements.length);
    expect(group.children.every((el, i) => el === elements[i])).toBe(true);
  });

  it('clears every look on an empty list', () => {
    const slot = fakeSlot();
    const overlay = mount(slot);
    overlay.draw([PIN, PLUS, POINT, SELECTED, LINKED]);
    overlay.draw([]);
    for (const layer of POINT_HANDLE_LAYERS) expect(pathOf(slot, layer).getAttribute('d')).toBe('');
  });

  it('leaves room in its <svg> for a host’s own marks beside the handles', () => {
    const slot = fakeSlot();
    const overlay = mount(slot);
    const mine = new FakeEl('g');
    (overlay.svg as unknown as FakeEl).appendChild(mine);
    overlay.draw([POINT]);
    const svg = slot.children[0];
    expect(svg.children).toHaveLength(2);
    expect(svg.children[0].getAttribute('data-point-handles')).toBe('');
    expect(svg.children[1]).toBe(mine);
  });

  it('takes its <svg> out of the slot on destroy, once, and draws nothing after', () => {
    const slot = fakeSlot();
    const overlay = mount(slot);
    const point = slot.children[0].children[0].children[3];
    overlay.destroy();
    expect(slot.children).toHaveLength(0);
    expect(() => overlay.destroy()).not.toThrow();
    overlay.draw([POINT]);
    expect(point.getAttribute('d')).toBe('');
  });
});

describe('the look is the selection’s corner handles’', () => {
  // CanvasSurface keeps its corner handle's numbers to itself. Until it
  // reads them from here, the suite holds the two together.
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'components', 'CanvasSurface.tsx'), 'utf8');

  it('has the corner handle’s size, fill and edge', () => {
    expect(SRC).toContain(`const HANDLE_SIZE_PX = ${POINT_HANDLE_SIZE_PX};`);
    expect(SRC).toContain(`const HANDLE_FILL = '${POINT_HANDLE_FILL}';`);
    expect(SRC).toContain(`const HANDLE_BORDER = '${POINT_HANDLE_BORDER}';`);
    expect(SRC).toContain(`border: \`${POINT_HANDLE_BORDER_PX}px solid \${HANDLE_BORDER}\``);
  });
});

describe('it is drawn by reference, never through React', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'pointHandleOverlay.ts'), 'utf8');

  it('imports nothing of React', () => {
    expect(SRC).not.toMatch(/from 'react'/);
    expect(SRC).not.toMatch(/useState|useReducer|setState/);
  });
});
