/**
 * One rule for what is hidden: a leaf's own `hidden` flag, or a hide carried
 * down from ANY group above it. `hiddenUnder` is that rule against the set
 * `hiddenGroupIds` builds; the export, the page's anchor and the picker
 * must all agree with it (and with `isItemHidden`, its by-id form) on every
 * combination of flags down a nested chain — or a node is drawn that cannot
 * be picked, or anchors a page it is not drawn on (DrawBots report 5d7dfe1d).
 */

import { generateCompositionSVGCore } from '../compositionSVGCore';
import { computeContentBBox } from '../compositionNormalize';
import {
  findSceneObjectAtCell, hiddenGroupIds, hiddenUnder, isItemHidden,
} from '../compositionOps';
import { testGroup, testLine, testPage } from './compositionPage.test-utils';

jest.mock('@/native-shell/bridge/webBridge', () => ({ logToNative: jest.fn() }));

/** root > mid > inner, the leaf in inner: every one of the four flags on or
 *  off. */
const COMBOS = Array.from({ length: 16 }, (_, i) => ({
  root: !!(i & 1), mid: !!(i & 2), inner: !!(i & 4), own: !!(i & 8),
}));

function page(c: (typeof COMBOS)[number]) {
  const leaf = testLine('leaf', 0, { groupId: 'inner', hidden: c.own });
  return testPage({
    svgObjects: [leaf],
    groups: [
      testGroup('root', { hidden: c.root }),
      testGroup('mid', { parentGroupId: 'root', hidden: c.mid }),
      testGroup('inner', { parentGroupId: 'mid', hidden: c.inner }),
    ],
  });
}

const label = (c: (typeof COMBOS)[number]) =>
  Object.entries(c).filter(([, on]) => on).map(([k]) => k).join('+') || 'nothing';

describe('hiddenUnder', () => {
  test.each(COMBOS.map((c) => [label(c), c] as const))(
    'with %s hidden, the rule, the export, the anchor and the picker agree',
    async (_name, c) => {
      const state = page(c);
      const leaf = state.svgObjects[0];
      const expected = c.root || c.mid || c.inner || c.own;

      expect(hiddenUnder(leaf, hiddenGroupIds(state.groups))).toBe(expected);
      expect(isItemHidden(state, 'leaf')).toBe(expected);

      // The page's anchor: a hidden leaf does not drive it.
      const bbox = computeContentBBox(state.figures, state.svgObjects, [], [], state.groups);
      expect(bbox === null).toBe(expected);

      // The picker: a hidden leaf is not under the point it is drawn at.
      const hit = findSceneObjectAtCell(state, 1, 0.5, { pixelsOnly: true });
      expect(hit === null).toBe(expected);

      // The export: a hidden leaf draws no path.
      const svg = await generateCompositionSVGCore({
        name: 'page', figures: [], svgObjects: state.svgObjects, images: [], imageBlobs: {},
        texts: [], paintObjects: [], patternObjects: [], groups: state.groups,
        sceneOrder: ['leaf'], strokeScale: 0.04, loadFigure: async () => null,
      });
      expect(/<path[^>]*\/>/.test((svg ?? '').replace(/<defs>[\s\S]*?<\/defs>/g, ''))).toBe(!expected);
    },
  );

  test('a leaf in no group answers by its own flag alone', () => {
    const hidden = hiddenGroupIds([testGroup('g', { hidden: true })]);
    expect(hiddenUnder({}, hidden)).toBe(false);
    expect(hiddenUnder({ hidden: true }, hidden)).toBe(true);
    expect(hiddenUnder({ groupId: 'other' }, hidden)).toBe(false);
  });
});
