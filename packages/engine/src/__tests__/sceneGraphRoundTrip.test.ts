/**
 * The scene graph reproduces the legacy scene, exactly.
 *
 * This is the acceptance test for P2 of docs/transform-refactor.md. The
 * graph is a different way of storing where things are — local transforms
 * multiplying down a hierarchy, instead of world coordinates on every
 * leaf — and the only thing that matters about the change is that it is
 * invisible. So: take a scene, convert it to a graph, convert it back,
 * and require the world poses to be unmoved, on every `.tile` fixture the
 * repo has plus hand-built scenes that isolate the hard cases.
 *
 * `worldSnapshot` is the judge, and it describes only what renders — no
 * local caches, no identity stashes, no storage of any kind. That is what
 * makes it a fair one.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

import { deserializeComposition } from '../compositionBinaryFormat';
import {
  applyCompOps,
  revertCompOps, withSceneGraph,
} from '../compositionOps';
import {
  EMPTY_GRAPH, SceneGraph, ancestors, descendants, flattenLeaves, fromLegacy,
  getNode, toLegacyView, worldBbox, worldMatrix, worldSegments,
} from '../sceneGraph';
import {
  LOCAL_IDENTITY, LocalTransform, decomposeMatrix, localMatrix, matApplyPoint, matIsSimilarity,
  normalizeDeg, transformAboutPivot,
} from '../sceneTransform';
import { applySceneOps, buildGroup, buildSetTransform, buildUngroup } from '../sceneGraphOps';
import { diffWorldSnapshots, worldSnapshot } from '../worldSnapshot';
import {
  CompUndoEntry, CompositionState, GroupNode, ImageObject, PathSegment,
  SVGObject, TextObject, makeViewport,
} from '../types';
import { TEST_DATA, tileFixtures } from './sourceFiles.test-utils';

jest.mock('@/native-shell/bridge/webBridge', () => ({
  logToNative: jest.fn(),
}));

// ── Scaffolding ────────────────────────────────────────────────────────

function makeState(overrides: Partial<CompositionState> = {}): CompositionState {
  return {
    id: 'test', name: 'test',
    figures: [], svgObjects: [], images: [], texts: [],
    paintObjects: [], patternObjects: [],
    imageBlobs: {},
    lineDraft: null, arcDraft: null,
    editingLineId: null, selectedVertexIndex: null,
    lastChosenColor: { r: 255, g: 255, b: 255 },
    customColors: [],
    groups: [], sceneOrder: [],
    gridLevel: 0, strokeScale: 8, gridIntensity: 0.5,
    camera: { offsetX: 0, offsetY: 0, zoom: 1 },
    viewport: makeViewport(800, 600),
    selectedFigureIds: new Set(),
    activeFigureKey: null,
    compTool: 'select',
    createRegion: null,
    renderGeneration: 0,
    ...overrides,
  };
}

/** Convert to a graph and back, then say what moved. */
function roundTripDiff(state: CompositionState): string | null {
  const view = toLegacyView(fromLegacy(state));
  const after: CompositionState = { ...state, ...view };
  return diffWorldSnapshots(
    worldSnapshot(state), worldSnapshot(after), { ignoreSvgBbox: true },
  );
}

function expectRoundTrips(state: CompositionState): void {
  const diff = roundTripDiff(state);
  if (diff) throw new Error('the graph moved something:\n' + diff);
}

function group(overrides: Partial<GroupNode> & { id: string }): GroupNode {
  return {
    name: overrides.id,
    translateX: 0, translateY: 0, scaleX: 1, scaleY: 1,
    rotation: 0, mirrorH: false, mirrorV: false,
    ...overrides,
  };
}

function image(overrides: Partial<ImageObject> & { id: string }): ImageObject {
  return {
    imageId: 'blob', mimeType: 'image/png', pixelWidth: 40, pixelHeight: 30,
    cellX: 0, cellY: 0, cellWidth: 4, cellHeight: 3,
    ...overrides,
  };
}

function text(overrides: Partial<TextObject> & { id: string }): TextObject {
  return {
    content: 'hi',
    style: { fontId: 'CozySans', size: 2, color: { r: 0, g: 0, b: 0 } },
    cellX: 0, cellY: 0, cellWidth: 4, cellHeight: 2,
    ...overrides,
  };
}

function line(start: [number, number], end: [number, number]): PathSegment {
  return { kind: 'line', start, end };
}

function svg(overrides: Partial<SVGObject> & { id: string }): SVGObject {
  return {
    color: { r: 0, g: 0, b: 0 },
    segments: [line([0, 0], [4, 2])],
    cellX: 0, cellY: 0, cellWidth: 4, cellHeight: 2,
    ...overrides,
  };
}

// ── Structure ──────────────────────────────────────────────────────────

describe('the graph is the outline', () => {
  test('an empty scene is an empty graph', () => {
    const g = fromLegacy(makeState());
    expect(g.nodes.size).toBe(0);
    expect(g.roots).toEqual([]);
    expect(flattenLeaves(g)).toEqual([]);
  });

  test('every leaf and every group is a node', () => {
    const state = makeState({
      images: [image({ id: 'img_1', groupId: 'g1' })],
      texts: [text({ id: 'txt_1' })],
      groups: [group({ id: 'g1' })],
      sceneOrder: ['img_1', 'txt_1'],
    });
    const g = fromLegacy(state);
    expect([...g.nodes.keys()].sort()).toEqual(['g1', 'img_1', 'txt_1']);
    expect(getNode(g, 'g1')!.kind).toBe('group');
    expect(getNode(g, 'img_1')!.parentId).toBe('g1');
    expect(getNode(g, 'txt_1')!.parentId).toBeUndefined();
  });

  test('a group with no content still has a transform and a name', () => {
    const g = fromLegacy(makeState({ groups: [group({ id: 'g1', name: 'Roof', translateX: 5 })] }));
    const node = getNode(g, 'g1')!;
    expect(node.name).toBe('Roof');
    expect(node.transform.tx).toBe(5);
    expect(node.content).toBeUndefined();
    expect(node.localBox).toBeUndefined();
  });

  test('children carry the paint order, and flattening restores it', () => {
    const state = makeState({
      images: [image({ id: 'img_1', groupId: 'g1' }), image({ id: 'img_2', groupId: 'g1' })],
      texts: [text({ id: 'txt_1' })],
      groups: [group({ id: 'g1' })],
      sceneOrder: ['img_1', 'img_2', 'txt_1'],
    });
    const g = fromLegacy(state);
    expect(getNode(g, 'g1')!.children).toEqual(['img_1', 'img_2']);
    expect(flattenLeaves(g).map((n) => n.id)).toEqual(['img_1', 'img_2', 'txt_1']);
  });

  test('nesting walks both ways', () => {
    const state = makeState({
      images: [image({ id: 'img_1', groupId: 'inner' })],
      groups: [group({ id: 'outer' }), group({ id: 'inner', parentGroupId: 'outer' })],
      sceneOrder: ['img_1'],
    });
    const g = fromLegacy(state);
    expect(ancestors(g, 'img_1').map((n) => n.id)).toEqual(['inner', 'outer']);
    expect(descendants(g, 'outer').map((n) => n.id).sort()).toEqual(['img_1', 'inner']);
    expect(g.roots).toEqual(['outer']);
  });

  test('a group paints where its back-most leaf does, at any depth', () => {
    const g = fromLegacy(makeState({
      images: [
        image({ id: 'img_0', groupId: 'deep' }), image({ id: 'img_1', groupId: 'g1' }),
        image({ id: 'img_2', groupId: 'g1' }), image({ id: 'img_3' }),
      ],
      groups: [
        group({ id: 'g1' }), group({ id: 'mid', parentGroupId: 'g1' }),
        group({ id: 'deep', parentGroupId: 'mid' }), group({ id: 'empty', parentGroupId: 'g1' }),
      ],
      // Painted back to front: img_1, img_3, img_0 (three groups down), img_2.
      sceneOrder: ['img_1', 'img_3', 'img_0', 'img_2'],
    }));
    // A group with no leaf has no place in the paint order: it comes last.
    expect(getNode(g, 'g1')!.children).toEqual(['img_1', 'mid', 'img_2', 'empty']);
    expect(g.roots).toEqual(['g1', 'img_3']);
  });

  test('a group’s place is found once however deep it is nested', () => {
    // Asked for again by every ancestor, over a scan of every node, this
    // would not finish inside the test's time.
    const depth = 1000;
    const g = fromLegacy(makeState({
      images: Array.from({ length: depth }, (_, i) => image({ id: `img_${i}`, groupId: `g${i}` })),
      groups: Array.from({ length: depth }, (_, i) => group({ id: `g${i}`, ...(i > 0 ? { parentGroupId: `g${i - 1}` } : {}) })),
      sceneOrder: Array.from({ length: depth }, (_, i) => `img_${depth - 1 - i}`),
    }));
    expect(g.roots).toEqual(['g0']);
    // The deepest leaf is the back-most, so each nested group is under its sibling leaf.
    expect(getNode(g, 'g0')!.children).toEqual(['g1', 'img_0']);
    expect(getNode(g, 'g500')!.children).toEqual(['g501', 'img_500']);
  });

  test('a parent cycle in broken data terminates instead of hanging', () => {
    const state = makeState({
      groups: [group({ id: 'a', parentGroupId: 'b' }), group({ id: 'b', parentGroupId: 'a' })],
    });
    const g = fromLegacy(state);
    expect(ancestors(g, 'a').length).toBeLessThanOrEqual(2);
  });
});

// ── World transforms ───────────────────────────────────────────────────

describe('world transforms multiply down the hierarchy', () => {
  test('a root node\'s world matrix is its local one', () => {
    const g = fromLegacy(makeState({
      images: [image({ id: 'img_1', cellX: 3, cellY: 4 })], sceneOrder: ['img_1'],
    }));
    const node = getNode(g, 'img_1')!;
    expect(worldMatrix(g, 'img_1')).toEqual(localMatrix(node.transform));
  });

  test('a group translate moves its members', () => {
    const state = makeState({
      images: [image({ id: 'img_1', groupId: 'g1', cellX: 10, cellY: 10 })],
      groups: [group({ id: 'g1', translateX: 5, translateY: -2 })],
      sceneOrder: ['img_1'],
    });
    const g = fromLegacy(state);
    const box = worldBbox(g, 'img_1');
    // fromLegacy reads WORLD fields, so the member is already where the
    // legacy state said it was; the group transform is divided out of its
    // local pose rather than added to its world one.
    expect(box.x).toBeCloseTo(10, 9);
    expect(box.y).toBeCloseTo(10, 9);
  });

  test('a group\'s world bbox is the union of its members\'', () => {
    const state = makeState({
      images: [
        image({ id: 'img_1', groupId: 'g1', cellX: 0, cellY: 0, cellWidth: 2, cellHeight: 2 }),
        image({ id: 'img_2', groupId: 'g1', cellX: 10, cellY: 5, cellWidth: 2, cellHeight: 2 }),
      ],
      groups: [group({ id: 'g1' })],
      sceneOrder: ['img_1', 'img_2'],
    });
    const box = worldBbox(fromLegacy(state), 'g1');
    expect(box).toEqual({ x: 0, y: 0, width: 12, height: 7 });
  });

  test('world segments come back in world coordinates', () => {
    const state = makeState({
      svgObjects: [svg({ id: 'svg_1', segments: [line([1, 2], [3, 4])], cellX: 1, cellY: 2, cellWidth: 2, cellHeight: 2 })],
      sceneOrder: ['svg_1'],
    });
    expect(worldSegments(fromLegacy(state), 'svg_1')).toEqual([line([1, 2], [3, 4])]);
  });

  test(`the cache serves one scene its own matrices, not another's`, () => {
    // Every graph fromLegacy builds starts at generation 0, so a cache
    // keyed on generation alone would hand the second scene the first
    // one's answers. It is keyed on the nodes map instead.
    const near = fromLegacy(makeState({
      images: [image({ id: 'img_1', cellX: 0, cellY: 0 })], sceneOrder: ['img_1'],
    }));
    const far = fromLegacy(makeState({
      images: [image({ id: 'img_1', cellX: 100, cellY: 50 })], sceneOrder: ['img_1'],
    }));
    expect(near.generation).toBe(far.generation);
    expect(worldMatrix(near, 'img_1')).not.toEqual(worldMatrix(far, 'img_1'));
    expect(worldBbox(near, 'img_1').x).toBeCloseTo(0, 9);
    expect(worldBbox(far, 'img_1').x).toBeCloseTo(100, 9);
  });

  test('repeated reads are stable', () => {
    const g = fromLegacy(makeState({
      images: [image({ id: 'img_1', groupId: 'g1' })],
      groups: [group({ id: 'g1', translateX: 3, rotation: 90 })],
      sceneOrder: ['img_1'],
    }));
    const first = worldMatrix(g, 'img_1');
    expect(worldMatrix(g, 'img_1')).toEqual(first);
  });

  test('an unknown id is the identity, not a crash', () => {
    expect(worldMatrix(EMPTY_GRAPH, 'nope')).toEqual(localMatrix(LOCAL_IDENTITY));
    expect(worldBbox(EMPTY_GRAPH, 'nope')).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

// ── Round trip: hand-built scenes ──────────────────────────────────────

describe('a scene survives the round trip', () => {
  test('a bare leaf', () => {
    expectRoundTrips(makeState({
      images: [image({ id: 'img_1', cellX: 3, cellY: 4 })], sceneOrder: ['img_1'],
    }));
  });

  test('every quarter turn and flip', () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      for (const mirrorH of [false, true]) {
        for (const mirrorV of [false, true]) {
          expectRoundTrips(makeState({
            images: [image({ id: 'img_1', cellX: 3, cellY: 4, rotation, mirrorH, mirrorV })],
            sceneOrder: ['img_1'],
          }));
        }
      }
    }
  });

  test('a free angle, alone and on top of a quarter turn', () => {
    for (const angleDeg of [15, 45, 137.5, 300]) {
      for (const rotation of [0, 90, 180, 270] as const) {
        expectRoundTrips(makeState({
          texts: [text({ id: 'txt_1', cellX: 1, cellY: 1, rotation, angleDeg })],
          sceneOrder: ['txt_1'],
        }));
      }
    }
  });

  test('a leaf inside a translated group', () => {
    expectRoundTrips(makeState({
      images: [image({ id: 'img_1', groupId: 'g1', cellX: 10, cellY: 10 })],
      groups: [group({ id: 'g1', translateX: 5, translateY: -2 })],
      sceneOrder: ['img_1'],
    }));
  });

  test('a leaf inside a scaled, turned, flipped group', () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      expectRoundTrips(makeState({
        images: [image({ id: 'img_1', groupId: 'g1', cellX: 10, cellY: 10, rotation: 90 })],
        groups: [group({ id: 'g1', translateX: 5, scaleX: 2, scaleY: 2, rotation, mirrorH: true })],
        sceneOrder: ['img_1'],
      }));
    }
  });

  test('nested groups', () => {
    expectRoundTrips(makeState({
      images: [image({ id: 'img_1', groupId: 'inner', cellX: 6, cellY: 6 })],
      texts: [text({ id: 'txt_1', groupId: 'outer', cellX: 1, cellY: 1, angleDeg: 20 })],
      groups: [
        group({ id: 'outer', translateX: 2, scaleX: 3, scaleY: 3 }),
        group({ id: 'inner', parentGroupId: 'outer', translateY: 4, rotation: 270 }),
      ],
      sceneOrder: ['img_1', 'txt_1'],
    }));
  });

  test('a freely-turned svg under a NON-uniform group scale round-trips too', () => {
    // The one case that used to differ. A group scaled off its axes
    // shears anything turned inside it, and no `LocalTransform` has a
    // term for a shear — so the member's local pose could not say it and
    // reading the arrays back dropped it.
    const state = makeState({
      svgObjects: [svg({
        id: 'svg_1', groupId: 'g1', segments: [line([2, 2], [5, 9])],
        cellX: 2, cellY: 2, cellWidth: 3, cellHeight: 7, angleDeg: 33,
      })],
      groups: [group({ id: 'g1', scaleX: 2, scaleY: 0.5 })],
      sceneOrder: ['svg_1'],
    });
    // It used to differ, and that was the bug: the graph re-sheared what
    // the arrays already held, so reopening a page moved its members.
    // Q2 is about what the composition RENDERS — a group pulled off
    // square still shears what is turned inside it, live, and
    // compositionExportGraph pins that. Reading a page back in is a
    // different question, and its answer has to be "what it said".
    expectRoundTrips(state);

    // Uniformly scaled, the same scene round-trips exactly — as it always
    // did, there being no shear to lose.
    expectRoundTrips({
      ...state,
      groups: [group({ id: 'g1', scaleX: 2, scaleY: 2 })],
    });
  });

  test('svg geometry, grouped and turned', () => {
    expectRoundTrips(makeState({
      svgObjects: [
        svg({ id: 'svg_1', segments: [line([0, 0], [4, 0]), { kind: 'arc', start: [4, 0], end: [6, 2], center: [4, 2] }] }),
        svg({ id: 'svg_2', groupId: 'g1', segments: [line([2, 2], [5, 9])], cellX: 2, cellY: 2, cellWidth: 3, cellHeight: 7, angleDeg: 33 }),
      ],
      groups: [group({ id: 'g1', translateX: 1, scaleX: 2, scaleY: 2, rotation: 90 })],
      sceneOrder: ['svg_1', 'svg_2'],
    }));
  });

  test('a mixed scene of every kind', () => {
    expectRoundTrips(makeState({
      figures: [{
        id: 'fig_1', figureKey: 'k', resolutionX: 2, resolutionY: 2,
        cellX: 0, cellY: 0, cellWidth: 2, cellHeight: 2, rotation: 90, groupId: 'g1',
      }],
      svgObjects: [svg({ id: 'svg_1', groupId: 'g1' })],
      images: [image({ id: 'img_1', angleDeg: 12 })],
      texts: [text({ id: 'txt_1', rotation: 270, mirrorH: true })],
      groups: [group({ id: 'g1', translateX: 3, translateY: 3 })],
      sceneOrder: ['fig_1', 'svg_1', 'img_1', 'txt_1'],
    }));
  });

  test('paint order is preserved through the tree', () => {
    const state = makeState({
      images: [image({ id: 'img_1' }), image({ id: 'img_2', groupId: 'g1' })],
      texts: [text({ id: 'txt_1', groupId: 'g1' }), text({ id: 'txt_2' })],
      groups: [group({ id: 'g1' })],
      sceneOrder: ['img_1', 'img_2', 'txt_1', 'txt_2'],
    });
    expect(toLegacyView(fromLegacy(state)).sceneOrder).toEqual(
      ['img_1', 'img_2', 'txt_1', 'txt_2'],
    );
  });

  test('group flags survive', () => {
    const state = makeState({
      images: [image({ id: 'img_1', groupId: 'g1' })],
      groups: [group({ id: 'g1', name: 'Frame 1', isFrame: true, locked: true, hidden: true })],
      sceneOrder: ['img_1'],
    });
    const back = toLegacyView(fromLegacy(state)).groups[0];
    expect(back).toMatchObject({
      id: 'g1', name: 'Frame 1', isFrame: true, locked: true, hidden: true,
    });
  });

  test('content that is not pose is carried through untouched', () => {
    const state = makeState({
      texts: [text({ id: 'txt_1', content: 'hello there', sticker: true })],
      sceneOrder: ['txt_1'],
    });
    const back = toLegacyView(fromLegacy(state)).texts[0];
    expect(back.content).toBe('hello there');
    expect(back.sticker).toBe(true);
    expect(back.style.fontId).toBe('CozySans');
  });
});

// ── The cases the legacy model could not express ───────────────────────

describe('what the graph can say that the legacy model could not', () => {
  test('a group can hold a free rotation', () => {
    // Before v61 a group had only the four quarters, so a group twist had
    // to be fanned out into a per-member orbit plus a per-member angle.
    const g = fromLegacy(makeState({
      images: [image({ id: 'img_1', groupId: 'g1' })],
      groups: [group({ id: 'g1' })],
      sceneOrder: ['img_1'],
    }));
    const turned: SceneGraph = {
      ...g,
      generation: g.generation + 1,
      nodes: new Map(g.nodes).set('g1', {
        ...getNode(g, 'g1')!,
        transform: { ...getNode(g, 'g1')!.transform, rotationDeg: 33 },
      }),
    };
    // One transform changed; the member did not move relative to it.
    expect(getNode(turned, 'img_1')).toBe(getNode(g, 'img_1'));
    const m = worldMatrix(turned, 'img_1');
    expect(matIsSimilarity(m)).toBe(true);
    expect(worldBbox(turned, 'img_1').width).toBeCloseTo(
      4 * Math.abs(Math.cos(33 * Math.PI / 180)) + 3 * Math.abs(Math.sin(33 * Math.PI / 180)), 6,
    );
  });

  test('a non-uniform group scale over a turned child produces shear, and keeps it', () => {
    const g = fromLegacy(makeState({
      images: [image({ id: 'img_1', groupId: 'g1', angleDeg: 45 })],
      groups: [group({ id: 'g1' })],
      sceneOrder: ['img_1'],
    }));
    const squashed: SceneGraph = {
      ...g,
      generation: g.generation + 1,
      nodes: new Map(g.nodes).set('g1', {
        ...getNode(g, 'g1')!,
        transform: { ...getNode(g, 'g1')!.transform, sx: 3, sy: 1 },
      }),
    };
    // The legacy model had nowhere to put this and approximated it with
    // "the nearest rotated rectangle"; here it is just a matrix.
    expect(matIsSimilarity(worldMatrix(squashed, 'img_1'))).toBe(false);
  });
});

// ── A twisted group survives being written out and read back ───────────

/**
 * The RELOAD half of the twisted-group fault (docs/transform-refactor.md §3.7).
 *
 * A content op stopped flattening a twisted group when
 * `regraphChangedLeaves` landed; reopening the page still did, because
 * `GroupNode` had only the four quarters and the residual had nowhere to
 * live. v61 gives it `angleDeg`, and these are the two things that were
 * lost without it: the group's own turn, and every member's own frame.
 *
 * The picture was never wrong — the members' world fields are absolute,
 * so the page always DREW right. What the flattening cost was the frames
 * the selection rings and the corner drags are measured in, which is why
 * the assertions below are about the group's world turn and the members'
 * local boxes rather than about where anything lands.
 */
describe('a group twisted off the quarters survives the arrays', () => {
  /** A scene with `g1` twisted to `deg`, and that scene re-read from the
   *  legacy arrays it renders out to — a save and a reopen. */
  function twistedAndReloaded(deg: number, state: CompositionState) {
    const g = fromLegacy(state);
    const set = buildSetTransform(g, 'g1', {
      ...getNode(g, 'g1')!.transform, rotationDeg: deg,
    })!;
    const twisted = applySceneOps(g, [set]);
    const view = toLegacyView(twisted);
    const asState: CompositionState = { ...state, ...view };
    return { twisted, view, asState, reloaded: fromLegacy(asState) };
  }

  const scene = () => makeState({
    svgObjects: [svg({ id: 'svg_1', groupId: 'g1' })],
    images: [image({ id: 'img_1', groupId: 'g1', cellX: 6, cellY: 0 })],
    groups: [group({ id: 'g1' })],
    sceneOrder: ['svg_1', 'img_1'],
  });

  test('the arrays carry the residual the quarter channel cannot', () => {
    const { view } = twistedAndReloaded(37, scene());
    const g1 = view.groups.find((g) => g.id === 'g1')!;
    expect(g1.rotation).toBe(0);
    expect(g1.angleDeg).toBeCloseTo(37, 6);
  });

  test('a quarter turn stays in the quarter channel, with no angle', () => {
    const { view } = twistedAndReloaded(90, scene());
    const g1 = view.groups.find((g) => g.id === 'g1')!;
    expect(g1.rotation).toBe(90);
    expect(g1.angleDeg).toBeUndefined();
  });

  test('a turn just past a quarter splits into the quarter and the rest', () => {
    const { view } = twistedAndReloaded(183, scene());
    const g1 = view.groups.find((g) => g.id === 'g1')!;
    expect(g1.rotation).toBe(180);
    expect(g1.angleDeg).toBeCloseTo(3, 6);
  });

  test('the group comes back turned, not standing upright', () => {
    const { reloaded } = twistedAndReloaded(37, scene());
    expect(
      normalizeDeg(decomposeMatrix(worldMatrix(reloaded, 'g1')).rotationDeg),
    ).toBeCloseTo(37, 5);
  });

  test('each member keeps its own frame across the reload', () => {
    const { twisted, reloaded } = twistedAndReloaded(37, scene());
    for (const id of ['svg_1', 'img_1']) {
      expect(getNode(reloaded, id)!.localBox!.width)
        .toBeCloseTo(getNode(twisted, id)!.localBox!.width, 5);
      expect(getNode(reloaded, id)!.localBox!.height)
        .toBeCloseTo(getNode(twisted, id)!.localBox!.height, 5);
      // And the member is square to its group, as it was authored — not
      // carrying the group's twist in its own transform.
      expect(normalizeDeg(getNode(reloaded, id)!.transform.rotationDeg))
        .toBeCloseTo(normalizeDeg(getNode(twisted, id)!.transform.rotationDeg), 5);
    }
  });

  test('nothing the user can see moves', () => {
    const { asState, reloaded } = twistedAndReloaded(37, scene());
    const again: CompositionState = { ...asState, ...toLegacyView(reloaded) };
    const diff = diffWorldSnapshots(
      worldSnapshot(asState), worldSnapshot(again), { ignoreSvgBbox: true },
    );
    if (diff) throw new Error('the reload moved something:\n' + diff);
  });

  test('a nested group multiplies both residuals', () => {
    const state = makeState({
      images: [image({ id: 'img_1', groupId: 'g2' })],
      groups: [group({ id: 'g1' }), group({ id: 'g2', parentGroupId: 'g1' })],
      sceneOrder: ['img_1'],
    });
    const g = fromLegacy(state);
    const twisted = applySceneOps(g, [
      buildSetTransform(g, 'g1', { ...getNode(g, 'g1')!.transform, rotationDeg: 20 })!,
    ]);
    const inner = applySceneOps(twisted, [
      buildSetTransform(twisted, 'g2', { ...getNode(twisted, 'g2')!.transform, rotationDeg: 11 })!,
    ]);
    const reloaded = fromLegacy({ ...state, ...toLegacyView(inner) });
    expect(normalizeDeg(decomposeMatrix(worldMatrix(reloaded, 'g2')).rotationDeg))
      .toBeCloseTo(31, 5);
  });
});

// ── Round trip: the .tile fixtures ─────────────────────────────────────

function loadTile(rel: string): CompositionState {
  const data = new Uint8Array(fs.readFileSync(path.join(TEST_DATA, rel)));
  const { meta } = deserializeComposition(zlib.inflateSync(data));
  return (makeState({
    id: rel, name: rel,
    figures: meta.figures ?? [],
    svgObjects: meta.svgObjects ?? [],
    images: meta.images ?? [],
    texts: meta.texts ?? [],
    paintObjects: meta.paintObjects ?? [],
    patternObjects: meta.patternObjects ?? [],
    groups: meta.groups ?? [],
    sceneOrder: meta.sceneOrder ?? [],
    gridLevel: meta.gridLevel ?? 0,
  }));
}

describe('every .tile fixture survives the round trip', () => {
  test.each(tileFixtures())('%s', (rel) => {
    expectRoundTrips(loadTile(rel));
  });
});

// ── Round trip after an edit ───────────────────────────────────────────

describe('the graph tracks the scene through edits', () => {
  test('a move', () => {
    let state = makeState({
      images: [image({ id: 'img_1' })], sceneOrder: ['img_1'],
    });
    state = applyCompOps(state, [{ op: 'moveNode', nodeId: 'img_1', dx: 3, dy: 4 }]);
    expectRoundTrips(state);
  });

  test('a group, then a group transform', () => {
    let state = makeState({
      images: [image({ id: 'img_1' }), image({ id: 'img_2', cellX: 8 })],
      sceneOrder: ['img_1', 'img_2'],
    });
    const groupOp: CompUndoEntry = [{
      op: 'groupFigures', figureIds: ['img_1', 'img_2'], groupId: 'g1', groupName: 'g1',
    }];
    state = applyCompOps(state, groupOp);
    expectRoundTrips(state);

    state = applyCompOps(state, [{
      op: 'transformGroup', groupId: 'g1',
      oldTranslateX: 0, oldTranslateY: 0, oldScaleX: 1, oldScaleY: 1,
      oldRotation: 0, oldMirrorH: false, oldMirrorV: false,
      newTranslateX: 4, newTranslateY: 1, newScaleX: 2, newScaleY: 2,
      newRotation: 90, newMirrorH: false, newMirrorV: false,
    }]);
    expectRoundTrips(state);
  });

  test('a twist inside a group', () => {
    let state = makeState({
      texts: [text({ id: 'txt_1' })], sceneOrder: ['txt_1'],
    });
    state = applyCompOps(state, [{
      op: 'groupFigures', figureIds: ['txt_1'], groupId: 'g1', groupName: 'g1',
    }]);
    state = applyCompOps(state, [{
      op: 'setNodeRotation', id: 'txt_1', oldAngleDeg: undefined, newAngleDeg: 30,
    }]);
    expectRoundTrips(state);
  });
});

// ── The graph as a live field on the state ─────────────────────────────

describe('a composition that carries a graph keeps it true', () => {
  /** The graph on the state agrees with the arrays beside it. */
  function expectAgrees(state: CompositionState): void {
    expect(state.graph).toBeDefined();
    const diff = diffWorldSnapshots(
      worldSnapshot(state),
      worldSnapshot({ ...state, ...toLegacyView(state.graph!) }),
      { ignoreSvgBbox: true },
    );
    if (diff) throw new Error('the graph and the arrays disagree:\n' + diff);
  }

  test('a state without one pays nothing', () => {
    const state = makeState({ images: [image({ id: 'img_1' })], sceneOrder: ['img_1'] });
    expect(state.graph).toBeUndefined();
    const moved = applyCompOps(state, [{ op: 'moveNode', nodeId: 'img_1', dx: 1, dy: 1 }]);
    expect(moved.graph).toBeUndefined();
  });

  test('opting in builds one that matches', () => {
    expectAgrees(withSceneGraph(makeState({
      images: [image({ id: 'img_1', groupId: 'g1', angleDeg: 20 })],
      groups: [group({ id: 'g1', translateX: 2, rotation: 90 })],
      sceneOrder: ['img_1'],
    })));
  });

  test('it survives a move, a group, a transform and an undo', () => {
    let state = withSceneGraph(makeState({
      images: [image({ id: 'img_1' }), image({ id: 'img_2', cellX: 8 })],
      sceneOrder: ['img_1', 'img_2'],
    }));
    expectAgrees(state);

    state = applyCompOps(state, [{ op: 'moveNode', nodeId: 'img_1', dx: 3, dy: 4 }]);
    expectAgrees(state);

    const groupOp: CompUndoEntry = [{
      op: 'groupFigures', figureIds: ['img_1', 'img_2'], groupId: 'g1', groupName: 'g1',
    }];
    state = applyCompOps(state, groupOp);
    expectAgrees(state);
    expect(getNode(state.graph!, 'img_1')!.parentId).toBe('g1');

    const transformOp: CompUndoEntry = [{
      op: 'transformGroup', groupId: 'g1',
      oldTranslateX: 0, oldTranslateY: 0, oldScaleX: 1, oldScaleY: 1,
      oldRotation: 0, oldMirrorH: false, oldMirrorV: false,
      newTranslateX: 4, newTranslateY: 1, newScaleX: 2, newScaleY: 2,
      newRotation: 90, newMirrorH: false, newMirrorV: false,
    }];
    state = applyCompOps(state, transformOp);
    expectAgrees(state);

    state = revertCompOps(state, transformOp);
    expectAgrees(state);

    state = revertCompOps(state, groupOp);
    expectAgrees(state);
    expect(getNode(state.graph!, 'img_1')!.parentId).toBeUndefined();
  });

  test('a removed node leaves the graph', () => {
    let state = withSceneGraph(makeState({
      images: [image({ id: 'img_1' })], sceneOrder: ['img_1'],
    }));
    expect(state.graph!.nodes.has('img_1')).toBe(true);
    state = applyCompOps(state, [{
      op: 'removeObject', kind: 'image', item: state.images![0], sceneOrderIndex: 0,
    }]);
    expect(state.graph!.nodes.has('img_1')).toBe(false);
    expectAgrees(state);
  });
});

// ── The local caches, gone ─────────────────────────────────────────────

describe('a graph-backed leaf carries no local caches', () => {
  /**
   * The second copy of a grouped leaf's pose is not derived, not stored,
   * and not there.
   *
   * That is the fix for the stale-locals bug at its root: a cache that
   * does not exist cannot disagree with the pose. P6-B then removed the
   * pass that read them and the fields themselves, so this now pins that
   * the view does not start emitting them again.
   */
  function expectNoLocals(state: CompositionState): void {
    const view = toLegacyView(fromLegacy(state));
    const leaves = [
      ...view.figures, ...view.svgObjects, ...view.images,
      ...view.texts, ...view.paintObjects, ...view.patternObjects,
    ] as unknown as Array<Record<string, unknown>>;
    for (const leaf of leaves) {
      for (const field of [
        'localCellX', 'localCellY', 'localCellWidth', 'localCellHeight',
        'localRotation', 'localMirrorH', 'localMirrorV', 'localAngleDeg',
        'localSegments', 'localSubpaths',
      ]) {
        expect({ id: leaf.id, field, value: leaf[field] })
          .toEqual({ id: leaf.id, field, value: undefined });
      }
    }
  }

  test('a scaled, turned, flipped group', () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      expectNoLocals(makeState({
        images: [image({ id: 'img_1', groupId: 'g1', cellX: 5, cellY: 5, rotation: 90 })],
        texts: [text({ id: 'txt_1', groupId: 'g1', cellX: 1, cellY: 1, angleDeg: 25 })],
        groups: [group({
          id: 'g1', translateX: 3, scaleX: 2, scaleY: 2, rotation, mirrorH: true,
        })],
        sceneOrder: ['img_1', 'txt_1'],
      }));
    }
  });

  test('svg geometry in a group', () => {
    expectNoLocals(makeState({
      svgObjects: [svg({
        id: 'svg_1', groupId: 'g1',
        segments: [line([2, 2], [6, 5])], cellX: 2, cellY: 2, cellWidth: 4, cellHeight: 3,
      })],
      groups: [group({ id: 'g1', translateX: 1, scaleX: 2, scaleY: 2, rotation: 90 })],
      sceneOrder: ['svg_1'],
    }));
  });

  test('nested groups', () => {
    expectNoLocals(makeState({
      images: [image({ id: 'img_1', groupId: 'inner', cellX: 6, cellY: 6 })],
      groups: [
        group({ id: 'outer', translateX: 2, scaleX: 3, scaleY: 3 }),
        group({ id: 'inner', parentGroupId: 'outer', translateY: 4, rotation: 270 }),
      ],
      sceneOrder: ['img_1'],
    }));
  });

  test('every .tile fixture', () => {
    for (const rel of tileFixtures()) expectNoLocals(loadTile(rel));
  });

  test('ungrouping keeps the node where it was', () => {
    const state = makeState({
      images: [image({ id: 'img_1', groupId: 'g1', cellX: 5, cellY: 5 })],
      groups: [group({ id: 'g1', translateX: 3 })],
      sceneOrder: ['img_1'],
    });
    const g = fromLegacy(state);
    const ungrouped = applySceneOps(g, buildUngroup(g, 'g1'));
    const img = toLegacyView(ungrouped).images[0];
    expect(img.groupId).toBeUndefined();
    expect(img.cellX).toBeCloseTo(5, 9);
  });
});

describe('the view scales what a leaf draws inside its box', () => {
  test('a scaled text node reads as bigger type in a bigger box', () => {
    const state = makeState({
      texts: [text({ id: 'txt_1', cellX: 0, cellY: 0, cellWidth: 4, cellHeight: 2,
        style: { fontId: 'CozySans', size: 1.5, color: { r: 0, g: 0, b: 0 },
          stroke: { width: 0.2, color: { r: 9, g: 9, b: 9 } } } })],
      sceneOrder: ['txt_1'],
    });
    const g = fromLegacy(state);
    const scaled = applySceneOps(g, [buildSetTransform(g, 'txt_1', { ...LOCAL_IDENTITY, sx: 2, sy: 2 })!]);
    const view = toLegacyView(scaled).texts[0];
    expect(view.cellWidth).toBeCloseTo(8, 9);
    expect(view.cellHeight).toBeCloseTo(4, 9);
    expect(view.style.size).toBeCloseTo(3, 9);
    expect(view.style.stroke!.width).toBeCloseTo(0.4, 9);
    // Pulled off-square the type takes the smaller factor, so it still fits.
    const wide = applySceneOps(g, [buildSetTransform(g, 'txt_1', { ...LOCAL_IDENTITY, sx: 3, sy: 1 })!]);
    expect(toLegacyView(wide).texts[0].style.size).toBeCloseTo(1.5, 9);
    // Unscaled, the style object is the content's own: nothing is copied.
    expect(toLegacyView(g).texts[0].style).toBe(state.texts![0].style);
  });

  test('a scaled repeat-mode path keeps its repeat count', () => {
    const g = fromLegacy(makeState({
      svgObjects: [svg({ id: 'svg_1', tileMode: 'repeat',
        tileWidthL0: 2, tileHeightL0: 1, tileOffsetXL0: 0.5, tileOffsetYL0: 0.25 })],
      sceneOrder: ['svg_1'],
    }));
    const scaled = applySceneOps(g, [buildSetTransform(g, 'svg_1', { ...LOCAL_IDENTITY, sx: 2, sy: 3 })!]);
    const view = toLegacyView(scaled).svgObjects[0];
    expect(view.tileWidthL0).toBeCloseTo(4, 9);
    expect(view.tileHeightL0).toBeCloseTo(3, 9);
    expect(view.tileOffsetXL0).toBeCloseTo(1, 9);
    expect(view.tileOffsetYL0).toBeCloseTo(0.75, 9);
  });

  test('a rebuild folds the scale into the content and the picture holds', () => {
    // A content op rebuilds the graph from the view. The scale the view
    // baked in becomes the leaf's own size, its transform goes back to
    // scale 1, and the view says exactly what it said before.
    const state = makeState({
      texts: [text({ id: 'txt_1', cellWidth: 4, cellHeight: 2 })],
      sceneOrder: ['txt_1'],
    });
    const g = fromLegacy(state);
    const scaled = applySceneOps(g, [buildSetTransform(g, 'txt_1', { ...LOCAL_IDENTITY, sx: 2, sy: 2 })!]);
    const once = toLegacyView(scaled);
    const rebuilt = fromLegacy({ ...state, ...once });
    expect(getNode(rebuilt, 'txt_1')!.transform.sx).toBe(1);
    const twice = toLegacyView(rebuilt);
    expect(twice.texts[0].style.size).toBeCloseTo(once.texts[0].style.size, 9);
    expect(twice.texts[0].cellWidth).toBeCloseTo(once.texts[0].cellWidth, 9);
    expect(diffWorldSnapshots(
      worldSnapshot({ ...state, ...once }), worldSnapshot({ ...state, ...twice }),
    )).toBeNull();
  });
});

describe('the view draws a turned member of a stretched group where the graph puts it', () => {
  test('a quarter-turned path in a group pulled off-square stretches along the page', () => {
    // A 2x4 rectangle turned a quarter (so 4 across, 2 down), in a group
    // then pulled three times wider: on the page it must read 12 across
    // and 2 down. The view keeps the path un-turned by the node's own
    // spin, so that un-turn has to come off the OUTSIDE of the world
    // matrix; off the inside it is only right for a uniform scale.
    const rect = (x: number, y: number, w: number, h: number) => [
      line([x, y], [x + w, y]), line([x + w, y], [x + w, y + h]),
      line([x + w, y + h], [x, y + h]), line([x, y + h], [x, y]),
    ];
    const state = makeState({
      svgObjects: [svg({ id: 'svg_1', groupId: 'g1', segments: rect(3, 3, 2, 4),
        cellX: 3, cellY: 3, cellWidth: 2, cellHeight: 4 })],
      groups: [group({ id: 'g1' })],
      sceneOrder: ['svg_1'],
    });
    let g = fromLegacy(state);
    const node = getNode(g, 'svg_1')!;
    g = applySceneOps(g, [buildSetTransform(g, 'svg_1', { ...node.transform, rotationDeg: 90 })!]);
    g = applySceneOps(g, [buildSetTransform(g, 'g1', { ...LOCAL_IDENTITY, sx: 3, sy: 1 })!]);
    const drawn = worldSnapshot({ ...state, ...toLegacyView(g) })[0].segments!;
    const nums = drawn.match(/-?[\d.]+/g)!.map(Number);
    const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(12, 6);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(2, 6);
    // And exactly the graph's own world path, vertex for vertex.
    const q = (n: number) => Math.round(n * 1e6) / 1e6 || 0;
    const want = worldSegments(g, 'svg_1')
      .map((seg) => `L ${q(seg.start[0])},${q(seg.start[1])} ${q(seg.end[0])},${q(seg.end[1])}`)
      .join(' ');
    expect(drawn).toBe(want);
  });

  test('grouping a mirrored leaf keeps it reading as mirrored', () => {
    const state = makeState({
      images: [image({ id: 'img_1', mirrorH: true, cellX: 2, cellY: 2 })],
      sceneOrder: ['img_1'],
    });
    const g = fromLegacy(state);
    const grouped = applySceneOps(g, buildGroup(g, ['img_1'], 'g1', 'G'));
    expect(getNode(grouped, 'img_1')!.transform.mirrorH).toBe(true);
    expect(toLegacyView(grouped).images[0]).toMatchObject({ mirrorH: true, cellX: 2, cellY: 2 });
    expect(toLegacyView(grouped).images[0].mirrorV).toBeUndefined();
  });
});

describe('the view keeps an untouched leaf as the same object', () => {
  test('a pose op on one leaf hands every other leaf back by identity', () => {
    const state = withSceneGraph(makeState({
      images: [image({ id: 'img_1' }), image({ id: 'img_2', cellX: 10 })],
      texts: [text({ id: 'txt_1', cellY: 8 })],
      sceneOrder: ['img_1', 'img_2', 'txt_1'],
    }));
    const moved = applyCompOps(state, [{ op: 'moveNode', nodeId: 'img_1', dx: 1, dy: 0 }]);
    expect(moved.images![0]).not.toBe(state.images![0]);
    expect(moved.images![1]).toBe(state.images![1]);
    expect(moved.texts![0]).toBe(state.texts![0]);
    // And a composition without a graph gets the same courtesy: a leaf the
    // op did not touch is the object it was.
    const plain = makeState({
      images: [image({ id: 'img_1' }), image({ id: 'img_2', cellX: 10 })],
      sceneOrder: ['img_1', 'img_2'],
    });
    const g = fromLegacy(plain);
    const after = applyCompOps(plain, [{
      op: 'setTransform', nodeId: 'img_1',
      from: getNode(g, 'img_1')!.transform, to: { ...getNode(g, 'img_1')!.transform, tx: 5 },
    }]);
    expect(after.images![1]).toBe(plain.images![1]);
    expect(after.images![0]).not.toBe(plain.images![0]);
    // A path too: its vertex arrays are reused when nothing moved them.
    const paths = makeState({
      svgObjects: [svg({ id: 'svg_1' }), svg({ id: 'svg_2', segments: [line([9, 9], [12, 11])],
        cellX: 9, cellY: 9, cellWidth: 3, cellHeight: 2 })],
      sceneOrder: ['svg_1', 'svg_2'],
    });
    const pg = fromLegacy(paths);
    const t = getNode(pg, 'svg_1')!.transform;
    const moved2 = applyCompOps(paths, [{ op: 'setTransform', nodeId: 'svg_1', from: t, to: { ...t, tx: t.tx + 2 } }]);
    expect(moved2.svgObjects[1]).toBe(paths.svgObjects[1]);
    expect(moved2.svgObjects[0]).not.toBe(paths.svgObjects[0]);
  });

  test('a leaf with no discrete channel spells its whole turn as the free angle', () => {
    // An image born un-turned and turned a quarter by the graph reports
    // its un-turned box and `angleDeg: 90` — never `rotation: 90` with the
    // box swapped: its content was authored against the un-turned box and
    // the renderer turns it at draw time either way. One that came in
    // with a quarter turn keeps that channel.
    const state = makeState({
      images: [
        image({ id: 'img_free', cellX: 0, cellY: 0, cellWidth: 4, cellHeight: 3 }),
        image({ id: 'img_quarter', cellX: 10, cellY: 0, cellWidth: 3, cellHeight: 4, rotation: 90 }),
      ],
      sceneOrder: ['img_free', 'img_quarter'],
    });
    let g = fromLegacy(state);
    for (const id of ['img_free', 'img_quarter']) {
      const t = getNode(g, id)!.transform;
      g = applySceneOps(g, [buildSetTransform(g, id, transformAboutPivotOf(g, id, 90))!]);
      void t;
    }
    const view = toLegacyView(g);
    expect(view.images[0]).toMatchObject({ cellWidth: 4, cellHeight: 3, angleDeg: 90 });
    expect(view.images[0].rotation).toBeUndefined();
    expect(view.images[1]).toMatchObject({ cellWidth: 4, cellHeight: 3, rotation: 180 });
    expect(view.images[1].angleDeg).toBeUndefined();
    expect(diffWorldSnapshots(
      worldSnapshot({ ...state, ...view }),
      worldSnapshot({ ...state, ...toLegacyView(fromLegacy({ ...state, ...view })) }),
    )).toBeNull();
  });

  test('a creation-tool line\'s straddle box rides the transform with its path', () => {
    const state = makeState({
      svgObjects: [svg({ id: 'svg_1', segments: [line([2, 4], [10, 4])],
        cellX: 2, cellY: 4, cellWidth: 8, cellHeight: 0,
        lineDirection: 'horizontal', creationBox: { minX: 2, minY: 3.5, width: 8, height: 1 } })],
      sceneOrder: ['svg_1'],
    });
    let g = fromLegacy(state);
    expect(toLegacyView(g).svgObjects[0].creationBox).toEqual({ minX: 2, minY: 3.5, width: 8, height: 1 });
    const t = getNode(g, 'svg_1')!.transform;
    g = applySceneOps(g, [buildSetTransform(g, 'svg_1', { ...t, tx: t.tx + 1, ty: t.ty + 3 })!]);
    expect(toLegacyView(g).svgObjects[0].creationBox).toEqual({ minX: 3, minY: 6.5, width: 8, height: 1 });
  });
});

/** The node's transform turned `deg` about its own content centre. */
function transformAboutPivotOf(g: SceneGraph, id: string, deg: number): LocalTransform {
  const node = getNode(g, id)!;
  const b = node.localBox!;
  const pivot = matApplyPoint(localMatrix(node.transform), b.x + b.width / 2, b.y + b.height / 2);
  return transformAboutPivot(node.transform, pivot, { rotateDeg: deg });
}

describe('a repeat-mode path keeps its region through the graph', () => {
  test('the region rides the transform and a quarter turn spins it about its centre', () => {
    // The tile is a small shape; the REGION it repeats over is the stored
    // box, far larger, and nothing about the path can say where it is.
    const state = makeState({
      svgObjects: [svg({ id: 'svg_1', segments: [line([4, 6], [10, 10])], tileMode: 'repeat',
        tileWidthL0: 6, tileHeightL0: 4,
        cellX: 4, cellY: 6, cellWidth: 18, cellHeight: 8 })],
      sceneOrder: ['svg_1'],
    });
    let g = fromLegacy(state);
    expect(toLegacyView(g).svgObjects[0]).toMatchObject({ cellX: 4, cellY: 6, cellWidth: 18, cellHeight: 8 });
    expect(worldBbox(g, 'svg_1')).toEqual({ x: 4, y: 6, width: 18, height: 8 });
    // Turned a quarter about the region's centre (13, 10): the view keeps
    // the region as its own un-turned box and says the turn.
    const t = getNode(g, 'svg_1')!.transform;
    g = applySceneOps(g, [buildSetTransform(g, 'svg_1', transformAboutPivot(t, [13, 10], { rotateDeg: 90 }))!]);
    const view = toLegacyView(g).svgObjects[0];
    expect(view).toMatchObject({ cellX: 4, cellY: 6, cellWidth: 18, cellHeight: 8, angleDeg: 90 });
    // ...and the drawn footprint is the region a quarter round.
    const b = worldBbox(g, 'svg_1');
    expect(b.x).toBeCloseTo(9, 9);
    expect(b.y).toBeCloseTo(1, 9);
    expect(b.width).toBeCloseTo(8, 9);
    expect(b.height).toBeCloseTo(18, 9);
  });
});
