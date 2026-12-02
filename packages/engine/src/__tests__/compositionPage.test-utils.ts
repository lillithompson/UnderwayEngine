import { computeSVGBbox, deriveSceneOrderFromKindArrays } from '../compositionOps';
import {
  CompositionState, GroupNode, ImageObject, SVGObject, TextObject, makeViewport,
} from '../types';

/**
 * The pieces the composition suites build a page from: a two-segment line,
 * a text and an image of a fixed size, an upright group (no move, turn,
 * scale or mirror, so a rebuild of the scene graph from the arrays is exact
 * under it) and the whole state around them. One copy: DrawBots reports
 * 7c7e2448 (compositionOpsItemRuns.test.ts) and f995c96b
 * (sceneGraphNodeShape.test.ts) had each written them out again from
 * compositionOpsEntryBatch.test.ts. What a suite varies is an override, or
 * a thin adapter of its own over these. The editor package's
 * `makeScaffoldState` is `testPage` too (report 17ee9125), so a field
 * CompositionState gains is added here once for both packages.
 */

export const WHITE = { r: 255, g: 255, b: 255 };
export const RED = { r: 255, g: 0, b: 0 };

/** Two white line segments from (x, 0). */
export function testLine(id: string, x: number, overrides: Partial<SVGObject> = {}): SVGObject {
  const segments = [
    { kind: 'line' as const, start: [x, 0] as [number, number], end: [x + 2, 1] as [number, number] },
    { kind: 'line' as const, start: [x + 2, 1] as [number, number], end: [x + 3, 3] as [number, number] },
  ];
  return { id, segments, color: WHITE, ...computeSVGBbox(segments), ...overrides };
}

/** 'hi' in white, four cells by two at (0, 8). */
export function testText(id: string, overrides: Partial<TextObject> = {}): TextObject {
  return {
    id, content: 'hi', style: { fontId: 'CozySans', size: 2, color: WHITE },
    cellX: 0, cellY: 8, cellWidth: 4, cellHeight: 2, ...overrides,
  } as TextObject;
}

/** A 40 × 30 PNG, four cells by three at (20, 4). */
export function testImage(id: string, overrides: Partial<ImageObject> = {}): ImageObject {
  return {
    id, imageId: 'blob', mimeType: 'image/png', pixelWidth: 40, pixelHeight: 30,
    cellX: 20, cellY: 4, cellWidth: 4, cellHeight: 3, ...overrides,
  };
}

/** A group named for its id, upright. */
export function testGroup(id: string, overrides: Partial<GroupNode> = {}): GroupNode {
  return {
    id, name: id, translateX: 0, translateY: 0, scaleX: 1, scaleY: 1, rotation: 0,
    mirrorH: false, mirrorV: false, ...overrides,
  };
}

/** A page holding `parts`, the rest empty or at rest: its scene order the
 *  kind arrays' (`deriveSceneOrderFromKindArrays`) unless `parts` gives
 *  one, nothing selected, no scene graph (`withSceneGraph` adds one). */
export function testPage(parts: Partial<CompositionState> = {}): CompositionState {
  const figures = parts.figures ?? [];
  const svgObjects = parts.svgObjects ?? [];
  const images = parts.images ?? [];
  const texts = parts.texts ?? [];
  return {
    id: 'test', name: 'test',
    figures, svgObjects, images, texts, paintObjects: [], patternObjects: [], imageBlobs: {},
    lineDraft: null, arcDraft: null, editingLineId: null, selectedVertexIndex: null,
    lastChosenColor: WHITE, customColors: [],
    groups: [],
    sceneOrder: deriveSceneOrderFromKindArrays({ figures, svgObjects, images, texts }),
    gridLevel: 0, strokeScale: 8, gridIntensity: 0.5,
    camera: { offsetX: 0, offsetY: 0, zoom: 1 },
    viewport: makeViewport(800, 600),
    selectedFigureIds: new Set(), activeFigureKey: null,
    compTool: 'select', createRegion: null, renderGeneration: 0,
    ...parts,
  } as CompositionState;
}
