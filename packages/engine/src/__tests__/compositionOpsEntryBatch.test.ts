/**
 * An entry of many content ops reads the scene graph back in ONCE, and a
 * multi-delete entry is built against the state as given (DrawBots report
 * a3b0ea92: an entry of K removals rebuilt the graph K times to apply and
 * K more to build).
 *
 * The oracle throughout is applying the entry ONE OP AT A TIME, each as an
 * entry of its own: that is the old per-op path exactly (a graph read back
 * after every content op, the view rendered after every pose op), so an
 * entry run whole must land the same arrays, the same world poses and the
 * same graph.
 */

import * as sceneGraph from '../sceneGraph';
import {
  applyCompOps, revertCompOps, buildRemoveObjectOp, buildRemoveObjectOps,
  computeSVGBbox, deriveSceneOrderFromKindArrays, withSceneGraph,
} from '../compositionOps';
import { invertOnGraph, legacyOpToSceneOps, travelsAsContent } from '../legacyOpBridge';
import { worldSnapshot } from '../worldSnapshot';
import {
  CompositionState, CompUndoEntry, CompUndoOp, GroupNode, SVGObject, TextObject, makeViewport,
} from '../types';

const WHITE = { r: 255, g: 255, b: 255 };
const RED = { r: 255, g: 0, b: 0 };

function makeSVG(id: string, x: number, overrides: Partial<SVGObject> = {}): SVGObject {
  const segments = [
    { kind: 'line' as const, start: [x, 0] as [number, number], end: [x + 2, 1] as [number, number] },
    { kind: 'line' as const, start: [x + 2, 1] as [number, number], end: [x + 3, 3] as [number, number] },
  ];
  return { id, segments, color: WHITE, ...computeSVGBbox(segments), ...overrides };
}

function makeText(id: string): TextObject {
  return { id, content: 'hi', cellX: 0, cellY: 8, cellWidth: 4, cellHeight: 2, style: {} } as unknown as TextObject;
}

function group(id: string, overrides: Partial<GroupNode> = {}): GroupNode {
  return {
    id, name: id,
    translateX: 0, translateY: 0, scaleX: 1, scaleY: 1, rotation: 0,
    mirrorH: false, mirrorV: false,
    ...overrides,
  } as GroupNode;
}

function makeState(parts: Partial<CompositionState>): CompositionState {
  const svgObjects = parts.svgObjects ?? [];
  const texts = parts.texts ?? [];
  return {
    id: 'test', name: 'test',
    figures: [], svgObjects, images: [], texts, imageBlobs: {},
    lineDraft: null, arcDraft: null, editingLineId: null, selectedVertexIndex: null,
    lastChosenColor: WHITE, customColors: [],
    groups: parts.groups ?? [],
    sceneOrder: deriveSceneOrderFromKindArrays({ figures: [], svgObjects, images: [], texts }),
    gridLevel: 0, strokeScale: 8, gridIntensity: 0.5,
    camera: { offsetX: 0, offsetY: 0, zoom: 1 },
    viewport: makeViewport(800, 600),
    selectedFigureIds: new Set(), activeFigureKey: null,
    compTool: 'select', createRegion: null, renderGeneration: 0,
    ...parts,
  } as CompositionState;
}

/** The old path: each op an entry of its own, in the entry's order. */
function applyOneAtATime(state: CompositionState, entry: CompUndoEntry): CompositionState {
  let s = state;
  for (const op of entry) s = applyCompOps(s, [op]);
  return s;
}
function revertOneAtATime(state: CompositionState, entry: CompUndoEntry): CompositionState {
  let s = state;
  for (let i = entry.length - 1; i >= 0; i--) s = revertCompOps(s, [entry[i]]);
  return s;
}

/** Everything a state says about its scene, the graph included, but not
 *  the graph's generation counter (a count of rebuilds, which is what
 *  this change makes fewer of). */
function sceneOf(state: CompositionState) {
  return {
    svgObjects: state.svgObjects, texts: state.texts, groups: state.groups,
    sceneOrder: state.sceneOrder, selected: [...state.selectedFigureIds],
    world: worldSnapshot(state),
    nodes: state.graph ? [...state.graph.nodes.entries()] : null,
    roots: state.graph?.roots ?? null,
  };
}

/** Thirty lines, three of them in a group turned by a free 30 degrees —
 *  the pose the arrays cannot spell, which a needless rebuild flattens. */
function twistedScene(): CompositionState {
  const svgObjects = Array.from({ length: 30 }, (_, i) =>
    makeSVG(`s${i}`, i * 4, i < 3 ? { groupId: 'g' } : {}));
  const base = withSceneGraph(makeState({
    svgObjects, texts: [makeText('t0')], groups: [group('g')],
  }));
  return applyCompOps(base, [{ op: 'setNodeRotation', id: 'g', oldAngleDeg: 0, newAngleDeg: 30 }]);
}

describe('applyCompOps reads the graph back once per run of content ops', () => {
  test('an entry of K removals reads the graph back once, and lands what K single applies land', () => {
    const state = twistedScene();
    const ids = state.svgObjects.slice(3, 23).map((s) => s.id);
    const entry = ids.map((id) => buildRemoveObjectOp(state, id)!);
    // Each op's index against the original order is fine here: removal is
    // what is compared, not the undo splice (that is the builder's test).
    const spy = jest.spyOn(sceneGraph, 'regraphChangedLeaves');
    try {
      const whole = applyCompOps(state, entry);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(sceneOf(whole)).toEqual(sceneOf(applyOneAtATime(state, entry)));
      spy.mockClear();
      const back = revertCompOps(whole, entry);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(sceneOf(back)).toEqual(sceneOf(revertOneAtATime(whole, entry)));
    } finally {
      spy.mockRestore();
    }
  });

  test('content and pose ops interleaved land what one at a time lands, both ways', () => {
    const state = twistedScene();
    const placed = makeSVG('new', 200);
    const [remove2, remove6] = buildRemoveObjectOps(state, ['s2', 's6']);
    const entry: CompUndoEntry = [
      { op: 'renameSVG', svgId: 's0', oldName: undefined, newName: 'renamed' },
      { op: 'recolorSVG', svgId: 's1', oldColor: WHITE, newColor: RED },
      { op: 'setNodeRotation', id: 'g', oldAngleDeg: 30, newAngleDeg: 45 },
      remove2,
      { op: 'placeObject', kind: 'svg', item: placed },
      { op: 'renameSVG', svgId: 's5', oldName: undefined, newName: 'five' },
      { op: 'moveNode', nodeId: 's5', dx: 1, dy: 2 },
      remove6,
      { op: 'renameSVG', svgId: 's0', oldName: 'renamed', newName: 'again' },
    ];
    const whole = applyCompOps(state, entry);
    expect(sceneOf(whole)).toEqual(sceneOf(applyOneAtATime(state, entry)));
    // The twist survives: the group's members still draw at 45 degrees.
    expect(whole.graph!.nodes.get('g')!.transform).toEqual(
      applyOneAtATime(state, entry).graph!.nodes.get('g')!.transform);
    const back = revertCompOps(whole, entry);
    expect(sceneOf(back)).toEqual(sceneOf(revertOneAtATime(whole, entry)));
    expect(worldSnapshot(back)).toEqual(worldSnapshot(state));
  });

  test('a run of shape-preserving content ops lands what one at a time lands', () => {
    const state = twistedScene();
    const entry: CompUndoEntry = [
      { op: 'renameSVG', svgId: 's0', oldName: undefined, newName: 'a' },
      { op: 'recolorSVG', svgId: 's0', oldColor: WHITE, newColor: RED },
      { op: 'renameSVG', svgId: 's9', oldName: undefined, newName: 'b' },
      { op: 'renameSVG', svgId: 's0', oldName: 'a', newName: 'c' },
    ];
    expect(sceneOf(applyCompOps(state, entry))).toEqual(sceneOf(applyOneAtATime(state, entry)));
  });
});

describe('travelsAsContent', () => {
  const state = twistedScene();
  const graph = state.graph!;
  const ops: CompUndoOp[] = [
    { op: 'setTransform', nodeId: 's0', from: graph.nodes.get('s0')!.transform, to: graph.nodes.get('s0')!.transform },
    { op: 'moveNode', nodeId: 's4', dx: 1, dy: 1 },
    { op: 'setNodeRotation', id: 'g', oldAngleDeg: 30, newAngleDeg: 40 },
    {
      op: 'transformGroup', groupId: 'g',
      oldTranslateX: 0, oldTranslateY: 0, oldScaleX: 1, oldScaleY: 1, oldRotation: 0, oldMirrorH: false, oldMirrorV: false,
      newTranslateX: 1, newTranslateY: 0, newScaleX: 1, newScaleY: 1, newRotation: 0, newMirrorH: false, newMirrorV: false,
    },
    { op: 'groupFigures', figureIds: ['s10', 's11'], groupId: 'h', groupName: 'h' },
    { op: 'ungroupFigures', groupId: 'g', groupName: 'g', figureIds: ['s0', 's1', 's2'] } as CompUndoOp,
    { op: 'renameSVG', svgId: 's0', oldName: undefined, newName: 'x' },
    { op: 'recolorSVG', svgId: 's0', oldColor: WHITE, newColor: RED },
    buildRemoveObjectOp(state, 's3')!,
    { op: 'placeObject', kind: 'svg', item: makeSVG('p', 300) },
  ];

  test.each(ops.map((op) => [op.op, op] as const))('%s: says what the bridge says, without a graph', (_name, op) => {
    expect(travelsAsContent(op, true)).toBe(legacyOpToSceneOps(graph, op) === null);
    expect(travelsAsContent(op, false)).toBe(invertOnGraph(graph, op) === null);
  });
});

describe('buildRemoveObjectOps builds against the state as given', () => {
  /** The old builder: each op found against a running state. */
  function builtOneAtATime(state: CompositionState, ids: readonly string[]): CompUndoEntry {
    const entry: CompUndoEntry = [];
    let cur = state;
    for (const id of ids) {
      const op = buildRemoveObjectOp(cur, id);
      if (op) { entry.push(op); cur = applyCompOps(cur, [op]); }
    }
    return entry;
  }

  test.each([
    ['in scene order', (ids: string[]) => ids],
    ['back to front', (ids: string[]) => [...ids].reverse()],
    ['shuffled', (ids: string[]) => ids.map((id, i) => [id, (i * 7919) % 31] as const)
      .sort((a, b) => a[1] - b[1]).map(([id]) => id)],
  ])('%s: the same ops as a running state gives, and undo puts the order back', (_name, arrange) => {
    const state = twistedScene();
    const ids = arrange(state.sceneOrder.filter((_, i) => i % 3 !== 1));
    const entry = buildRemoveObjectOps(state, ids);
    expect(entry.slice(0, ids.length)).toEqual(builtOneAtATime(state, ids));
    const removed = applyCompOps(state, entry);
    expect(removed.sceneOrder).toEqual(state.sceneOrder.filter((id) => !ids.includes(id)));
    expect(revertCompOps(removed, entry).sceneOrder).toEqual(state.sceneOrder);
  });

  test('an unknown id is skipped, a repeated id removed once, a text with the lines', () => {
    const state = twistedScene();
    const ids = ['s8', 'nope', 't0', 's4', 's8', 's20'];
    const entry = buildRemoveObjectOps(state, ids);
    expect(entry).toEqual(builtOneAtATime(state, ids));
    expect(entry.map((op) => (op as { item: { id: string } }).item.id)).toEqual(['s8', 't0', 's4', 's20']);
    expect(revertCompOps(applyCompOps(state, entry), entry).sceneOrder).toEqual(state.sceneOrder);
  });

  test('emptying a group adds its removeGroup, and undo brings the group back turned', () => {
    const state = twistedScene();
    const entry = buildRemoveObjectOps(state, ['s1', 's0', 's2']);
    expect(entry.map((op) => op.op)).toEqual(['removeObject', 'removeObject', 'removeObject', 'removeGroup']);
    const back = revertCompOps(applyCompOps(state, entry), entry);
    expect(worldSnapshot(back)).toEqual(worldSnapshot(state));
    expect(back.sceneOrder).toEqual(state.sceneOrder);
  });

  test('a state without a graph builds the same ops', () => {
    const plain = makeState({ svgObjects: Array.from({ length: 12 }, (_, i) => makeSVG(`s${i}`, i * 4)) });
    const ids = ['s11', 's0', 's5', 's6', 's1'];
    expect(buildRemoveObjectOps(plain, ids)).toEqual(builtOneAtATime(plain, ids));
  });

  test('building and applying K removals reads the graph back twice in all, not 2K times', () => {
    const state = twistedScene();
    const ids = state.svgObjects.slice(3).map((s) => s.id);
    const spy = jest.spyOn(sceneGraph, 'regraphChangedLeaves');
    try {
      const entry = buildRemoveObjectOps(state, ids);
      applyCompOps(state, entry);
      // One for the builder's group-pruning check, one for the apply.
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });
});
