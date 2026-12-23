import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  BTN_SIZE, DEFAULT_LOCK_ACTION_INDEX, DEFAULT_RADIAL_ACTIONS, HOVER_SCALE, RADIAL_DISTANCE,
  getRadialOffsets, radialDistanceFor, radialFanLayout, radialFanOverflow, type RadialAction,
} from '../radialMenu';

// The canvas's two long-press menus as they are mounted (CanvasRadialMenus):
// the regular one's table is the package's unless a host page hands its own,
// with an action of its own beside the package's five. There is no renderer
// here, so what the pair passes down is read from its source, and that a
// longer table still makes a fan is asked of the geometry.

const SRC = readFileSync(resolve(__dirname, '..', 'components', 'CanvasRadialMenus.tsx'), 'utf8');
const menus = SRC.match(/<CanvasRadialMenu\s[\s\S]*?\/>/g) ?? [];

describe('the regular menu’s table', () => {
  it('is the package’s own, lock toggle and all, where a host hands none', () => {
    expect(SRC).toContain('radialActions = DEFAULT_RADIAL_ACTIONS, radialLockActionIndex = DEFAULT_LOCK_ACTION_INDEX,');
    expect(SRC).toMatch(/radialActions\?: RadialAction\[\];/);
    expect(SRC).toMatch(/radialLockActionIndex\?: number;/);
  });

  it('is what the regular menu is given, with the host’s callbacks, and never the super menu’s', () => {
    expect(menus).toHaveLength(2);
    const [regular, held] = menus;
    expect(regular).toContain('actions={radialActions}');
    expect(regular).toContain('actionCallbacks={radialMenuCallbacks}');
    expect(regular).toContain('lockActionIndex={radialLockActionIndex}');
    expect(held).toContain('actions={SUPER_RADIAL_ACTIONS}');
    expect(held).not.toMatch(/radialActions|lockActionIndex/);
  });

  it('keeps its lock toggle where it was when a host puts its own action after the five', () => {
    const own: RadialAction = { icon: 'swap-horizontal', getColor: () => '#fff' };
    const table: RadialAction[] = [...DEFAULT_RADIAL_ACTIONS, own];
    expect(table[DEFAULT_LOCK_ACTION_INDEX].activeIcon).toBe('lock');
    expect(table.indexOf(own)).toBe(DEFAULT_RADIAL_ACTIONS.length);
  });
});

describe('a table one longer than the package’s', () => {
  const n = DEFAULT_RADIAL_ACTIONS.length + 1;

  it('rides the same arc, its buttons clear of one another under a hovering finger', () => {
    expect(radialDistanceFor(n)).toBe(RADIAL_DISTANCE);
    const offsets = getRadialOffsets(n);
    for (let i = 1; i < n; i++) {
      const gap = Math.hypot(offsets[i].x - offsets[i - 1].x, offsets[i].y - offsets[i - 1].y);
      expect(gap).toBeGreaterThan(BTN_SIZE * HOVER_SCALE);
    }
  });

  it('fits a phone wherever the press lands away from its edges', () => {
    const viewport = { width: 390, height: 844 };
    for (const [x, y] of [[195, 40], [195, 800], [120, 400], [270, 400]]) {
      const { baseAngle, distance } = radialFanLayout(x, y, n, viewport);
      expect(radialFanOverflow(x, y, n, viewport, baseAngle, distance)).toBe(0);
    }
  });
});
