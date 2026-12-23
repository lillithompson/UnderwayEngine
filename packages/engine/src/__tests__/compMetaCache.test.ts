import { saveCompositionState, loadCompositionState } from '../persistence';
import { CompositionState, makeViewport } from '../types';

// The write-through cache of a page's meta JSON (`__facetCompMetaCache`)
// holds an entry only while the save it covers is in flight: a load that
// races the write sees the new JSON, and once the write has landed the
// store answers alone. A page's JSON kept for the rest of the session was
// the page twice in memory (38 MB on a grown fractal page).

jest.mock('../bake', () => ({
  bakeFile: jest.fn(() => Promise.resolve()),
  removeBakedFigure: jest.fn(() => Promise.resolve()),
}));

const storage: Record<string, string> = {};
/** Writes held back until `land()`, in the order they were asked. */
let held: { key: string; value: string; done: () => void; fail: (e: Error) => void }[] = [];
let holding = false;

jest.mock('@/engine/storage', () => ({
  default: {
    getItem: jest.fn((key: string) => Promise.resolve(storage[key] ?? null)),
    setItem: jest.fn((key: string, value: string) => {
      if (!holding) { storage[key] = value; return Promise.resolve(); }
      return new Promise<void>((done, fail) => { held.push({ key, value, done, fail }); });
    }),
    removeItem: jest.fn((key: string) => { delete storage[key]; return Promise.resolve(); }),
    multiRemove: jest.fn((keys: string[]) => { for (const k of keys) delete storage[k]; return Promise.resolve(); }),
    getBinary: jest.fn(() => Promise.resolve(null)),
    setBinary: jest.fn(() => Promise.resolve()),
  },
  __esModule: true,
}));

/** Lands the oldest write held back: into the store, or refused. */
function land(refused = false): void {
  const w = held.shift()!;
  if (refused) { w.fail(new Error('quota')); return; }
  storage[w.key] = w.value;
  w.done();
}

/** Lets the save's own awaits before its write run. */
const settle = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

const cache = (): Map<string, string> | undefined => (globalThis as any).__facetCompMetaCache;

beforeEach(() => {
  Object.keys(storage).forEach((k) => delete storage[k]);
  delete (globalThis as any).__facetCompMetaCache;
  held = [];
  holding = false;
});

function makeState(name: string): CompositionState {
  return {
    id: 'cmp1', name,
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
  } as CompositionState;
}

const stored = (): string | undefined => storage.comp_meta_cmp1 && JSON.parse(storage.comp_meta_cmp1).name;

describe('the meta cache, around a save', () => {
  it('a load while the write is in flight sees the new JSON', async () => {
    holding = true;
    const saving = saveCompositionState(makeState('new'));
    await settle();
    expect(stored()).toBeUndefined();
    expect((await loadCompositionState('cmp1'))?.name).toBe('new');
    land();
    await saving;
  });

  it('lets the entry go once the write has landed', async () => {
    await saveCompositionState(makeState('new'));
    expect(cache()?.has('comp_meta_cmp1')).toBe(false);
    expect(stored()).toBe('new');
    // The load reads the store, and gets the same page.
    expect((await loadCompositionState('cmp1'))?.name).toBe('new');
  });

  it('two saves in quick succession end with the second in the store and nothing held', async () => {
    holding = true;
    const first = saveCompositionState(makeState('first'));
    await settle();
    const second = saveCompositionState(makeState('second'));
    await settle();
    land();
    await first;
    // The first has landed; the second is still in flight and its JSON is the one a load sees.
    expect(cache()?.has('comp_meta_cmp1')).toBe(true);
    expect((await loadCompositionState('cmp1'))?.name).toBe('second');
    land();
    await second;
    expect(stored()).toBe('second');
    expect(cache()?.has('comp_meta_cmp1')).toBe(false);
  });

  it('a save whose write is refused keeps its entry, so a load still sees what was meant', async () => {
    await saveCompositionState(makeState('old'));
    holding = true;
    const saving = saveCompositionState(makeState('meant'));
    await settle();
    land(true);
    await expect(saving).rejects.toThrow('quota');
    expect(stored()).toBe('old');
    expect(cache()?.has('comp_meta_cmp1')).toBe(true);
    expect((await loadCompositionState('cmp1'))?.name).toBe('meant');
  });
});
