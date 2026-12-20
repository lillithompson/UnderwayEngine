import { saveCompositionState, loadCompositionState } from '../persistence';
import { CompositionState, makeViewport } from '../types';

// A page's kind of grid (`CompositionState.gridKind`) rides its meta, as its
// grid level does. A page of squares carries no field, so it saves the meta
// it saved before there was a choice.

jest.mock('../bake', () => ({
  bakeFile: jest.fn(() => Promise.resolve()),
  removeBakedFigure: jest.fn(() => Promise.resolve()),
}));

const storage: Record<string, string | Uint8Array> = {};
jest.mock('@/engine/storage', () => ({
  default: {
    getItem: jest.fn((key: string) => Promise.resolve(typeof storage[key] === 'string' ? (storage[key] as string) : null)),
    setItem: jest.fn((key: string, value: string) => { storage[key] = value; return Promise.resolve(); }),
    removeItem: jest.fn((key: string) => { delete storage[key]; return Promise.resolve(); }),
    multiRemove: jest.fn((keys: string[]) => { for (const k of keys) delete storage[k]; return Promise.resolve(); }),
    getBinary: jest.fn(() => Promise.resolve(null)),
    setBinary: jest.fn(() => Promise.resolve()),
  },
  __esModule: true,
}));

beforeEach(() => {
  Object.keys(storage).forEach((k) => delete storage[k]);
  delete (globalThis as any).__facetCompMetaCache;
});

function makeState(extras: Partial<CompositionState> = {}): CompositionState {
  return {
    id: 'cmp1', name: 'Test',
    figures: [], svgObjects: [],
    lineDraft: null, arcDraft: null,
    editingLineId: null, selectedVertexIndex: null,
    lastChosenColor: { r: 255, g: 255, b: 255 },
    customColors: [], groups: [], sceneOrder: [],
    gridLevel: 0, strokeScale: 8, gridIntensity: 0.5,
    camera: { offsetX: 0, offsetY: 0, zoom: 1 },
    viewport: makeViewport(800, 600),
    selectedFigureIds: new Set(), activeFigureKey: null, compTool: 'select',
    createRegion: null, renderGeneration: 0,
    ...extras,
  } as CompositionState;
}

/** What was written under the page's meta key, as text. */
const savedText = (): string => {
  const texts = Object.values(storage).filter((v): v is string => typeof v === 'string' && v.includes('"gridLevel"'));
  expect(texts).toHaveLength(1);
  return texts[0];
};

describe('a page’s kind of grid, saved', () => {
  it('goes out and comes back for a page of triangles', async () => {
    await saveCompositionState(makeState({ gridKind: 'triangles' }));
    expect(JSON.parse(savedText()).gridKind).toBe('triangles');
    expect((await loadCompositionState('cmp1'))?.gridKind).toBe('triangles');
  });

  it('is no field at all for a page of squares, said or unsaid', async () => {
    await saveCompositionState(makeState());
    const unsaid = savedText();
    expect(unsaid).not.toContain('gridKind');
    expect((await loadCompositionState('cmp1'))?.gridKind).toBeUndefined();

    Object.keys(storage).forEach((k) => delete storage[k]);
    delete (globalThis as any).__facetCompMetaCache;
    await saveCompositionState(makeState({ gridKind: 'squares' }));
    // Byte for byte the meta of a page that never heard of kinds.
    expect(savedText()).toBe(unsaid);
  });

  it('reads a kind it does not know as squares', async () => {
    await saveCompositionState(makeState({ gridKind: 'triangles' }));
    const key = Object.keys(storage).find((k) => typeof storage[k] === 'string' && (storage[k] as string).includes('"gridKind"'))!;
    storage[key] = (storage[key] as string).replace('"gridKind":"triangles"', '"gridKind":"hexagons"');
    delete (globalThis as any).__facetCompMetaCache;
    expect((await loadCompositionState('cmp1'))?.gridKind).toBeUndefined();
  });
});
