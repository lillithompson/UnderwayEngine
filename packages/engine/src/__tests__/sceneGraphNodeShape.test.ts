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

import { applyCompOps, computeSVGBbox, deriveSceneOrderFromKindArrays, withSceneGraph } from '../compositionOps';
import { fromLegacy, leafNodeFromLegacy, regraphChangedLeaves } from '../sceneGraph';
import {
  CompUndoEntry, CompositionState, GroupNode, ImageObject, SVGObject, TextObject, makeViewport,
} from '../types';

const WHITE = { r: 255, g: 255, b: 255 };
const RED = { r: 255, g: 0, b: 0 };

function line(id: string, x: number, overrides: Partial<SVGObject> = {}): SVGObject {
  const segments = [
    { kind: 'line' as const, start: [x, 0] as [number, number], end: [x + 2, 1] as [number, number] },
    { kind: 'line' as const, start: [x + 2, 1] as [number, number], end: [x + 3, 3] as [number, number] },
  ];
  return { id, segments, color: WHITE, ...computeSVGBbox(segments), ...overrides };
}

const image = (id: string, overrides: Partial<ImageObject> = {}): ImageObject => ({
  id, imageId: 'blob', mimeType: 'image/png', pixelWidth: 40, pixelHeight: 30,
  cellX: 20, cellY: 4, cellWidth: 4, cellHeight: 3, ...overrides,
});

const text = (id: string, overrides: Partial<TextObject> = {}): TextObject => ({
  id, content: 'hi', style: { fontId: 'CozySans', size: 2, color: WHITE },
  cellX: 0, cellY: 8, cellWidth: 4, cellHeight: 2, ...overrides,
} as TextObject);

const group = (id: string): GroupNode => ({
  id, name: id, translateX: 0, translateY: 0, scaleX: 1, scaleY: 1, rotation: 0,
  mirrorH: false, mirrorV: false,
});

/** Named and unnamed leaves of three kinds, at the root and in an upright
 *  group (no turn, so the arrays say everything the graph holds and a
 *  rebuild from them is exact). */
function scene(): CompositionState {
  const svgObjects = [
    line('s0', 0), line('s1', 4, { name: 'Named' }), line('s2', 8, { groupId: 'g' }),
    line('s3', 12, { groupId: 'g', name: 'Inner', locked: true }), line('s4', 16),
  ];
  const images = [image('i0'), image('i1', { name: 'Photo' })];
  const texts = [text('t0'), text('t1', { name: 'Title', groupId: 'g' })];
  return {
    id: 'test', name: 'test',
    figures: [], svgObjects, images, texts, paintObjects: [], patternObjects: [], imageBlobs: {},
    lineDraft: null, arcDraft: null, editingLineId: null, selectedVertexIndex: null,
    lastChosenColor: WHITE, customColors: [],
    groups: [group('g')],
    sceneOrder: deriveSceneOrderFromKindArrays({ figures: [], svgObjects, images, texts }),
    gridLevel: 0, strokeScale: 8, gridIntensity: 0.5,
    camera: { offsetX: 0, offsetY: 0, zoom: 1 },
    viewport: makeViewport(800, 600),
    selectedFigureIds: new Set(), activeFigureKey: null,
    compTool: 'select', createRegion: null, renderGeneration: 0,
  } as CompositionState;
}

describe('a leaf node has one shape however it was made', () => {
  test('an unnamed leaf\'s node carries no name key, and an unlocked one no locked key', () => {
    const node = leafNodeFromLegacy('svg', line('a', 0));
    expect(Object.keys(node)).not.toContain('name');
    expect(Object.keys(node)).not.toContain('locked');
    expect(leafNodeFromLegacy('text', text('b', { name: 'B', locked: true }))).toMatchObject({ name: 'B', locked: true });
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
      { op: 'placeObject', kind: 'svg', item: line('p', 40) },
      { op: 'recolorSVG', svgId: 's0', oldColor: WHITE, newColor: RED },
      { op: 'recolorSVG', svgId: 's2', oldColor: WHITE, newColor: RED },
    ];
    const whole = applyCompOps(state, entry);
    let stepped = state;
    for (const op of entry) stepped = applyCompOps(stepped, [op]);
    expect([...whole.graph!.nodes.entries()]).toStrictEqual([...stepped.graph!.nodes.entries()]);
  });
});
