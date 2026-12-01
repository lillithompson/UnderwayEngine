/**
 * A run of placements, or of removals, goes over the arrays in one pass and
 * lands exactly what the same ops land one at a time (DrawBots report
 * 7c7e2448: one at a time copied a kind's array, the scene order and the
 * selection per object, so a Clear of 3,000 trails, and its Undo, cost
 * 3,000 copies of the page).
 *
 * The oracle is the same entry with a no-op between every two placements
 * or removals (`cleanupLibrary`, content both ways and a no-op both ways):
 * nothing is then a run, every op takes the per-op path, and on the graph
 * path the graph and the view catch up exactly when they did, since a
 * content op after a content op moves neither. On a state with no graph,
 * each op as an entry of its own is the per-op path too, and is asked as
 * well. Compared — the arrays, the scene order, the selection, the groups
 * and, on a state with a scene graph, every node of it — over many random
 * entries in both directions, with the malformed cases a run must agree on
 * too: an id named twice, an id under the wrong kind, an unknown one, a
 * placement of an id already on the page, a splice index out of range or
 * fractional or missing, pose and other content ops between runs.
 *
 * Strictly, but for one case. On the graph path a pose op renders the
 * arrays out of the graph, and whether a leaf comes back as its content
 * object or as a fresh render spelling its cleared fields as `undefined`
 * depends on what the view cache already holds: the same entry run twice
 * can differ in those keys alone, with no run anywhere (it did before this
 * change). Entries with moves on a graph are compared with `toEqual`, which
 * reads an `undefined` key as absent; everything else strictly.
 */

import * as sceneOrder from '../compositionSceneOrder';
import { insertManyIntoSceneOrder } from '../compositionSceneOrder';
import {
  applyCompOps, revertCompOps, buildRemoveObjectOps, computeSVGBbox, deriveSceneOrderFromKindArrays,
  withSceneGraph,
} from '../compositionOps';
import { mulberry32 } from '../seededRandom';
import {
  CompItemKind, CompUndoEntry, CompUndoOp, CompositionFigure, CompositionState, GroupNode,
  ImageObject, SVGObject, TextObject, makeViewport,
} from '../types';

const WHITE = { r: 255, g: 255, b: 255 };
const RED = { r: 255, g: 0, b: 0 };

function svg(id: string, x: number, groupId?: string): SVGObject {
  const segments = [
    { kind: 'line' as const, start: [x, 0] as [number, number], end: [x + 2, 1] as [number, number] },
    { kind: 'line' as const, start: [x + 2, 1] as [number, number], end: [x + 3, 3] as [number, number] },
  ];
  return { id, segments, color: WHITE, ...computeSVGBbox(segments), ...(groupId ? { groupId } : {}) };
}

const text = (id: string, x: number, groupId?: string): TextObject => ({
  id, content: 'hi', style: { fontId: 'CozySans', size: 2, color: WHITE },
  cellX: x, cellY: 8, cellWidth: 4, cellHeight: 2, ...(groupId ? { groupId } : {}),
} as TextObject);

const image = (id: string, x: number, groupId?: string): ImageObject => ({
  id, imageId: 'blob', mimeType: 'image/png', pixelWidth: 40, pixelHeight: 30,
  cellX: x, cellY: 4, cellWidth: 4, cellHeight: 3, ...(groupId ? { groupId } : {}),
});

const figure = (id: string, x: number): CompositionFigure => ({
  id, figureKey: 'f', cellX: x, cellY: 12, resolutionX: 2, resolutionY: 2, cellWidth: 2, cellHeight: 2,
});

const group = (id: string, parentGroupId?: string): GroupNode => ({
  id, name: id, translateX: 0, translateY: 0, scaleX: 1, scaleY: 1, rotation: 0,
  mirrorH: false, mirrorV: false, ...(parentGroupId ? { parentGroupId } : {}),
});

/** A page of `n` objects of four kinds, some in two nested upright groups
 *  (no turn: a rebuild from the arrays is exact, so the graph path's
 *  one-at-a-time oracle and a whole entry can be compared node for node),
 *  a random few selected. */
function page(rnd: () => number, n: number): CompositionState {
  const svgObjects: SVGObject[] = [], texts: TextObject[] = [], images: ImageObject[] = [];
  const figures: CompositionFigure[] = [];
  for (let i = 0; i < n; i++) {
    const r = rnd();
    const groupId = r < 0.15 ? 'g' : r < 0.25 ? 'h' : undefined;
    const k = rnd();
    if (k < 0.6) svgObjects.push(svg(`s${i}`, i * 4, groupId));
    else if (k < 0.75) texts.push(text(`t${i}`, i * 4, groupId));
    else if (k < 0.9) images.push(image(`i${i}`, i * 4, groupId));
    else figures.push(figure(`f${i}`, i * 4));
  }
  const all = [...figures, ...svgObjects, ...images, ...texts];
  return {
    id: 'test', name: 'test',
    figures, svgObjects, images, texts, paintObjects: [], patternObjects: [], imageBlobs: {},
    lineDraft: null, arcDraft: null, editingLineId: null, selectedVertexIndex: null,
    lastChosenColor: WHITE, customColors: [],
    groups: [group('g'), group('h', 'g')],
    sceneOrder: deriveSceneOrderFromKindArrays({ figures, svgObjects, images, texts }),
    gridLevel: 0, strokeScale: 8, gridIntensity: 0.5,
    camera: { offsetX: 0, offsetY: 0, zoom: 1 },
    viewport: makeViewport(800, 600),
    selectedFigureIds: new Set(all.filter(() => rnd() < 0.3).map((x) => x.id)),
    activeFigureKey: null,
    compTool: 'select', createRegion: null, renderGeneration: 0,
  } as CompositionState;
}

const KINDS: CompItemKind[] = ['figure', 'svg', 'image', 'text'];

function kindOf(state: CompositionState, id: string): CompItemKind | undefined {
  if (state.figures.some((x) => x.id === id)) return 'figure';
  if (state.svgObjects.some((x) => x.id === id)) return 'svg';
  if ((state.images ?? []).some((x) => x.id === id)) return 'image';
  if ((state.texts ?? []).some((x) => x.id === id)) return 'text';
  return undefined;
}

function itemOf(state: CompositionState, id: string) {
  return [...state.figures, ...state.svgObjects, ...(state.images ?? []), ...(state.texts ?? [])]
    .find((x) => x.id === id)!;
}

/** A splice index as an entry could carry one: usually in range, sometimes
 *  past either end, fractional, or missing. */
function anIndex(rnd: () => number, length: number): number | undefined {
  const r = rnd();
  if (r < 0.15) return undefined;
  if (r < 0.2) return -3;
  if (r < 0.25) return length + 5;
  if (r < 0.3) return Math.floor(rnd() * length) + 0.5;
  return Math.floor(rnd() * (length + 1));
}

let fresh = 0;

/** A random entry of `length` ops over `state`: long runs of removals and
 *  placements, broken now and then by a rename, a recolour or (`moves`) a
 *  move. */
function anEntry(rnd: () => number, state: CompositionState, length: number, moves: boolean): CompUndoEntry {
  const ids = state.sceneOrder;
  const entry: CompUndoEntry = [];
  let mode: 'remove' | 'place' = 'remove';
  for (let n = 0; n < length; n++) {
    const r = rnd();
    if (r < 0.1) mode = mode === 'remove' ? 'place' : 'remove';
    if (r < 0.14) {
      const id = ids[Math.floor(rnd() * ids.length)];
      entry.push(rnd() < 0.5
        ? { op: 'renameSVG', svgId: id, oldName: undefined, newName: `n${n}` }
        : { op: 'recolorSVG', svgId: id, oldColor: WHITE, newColor: RED });
      continue;
    }
    if (r < 0.17 && moves) {
      entry.push({ op: 'moveNode', nodeId: ids[Math.floor(rnd() * ids.length)], dx: 1, dy: 2 });
      continue;
    }
    const id = ids[Math.floor(rnd() * ids.length)];
    if (mode === 'remove') {
      const pick = rnd();
      const kind = pick < 0.85 ? kindOf(state, id) ?? 'svg' : KINDS[Math.floor(rnd() * KINDS.length)];
      const item = pick < 0.95 ? itemOf(state, id) : svg(`gone${n}`, 0);
      entry.push({ op: 'removeObject', kind, item: item as SVGObject, sceneOrderIndex: anIndex(rnd, ids.length) });
    } else {
      const pick = rnd();
      if (pick < 0.15) {
        // An id already on the page: the array takes a second copy, the order
        // keeps the one it has.
        entry.push({ op: 'placeObject', kind: kindOf(state, id) ?? 'svg', item: itemOf(state, id) as SVGObject });
      } else if (pick < 0.25) {
        entry.push({ op: 'placeFigure', figure: figure(`pf${fresh++}`, 40) });
      } else {
        const k = rnd();
        const id2 = `p${fresh++}`;
        const item = k < 0.6 ? svg(id2, 40) : k < 0.8 ? text(id2, 40) : image(id2, 40, rnd() < 0.3 ? 'h' : undefined);
        const kind: CompItemKind = k < 0.6 ? 'svg' : k < 0.8 ? 'text' : 'image';
        entry.push({ op: 'placeObject', kind, item: item as SVGObject, sceneOrderIndex: anIndex(rnd, ids.length) });
      }
    }
  }
  return entry;
}

const MOVES: ReadonlySet<string> = new Set(['placeObject', 'placeFigure', 'removeObject']);
const NO_OP: CompUndoOp = { op: 'cleanupLibrary', removedFileIds: [], oldGroups: [] };

/** `entry` with a no-op between every two placements or removals, so no
 *  run forms and every op takes the per-op path, in the same entry. */
function separated(entry: CompUndoEntry): CompUndoEntry {
  const out: CompUndoEntry = [];
  entry.forEach((op, i) => {
    if (i > 0 && MOVES.has(op.op) && MOVES.has(entry[i - 1].op)) out.push(NO_OP);
    out.push(op);
  });
  return out;
}

/** The per-op path: each op an entry of its own, in the order it runs. */
function oneAtATime(state: CompositionState, entry: CompUndoEntry, forward: boolean): CompositionState {
  let s = state;
  if (forward) for (const op of entry) s = applyCompOps(s, [op]);
  else for (let i = entry.length - 1; i >= 0; i--) s = revertCompOps(s, [entry[i]]);
  return s;
}

/** Everything an entry can move, strictly comparable. The graph's
 *  generation counter is left out: it counts rebuilds, which runs make
 *  fewer of. */
function sceneOf(state: CompositionState) {
  return {
    figures: state.figures, svgObjects: state.svgObjects, images: state.images, texts: state.texts,
    paintObjects: state.paintObjects, patternObjects: state.patternObjects, groups: state.groups,
    sceneOrder: state.sceneOrder, selected: [...state.selectedFigureIds],
    nodes: state.graph ? [...state.graph.nodes.entries()] : null,
    roots: state.graph?.roots ?? null,
  };
}

describe('a run of placements or removals lands what its ops land one at a time', () => {
  test.each([
    ['without a scene graph, moves between the runs', false, true, 7448],
    ['with a scene graph, content ops between the runs', true, false, 0x7c7],
    ['with a scene graph, moves between the runs', true, true, 0xe244],
  ])('%s: 60 random entries, forward and back', (_name, graphed, moves, seed) => {
    const rnd = mulberry32(seed);
    const strict = !(graphed && moves);
    const same = (a: CompositionState, b: CompositionState) => {
      if (strict) expect(sceneOf(a)).toStrictEqual(sceneOf(b));
      else expect(sceneOf(a)).toEqual(sceneOf(b));
    };
    for (let round = 0; round < 60; round++) {
      const base = page(rnd, 4 + Math.floor(rnd() * 30));
      const state = graphed ? withSceneGraph(base) : base;
      const entry = anEntry(rnd, state, 1 + Math.floor(rnd() * 25), moves);
      const perOp = separated(entry);
      const whole = applyCompOps(state, entry);
      same(whole, applyCompOps(state, perOp));
      same(revertCompOps(whole, entry), revertCompOps(whole, perOp));
      // Reverting from the page as it was is a page the entry never made,
      // and a run must still agree there: ids missing, ids already present.
      same(revertCompOps(state, entry), revertCompOps(state, perOp));
      if (!graphed) {
        expect(sceneOf(whole)).toStrictEqual(sceneOf(oneAtATime(state, entry, true)));
        expect(sceneOf(revertCompOps(whole, entry))).toStrictEqual(sceneOf(oneAtATime(whole, entry, false)));
      }
    }
  });

  test('a Clear of a page goes over the scene order once each way, not once per object', () => {
    const rnd = mulberry32(3000);
    for (const graphed of [false, true]) {
      const base = page(rnd, 200);
      const state = graphed ? withSceneGraph(base) : base;
      // Every leaf, in a shuffled order, as a delete of many builds it.
      const ids = [...state.sceneOrder].sort(() => rnd() - 0.5);
      const entry = buildRemoveObjectOps(state, ids);
      const one = jest.spyOn(sceneOrder, 'removeFromSceneOrder');
      const many = jest.spyOn(sceneOrder, 'removeManyFromSceneOrder');
      const put = jest.spyOn(sceneOrder, 'insertIntoSceneOrder');
      const putMany = jest.spyOn(sceneOrder, 'insertManyIntoSceneOrder');
      try {
        const cleared = applyCompOps(state, entry);
        expect(one).not.toHaveBeenCalled();
        expect(many).toHaveBeenCalledTimes(1);
        expect(cleared.sceneOrder).toEqual([]);
        const back = revertCompOps(cleared, entry);
        expect(put).not.toHaveBeenCalled();
        expect(putMany).toHaveBeenCalledTimes(1);
        expect(back.sceneOrder).toStrictEqual(state.sceneOrder);
        expect(sceneOf(back)).toStrictEqual(sceneOf(revertCompOps(cleared, separated(entry))));
      } finally {
        one.mockRestore(); many.mockRestore(); put.mockRestore(); putMany.mockRestore();
      }
    }
  });
});

describe('insertManyIntoSceneOrder', () => {
  /** insertIntoSceneOrder / appendToSceneOrder, one id at a time. */
  function oneByOne(state: CompositionState, inserts: { id: string; index?: number }[]): CompositionState {
    let s = state;
    for (const { id, index } of inserts) {
      s = index === undefined ? sceneOrder.appendToSceneOrder(s, id) : sceneOrder.insertIntoSceneOrder(s, id, index);
    }
    return s;
  }

  test('lands what one at a time lands, over random orders and indices', () => {
    const rnd = mulberry32(11);
    for (let round = 0; round < 300; round++) {
      const length = Math.floor(rnd() * 12);
      const order = Array.from({ length }, (_, i) => `o${i}`);
      const inserts = Array.from({ length: 1 + Math.floor(rnd() * 10) }, (_, j) => ({
        // Now and then an id already in the order, or one named twice.
        id: rnd() < 0.15 && length > 0 ? `o${Math.floor(rnd() * length)}` : `x${Math.floor(rnd() * 8)}`,
        index: rnd() < 0.1 ? NaN : anIndex(rnd, length + j),
      }));
      const state = { sceneOrder: order } as unknown as CompositionState;
      expect(insertManyIntoSceneOrder(state, inserts).sceneOrder)
        .toStrictEqual(oneByOne(state, inserts).sceneOrder);
    }
  });

  test('hands back the same state when every id is already in the order', () => {
    const state = { sceneOrder: ['a', 'b'] } as unknown as CompositionState;
    expect(insertManyIntoSceneOrder(state, [{ id: 'b', index: 0 }, { id: 'a' }])).toBe(state);
  });
});
