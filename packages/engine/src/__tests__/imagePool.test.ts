import { IMAGE_LOAD_TIMEOUT_MS, createImagePool } from '../imagePool';
import { type LazyImage, lazyImages } from './lazyImage.test-utils';

// The one pooled image-and-canvas pipeline: load a picture, wait for its
// frame, draw it, let it all go. The SVG rasterizer draws through it, and
// so does DrawBots' thumb brightness; what each draws is theirs to test.
//
// The image models WebKit's LAZY decode (`lazyImage.test-utils.ts`), which
// is the behaviour the pool has to defend against: `load` fires as soon as
// the src is set (or never, or as an error, as a test says), but the frame
// a draw would paint only swaps to the new src when decode() resolves.
// Until then the pooled element still holds the frame decoded for the
// PREVIOUS call.

const fakes = lazyImages();
const images = fakes.made;

const canvases: { width: number; height: number }[] = [];
(global as unknown as { Image: unknown }).Image = fakes.Image;
(global as unknown as { document: unknown }).document = {
  createElement: jest.fn((tag: string) => {
    if (tag !== 'canvas') throw new Error(`no ${tag} here`);
    const canvas = { width: 0, height: 0 };
    canvases.push(canvas);
    return canvas;
  }),
};

/** A use that "draws": sizes the canvas and answers the frame it would
 *  have painted. */
const paint = (img: HTMLImageElement, canvas: HTMLCanvasElement): string => {
  canvas.width = 4;
  canvas.height = 4;
  return (img as unknown as LazyImage).decodedFrame;
};

beforeEach(() => {
  fakes.reset();
  images.length = 0;
  canvases.length = 0;
});

afterEach(() => {
  jest.useRealTimers();
});

test('nothing is made until the first draw, and then one image and one canvas serve every call', async () => {
  const pool = createImagePool();
  expect(images).toHaveLength(0);
  expect(canvases).toHaveLength(0);
  await pool.draw('data:a', paint);
  await pool.draw('data:b', paint);
  expect(images).toHaveLength(1);
  expect(canvases).toHaveLength(1);
});

test('two pools are two of each: a module keeps its own', async () => {
  await createImagePool().draw('data:a', paint);
  await createImagePool().draw('data:b', paint);
  expect(images).toHaveLength(2);
  expect(canvases).toHaveLength(2);
});

test('a call draws the frame decoded for ITS src, never the one the last call left in the pooled image', async () => {
  const pool = createImagePool();
  expect(await pool.draw('data:first', paint)).toBe('data:first');
  expect(await pool.draw('data:second', paint)).toBe('data:second');
});

test('after every call the canvas holds no backing store and the image no frame and no handlers', async () => {
  const pool = createImagePool();
  await pool.draw('data:a', paint);
  expect(canvases[0]).toEqual({ width: 0, height: 0 });
  expect(images[0].src).toBe('');
  expect(images[0].onload).toBeNull();
  expect(images[0].onerror).toBeNull();
});

test('calls queue: concurrent callers each get their own picture, and no two uses overlap', async () => {
  const pool = createImagePool();
  let inside = 0;
  let most = 0;
  const slow = async (img: HTMLImageElement, canvas: HTMLCanvasElement): Promise<string> => {
    inside++;
    most = Math.max(most, inside);
    await new Promise((resolve) => setTimeout(resolve, 0));
    inside--;
    return paint(img, canvas);
  };
  const results = await Promise.all([pool.draw('data:a', slow), pool.draw('data:b', slow), pool.draw('data:c', slow)]);
  expect(results).toEqual(['data:a', 'data:b', 'data:c']);
  expect(most).toBe(1);
});

test('a picture that fails to load is null, and the use is never asked', async () => {
  const pool = createImagePool();
  const use = jest.fn(paint);
  fakes.load = 'error';
  expect(await pool.draw('data:broken', use)).toBeNull();
  expect(use).not.toHaveBeenCalled();
  expect(images[0].src).toBe('');
});

test('a frame that will not decode is null rather than a draw of the stale one', async () => {
  const pool = createImagePool();
  await pool.draw('data:good', paint);
  fakes.decodeFails = true;
  const use = jest.fn(paint);
  expect(await pool.draw('data:undecodable', use)).toBeNull();
  expect(use).not.toHaveBeenCalled();
});

test('a picture that never loads gives up at the timeout, and the queue moves on', async () => {
  jest.useFakeTimers();
  const pool = createImagePool();
  fakes.load = 'never';
  const stuck = pool.draw('data:stuck', paint);
  const after = pool.draw('data:after', paint);
  await jest.advanceTimersByTimeAsync(IMAGE_LOAD_TIMEOUT_MS - 1);
  let settled = false;
  void stuck.then(() => { settled = true; });
  await Promise.resolve();
  expect(settled).toBe(false);
  fakes.load = 'load';
  await jest.advanceTimersByTimeAsync(1);
  expect(await stuck).toBeNull();
  await jest.advanceTimersByTimeAsync(10);
  expect(await after).toBe('data:after');
  expect(IMAGE_LOAD_TIMEOUT_MS).toBe(15000);
});

test('a late load from a call that gave up settles nothing of the next call', async () => {
  jest.useFakeTimers();
  const pool = createImagePool();
  fakes.load = 'never';
  const stuck = pool.draw('data:stuck', paint);
  await jest.advanceTimersByTimeAsync(IMAGE_LOAD_TIMEOUT_MS);
  expect(await stuck).toBeNull();
  // The handlers were detached on settle: the event that comes too late
  // reaches nothing.
  expect(images[0].onload).toBeNull();
  fakes.load = 'load';
  const next = pool.draw('data:next', paint);
  await jest.advanceTimersByTimeAsync(10);
  expect(await next).toBe('data:next');
});

test('a use that answers null or throws is null, and everything is still let go', async () => {
  const pool = createImagePool();
  expect(await pool.draw('data:a', (_img, canvas) => { canvas.width = 9; return null; })).toBeNull();
  expect(canvases[0].width).toBe(0);
  expect(await pool.draw('data:b', (_img, canvas) => { canvas.height = 9; throw new Error('no'); })).toBeNull();
  expect(canvases[0]).toEqual({ width: 0, height: 0 });
  expect(images[0].src).toBe('');
  // …and the next call is not held up by it.
  expect(await pool.draw('data:c', paint)).toBe('data:c');
});

test('a use that is async is awaited before anything is let go', async () => {
  const pool = createImagePool();
  let seen = -1;
  await pool.draw('data:a', async (_img, canvas) => {
    canvas.width = 7;
    await new Promise((resolve) => setTimeout(resolve, 0));
    seen = canvas.width;
    return 'done';
  });
  expect(seen).toBe(7);
  expect(canvases[0].width).toBe(0);
});

test('a src made when the call’s turn comes is made then, and not before', async () => {
  const pool = createImagePool();
  const made: string[] = [];
  const first = pool.draw('data:a', async (img, canvas) => {
    made.push('a drawn');
    return paint(img, canvas);
  });
  const second = pool.draw(() => {
    made.push('b made');
    return 'data:b';
  }, paint);
  expect(made).toEqual([]);
  expect(await first).toBe('data:a');
  expect(await second).toBe('data:b');
  expect(made).toEqual(['a drawn', 'b made']);
});

test('a src that cannot be made is null, like any picture that will not load', async () => {
  const pool = createImagePool();
  expect(await pool.draw(() => { throw new Error('no'); }, paint)).toBeNull();
  expect(await pool.draw('data:after', paint)).toBe('data:after');
});

test('a paint takes the canvas alone, in the same queue, and lets it go after on every path', async () => {
  const pool = createImagePool();
  const order: string[] = [];
  const drawn = pool.draw('data:a', (img, canvas) => { order.push('draw'); return paint(img, canvas); });
  const painted = pool.paint((canvas) => {
    order.push('paint');
    canvas.width = 3;
    canvas.height = 2;
    return `${canvas.width}x${canvas.height}`;
  });
  expect(await painted).toBe('3x2');
  await drawn;
  expect(order).toEqual(['draw', 'paint']);
  expect(canvases).toHaveLength(1);
  expect(canvases[0]).toEqual({ width: 0, height: 0 });
  // A paint loads nothing: the image the draw made is the only one.
  expect(images).toHaveLength(1);
  expect(await pool.paint(() => { throw new Error('no'); })).toBeNull();
  expect(await pool.paint(async (canvas) => { canvas.width = 5; return null; })).toBeNull();
  expect(canvases[0]).toEqual({ width: 0, height: 0 });
});
