/**
 * One scene, one shape: a leaf's node carries the same keys whichever way
 * the leaf came into the graph (DrawBots report f995c96b).
 *
 * The read-in (`fromLegacy`, through `leafNodeFromLegacy`) wrote
 * `name: undefined` on every unnamed leaf, and the re-read of a content
 * edit (`regraphChangedLeaves`) left the key out, so a graph compared by
 * strict equality told two spellings of the same scene apart: a place and
 * a recolour in one entry landed a graph that differed, in that key alone,
 * from the same two ops applied one at a time.
 */

import { applyCompOps, withSceneGraph } from '../compositionOps';
import { fromLegacy, leafNodeFromLegacy, regraphChangedLeaves } from '../sceneGraph';
import { CompUndoEntry, CompositionState } from '../types';
import {
  RED, WHITE, testGroup, testImage, testLine, testPage, testText,
} from './compositionPage.test-utils';

/** Named and unnamed leaves of three kinds, at the root and in an upright
 *  group (no turn, so the arrays say everything the graph holds and a
 *  rebuild from them is exact). */
function scene(): CompositionState {
  return testPage({
    svgObjects: [
      testLine('s0', 0), testLine('s1', 4, { name: 'Named' }), testLine('s2', 8, { groupId: 'g' }),
      testLine('s3', 12, { groupId: 'g', name: 'Inner', locked: true }), testLine('s4', 16),
    ],
    images: [testImage('i0'), testImage('i1', { name: 'Photo' })],
    texts: [testText('t0'), testText('t1', { name: 'Title', groupId: 'g' })],
    groups: [testGroup('g')],
  });
}

describe('a leaf node has one shape however it was made', () => {
  test('an unnamed leaf\'s node carries no name key, and an unlocked one no locked key', () => {
    const node = leafNodeFromLegacy('svg', testLine('a', 0));
    expect(Object.keys(node)).not.toContain('name');
    expect(Object.keys(node)).not.toContain('locked');
    expect(leafNodeFromLegacy('text', testText('b', { name: 'B', locked: true }))).toMatchObject({ name: 'B', locked: true });
  });

  test('a content edit re-read leaf by leaf is strictly the graph a rebuild from the arrays reads', () => {
    const state = scene();
    const graph = fromLegacy(state);
    // Recolour every line, rename one, unname one, lock one, retitle a text:
    // every leaf the re-read touches goes through its content-only path.
    const edited: CompositionState = {
      ...state,
      svgObjects: state.svgObjects.map((s) => {
        if (s.id === 's1') return { ...s, color: RED, name: undefined };
        if (s.id === 's4') return { ...s, color: RED, name: 'Renamed', locked: true };
        return { ...s, color: RED };
      }),
      texts: state.texts!.map((t) => (t.id === 't0' ? { ...t, content: 'bye' } : t)),
    };
    const reread = regraphChangedLeaves(graph, edited);
    const rebuilt = fromLegacy(edited);
    expect([...reread.nodes.entries()]).toStrictEqual([...rebuilt.nodes.entries()]);
    expect(reread.roots).toStrictEqual(rebuilt.roots);
  });

  test('a place and a recolour in one entry land strictly the graph the two land one at a time', () => {
    const state = withSceneGraph(scene());
    const entry: CompUndoEntry = [
      { op: 'placeObject', kind: 'svg', item: testLine('p', 40) },
      { op: 'recolorSVG', svgId: 's0', oldColor: WHITE, newColor: RED },
      { op: 'recolorSVG', svgId: 's2', oldColor: WHITE, newColor: RED },
    ];
    const whole = applyCompOps(state, entry);
    let stepped = state;
    for (const op of entry) stepped = applyCompOps(stepped, [op]);
    expect([...whole.graph!.nodes.entries()]).toStrictEqual([...stepped.graph!.nodes.entries()]);
  });
});
