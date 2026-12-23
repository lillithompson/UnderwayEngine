import { paintToObjectURL, rasterizeSvgToImageDataUri, rasterizeSvgToPixels } from '../svgRasterize';
import { lazyImages } from './lazyImage.test-utils';

// The global Image is the engine's lazily decoding fake
// (`lazyImage.test-utils.ts`), which models WebKit's LAZY SVG decode: the
// behaviour the rasterizer has to defend against. `load` fires as soon as
// the src is set, but the frame that drawImage would paint (`decodedFrame`)
// only swaps to the new src when decode() resolves. Until then the pooled
// element still holds the frame decoded for the PREVIOUS call.
const fakes = lazyImages();
(global as any).Image = fakes.Image;

// Mock canvas context. drawImage records which frame was drawable at the
// moment of the draw, so a test can catch a stale one being painted.
const drawnFrames: string[] = [];
const mockImageData = { data: new Uint8Array(4 * 4 * 4).fill(255) };
const mockCtx = {
  drawImage: jest.fn((img: any) => { drawnFrames.push(img?.decodedFrame ?? ''); }),
  getImageData: jest.fn(() => mockImageData),
};
const mockCanvas = {
  width: 0,
  height: 0,
  getContext: jest.fn((): any => mockCtx),
  toDataURL: jest.fn((type: string, quality?: number) => `data:${type};q=${quality ?? ''};base64,AA==`),
  toBlob: jest.fn((done: (blob: unknown) => void, type: string) => done({ type })),
};

// Mock document.createElement to return our mock canvas
(global as any).document = {
  createElement: jest.fn((tag: string) => {
    if (tag === 'canvas') return mockCanvas;
    return {};
  }),
};

describe('rasterizeSvgToPixels', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockImageData.data.fill(255);
    mockCtx.getImageData.mockImplementation(() => mockImageData);
    mockCanvas.getContext.mockReturnValue(mockCtx);
    drawnFrames.length = 0;
    fakes.reset();
  });

  test('returns pixel data with correct dimensions', async () => {
    const result = await rasterizeSvgToPixels('<svg></svg>', 4, 4);
    expect(result).toBeInstanceOf(Uint8Array);
    expect(result!.length).toBe(4 * 4 * 4);
  });

  test('draws image onto pooled canvas', async () => {
    await rasterizeSvgToPixels('<svg></svg>', 2, 2);

    expect(mockCanvas.getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });
    expect(mockCtx.drawImage).toHaveBeenCalled();
    expect(mockCtx.getImageData).toHaveBeenCalledWith(0, 0, 2, 2);
  });

  test('reuses the same canvas element across calls', async () => {
    const createSpy = document.createElement as jest.Mock;
    const before = createSpy.mock.calls.filter(c => c[0] === 'canvas').length;
    await rasterizeSvgToPixels('<svg></svg>', 2, 2);
    await rasterizeSvgToPixels('<svg></svg>', 3, 3);
    const after = createSpy.mock.calls.filter(c => c[0] === 'canvas').length;
    // Pool should not allocate a new canvas for either call.
    expect(after - before).toBe(0);
  });

  test('releases backing store after each call', async () => {
    await rasterizeSvgToPixels('<svg></svg>', 4, 4);
    // After return, pooled canvas should be 0×0 so it holds no IOSurface.
    expect(mockCanvas.width).toBe(0);
    expect(mockCanvas.height).toBe(0);
  });

  test('returns null when context creation fails', async () => {
    mockCanvas.getContext.mockReturnValueOnce(null);

    const result = await rasterizeSvgToPixels('<svg></svg>', 4, 4);
    expect(result).toBeNull();
    // Even on failure, backing store must be released.
    expect(mockCanvas.width).toBe(0);
    expect(mockCanvas.height).toBe(0);
  });

  test('concurrent calls are serialized — both return valid pixels', async () => {
    // Launch two rasterizations concurrently (no await between them).
    // Without serialization the second call would overwrite the first's
    // img.onload, causing the first to time out and return null.
    const p1 = rasterizeSvgToPixels('<svg>A</svg>', 4, 4);
    const p2 = rasterizeSvgToPixels('<svg>B</svg>', 4, 4);

    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1).toBeInstanceOf(Uint8Array);
    expect(r2).toBeInstanceOf(Uint8Array);
  });

  test('draws the frame decoded for THIS svg, never the pooled one left by the last call', async () => {
    // The pooled <img> outlives every call, so a rasterization that drew on
    // `load` alone would paint whatever was decoded for the previous svg —
    // which is how a journal entry's thumbnail came back one edit behind the
    // canvas: same artwork, earlier version, so it reads as a real render.
    await rasterizeSvgToPixels('<svg>first</svg>', 4, 4);
    await rasterizeSvgToPixels('<svg>second</svg>', 4, 4);

    expect(drawnFrames).toHaveLength(2);
    expect(drawnFrames[0]).toContain('first');
    expect(drawnFrames[1]).toContain('second');
    expect(drawnFrames[1]).not.toContain('first');
  });

  test('the three exports of one page each draw their own frame', async () => {
    // rasterizeEntryImages exports the same composition at three sizes
    // back-to-back through the shared element (entryRaster.ts).
    await rasterizeSvgToPixels('<svg>page-thumb</svg>', 4, 4);
    await rasterizeSvgToPixels('<svg>page-view</svg>', 4, 4);
    await rasterizeSvgToPixels('<svg>page-cutout</svg>', 4, 4);

    expect(drawnFrames[0]).toContain('page-thumb');
    expect(drawnFrames[1]).toContain('page-view');
    expect(drawnFrames[2]).toContain('page-cutout');
  });

  test('returns null when the frame never decodes, rather than drawing a stale one', async () => {
    await rasterizeSvgToPixels('<svg>good</svg>', 4, 4);
    fakes.decodeFails = true;

    const result = await rasterizeSvgToPixels('<svg>undecodable</svg>', 4, 4);

    expect(result).toBeNull();
    // One draw, from the successful first call — the failed call drew nothing.
    expect(drawnFrames).toEqual([expect.stringContaining('good')]);
  });

  test('a decode failure does not block the queue', async () => {
    fakes.decodeFails = true;
    const p1 = rasterizeSvgToPixels('<svg>bad</svg>', 4, 4);
    await p1;
    fakes.decodeFails = false;

    const r2 = await rasterizeSvgToPixels('<svg>after</svg>', 4, 4);

    expect(await p1).toBeNull();
    expect(r2).toBeInstanceOf(Uint8Array);
    expect(drawnFrames).toEqual([expect.stringContaining('after')]);
  });

  test('a failing call does not block the queue', async () => {
    // Make the first call fail by having getContext return null.
    mockCanvas.getContext.mockReturnValueOnce(null);

    const p1 = rasterizeSvgToPixels('<svg>fail</svg>', 4, 4);
    const p2 = rasterizeSvgToPixels('<svg>ok</svg>', 4, 4);

    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1).toBeNull();
    expect(r2).toBeInstanceOf(Uint8Array);
  });
});

describe('rasterizeSvgToImageDataUri', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockImageData.data.fill(255);
    mockCtx.getImageData.mockImplementation(() => mockImageData);
    mockCanvas.getContext.mockReturnValue(mockCtx);
    fakes.reset();
  });

  test('a frame opaque edge to edge encodes as JPEG at the given quality', async () => {
    const uri = await rasterizeSvgToImageDataUri('<svg>photo on a mat</svg>', 4, 4, 0.9);
    expect(uri).toBe('data:image/jpeg;q=0.9;base64,AA==');
    expect(mockCanvas.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.9);
    // Probed from the drawn pixels: the whole frame, after the draw.
    expect(mockCtx.getImageData).toHaveBeenCalledWith(0, 0, 4, 4);
    expect(mockCtx.drawImage.mock.invocationCallOrder[0]).toBeLessThan(mockCtx.getImageData.mock.invocationCallOrder[0]);
  });

  test('one translucent pixel keeps the PNG, alpha intact', async () => {
    mockImageData.data[4 * 4 * 4 - 1] = 254;
    const uri = await rasterizeSvgToImageDataUri('<svg>strokes on nothing</svg>', 4, 4, 0.9);
    expect(uri).toBe('data:image/png;q=;base64,AA==');
    expect(mockCanvas.toDataURL).toHaveBeenCalledWith('image/png');
  });

  test('draws on a transparent canvas — no white flood under the probe', async () => {
    // The JPEG exporter floods white before drawing; this one must not, or
    // every frame would probe opaque.
    const fillRect = jest.fn();
    mockCanvas.getContext.mockReturnValue({ ...mockCtx, fillRect });
    await rasterizeSvgToImageDataUri('<svg></svg>', 4, 4, 0.9);
    expect(fillRect).not.toHaveBeenCalled();
  });

  test('a host paint draws over the frame after the document and before the probe and the encode', async () => {
    const paint = jest.fn();
    await rasterizeSvgToImageDataUri('<svg>page</svg>', 4, 2, 0.9, paint);
    expect(paint).toHaveBeenCalledTimes(1);
    expect(paint).toHaveBeenCalledWith(mockCtx, 4, 2);
    const at = paint.mock.invocationCallOrder[0];
    expect(mockCtx.drawImage.mock.invocationCallOrder[0]).toBeLessThan(at);
    expect(mockCtx.getImageData.mock.invocationCallOrder[0]).toBeGreaterThan(at);
    expect(mockCanvas.toDataURL.mock.invocationCallOrder[0]).toBeGreaterThan(at);
  });

  test('a paint that throws reports null, the backing store released', async () => {
    expect(await rasterizeSvgToImageDataUri('<svg></svg>', 4, 4, 0.9, () => { throw new Error('no'); })).toBeNull();
    expect(mockCanvas.width).toBe(0);
    expect(mockCanvas.height).toBe(0);
  });

  test('releases the backing store and reports null on failure like its siblings', async () => {
    mockCanvas.getContext.mockReturnValueOnce(null);
    expect(await rasterizeSvgToImageDataUri('<svg></svg>', 4, 4, 0.9)).toBeNull();
    expect(mockCanvas.width).toBe(0);
    expect(mockCanvas.height).toBe(0);
  });
});

describe('paintToObjectURL', () => {
  const urls: unknown[] = [];
  const URLs = globalThis.URL as unknown as { createObjectURL?: unknown };
  const prior = URLs.createObjectURL;
  beforeAll(() => { URLs.createObjectURL = (blob: unknown) => { urls.push(blob); return `blob:${urls.length}`; }; });
  afterAll(() => { URLs.createObjectURL = prior; });
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanvas.getContext.mockReturnValue(mockCtx);
    urls.length = 0;
    fakes.reset();
  });

  test('the caller paints on the pooled canvas at the size asked, and the PNG comes back as an object URL', async () => {
    const createSpy = document.createElement as jest.Mock;
    const before = createSpy.mock.calls.filter(c => c[0] === 'canvas').length;
    const sizes: [number, number][] = [];
    const url = await paintToObjectURL(6, 3, (ctx) => { sizes.push([mockCanvas.width, mockCanvas.height]); expect(ctx).toBe(mockCtx); });
    expect(url).toBe('blob:1');
    expect(sizes).toEqual([[6, 3]]);
    expect(mockCanvas.toBlob.mock.calls[0][1]).toBe('image/png');
    expect(createSpy.mock.calls.filter(c => c[0] === 'canvas').length - before).toBe(0);
    // Nothing is loaded, so nothing is drawn but what the caller paints.
    expect(mockCtx.drawImage).not.toHaveBeenCalled();
    expect(mockCanvas.width).toBe(0);
    expect(mockCanvas.height).toBe(0);
  });

  test('a paint that throws, or a context refused, is null, the backing store released', async () => {
    expect(await paintToObjectURL(4, 4, () => { throw new Error('no'); })).toBeNull();
    expect(mockCanvas.width).toBe(0);
    mockCanvas.getContext.mockReturnValueOnce(null);
    const paint = jest.fn();
    expect(await paintToObjectURL(4, 4, paint)).toBeNull();
    expect(paint).not.toHaveBeenCalled();
    expect(mockCanvas.height).toBe(0);
    expect(urls).toHaveLength(0);
  });

  test('waits its turn behind an SVG on the same canvas', async () => {
    const order: string[] = [];
    const svg = rasterizeSvgToPixels('<svg></svg>', 2, 2).then(() => order.push('svg'));
    const painted = paintToObjectURL(2, 2, () => { order.push('paint'); });
    await Promise.all([svg, painted]);
    expect(order).toEqual(['svg', 'paint']);
  });
});
