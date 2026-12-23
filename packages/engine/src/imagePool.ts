/**
 * A pooled <img> and <canvas> for drawing a picture held as a URI: load it
 * into the image, wait until its frame is decoded, hand the image and the
 * canvas to the caller to draw, read or encode, then let both go — one
 * call at a time. The ONE copy of that pipeline: the SVG rasterizer
 * (svgRasterize.ts) draws through a pool, and so does an app that measures
 * a picture it holds (DrawBots' thumb brightness, web/editor/thumbTopLuma),
 * each its own, so a fix to the load, the decode or the teardown reaches
 * every one of them. A caller that paints its picture itself takes the
 * canvas alone, in the same queue (`paint`).
 *
 * Pooled because on iOS a fresh <canvas> allocates a ~4 MB IOSurface
 * backing store per call, and WebKit's RemoteLayerTree frequently fails to
 * reclaim old surfaces, so allocating one per picture caused multi-GB
 * GPU-memory churn.
 *
 * Serialized because the pooled image has ONE `src` and ONE `onload`:
 * independent callers from separate Promise chains would overwrite each
 * other's, and the earlier call's promise would never settle (it would sit
 * out the whole timeout). The pool's queue lets at most one call use the
 * image and the canvas at a time, and a call that fails does not hold up
 * the ones behind it.
 *
 * Pooling has a second consequence: the element carries the PREVIOUS
 * call's decoded frame into the next one, so a call waits for
 * `img.decode()` and not merely `load` before it draws (see loadDecoded).
 */

import { releaseCanvas } from './canvasRelease';
import { createSerialQueue } from './serialQueue';

/** How long a picture may take to load before the call gives up on it. */
export const IMAGE_LOAD_TIMEOUT_MS = 15000;

/**
 * What a caller does with the decoded picture: draw it into the canvas
 * (sized as it needs), then read or encode what it drew. Null, or a throw,
 * is "nothing this time". The canvas is released when it returns, so
 * nothing it hands back may still need the canvas's pixels.
 */
export type ImagePoolUse<T> = (
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
) => T | null | Promise<T | null>;

/** A picture's URI, or what makes it when the call's turn comes: a long
 *  URI (an SVG, percent-encoded) is then not held while the call waits
 *  behind others. */
export type ImagePoolSrc = string | (() => string);

export interface ImagePool {
  /**
   * Load `src` into the pool's image, wait for its frame, and run `use`
   * with the image and the pool's canvas, after every call queued before
   * it. Null where the picture does not load in time, fails to load or
   * to decode, or `use` answers null or throws. Both are let go after, on
   * every path: the canvas sized to 0 × 0 (its backing store freed now,
   * not at a collection) and the image's frame dropped.
   */
  draw<T>(src: ImagePoolSrc, use: ImagePoolUse<T>): Promise<T | null>;
  /**
   * Run `use` with the pool's canvas and no picture loaded, after every
   * call queued before it: for a caller that paints its own picture on
   * the canvas and reads or encodes it, so that it pays for no image, no
   * URI and no decode, and still allocates no canvas of its own. Null
   * where `use` answers null or throws. The canvas is let go after, on
   * every path, as `draw`'s is.
   */
  paint<T>(use: (canvas: HTMLCanvasElement) => T | null | Promise<T | null>): Promise<T | null>;
}

/**
 * A pool of one image and one canvas, made as it is first drawn through
 * (it needs a `document`), and the queue that keeps its callers off each
 * other. A module keeps one for its life.
 */
export function createImagePool(): ImagePool {
  let canvas: HTMLCanvasElement | null = null;
  let img: HTMLImageElement | null = null;
  // The engine's one serial queue (serialQueue.ts): a call that fails does
  // not hold up the ones behind it.
  const serial = createSerialQueue();
  return {
    draw<T>(src: ImagePoolSrc, use: ImagePoolUse<T>): Promise<T | null> {
      return serial(() => {
        if (!canvas) canvas = document.createElement('canvas');
        if (!img) img = new Image();
        return drawPooled(img, canvas, src, use);
      });
    },
    paint<T>(use: (canvas: HTMLCanvasElement) => T | null | Promise<T | null>): Promise<T | null> {
      return serial(async () => {
        if (!canvas) canvas = document.createElement('canvas');
        const own = canvas;
        try {
          return await use(own);
        } catch {
          return null;
        } finally {
          releaseCanvas(own);
        }
      });
    },
  };
}

async function drawPooled<T>(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  src: ImagePoolSrc,
  use: ImagePoolUse<T>,
): Promise<T | null> {
  try {
    await loadDecoded(img, typeof src === 'function' ? src() : src);
    return await use(img, canvas);
  } catch {
    return null;
  } finally {
    // Release the canvas backing store (IOSurface on iOS) now, so the
    // pooled element holds no GPU memory between calls (the one release,
    // canvasRelease.ts), and let the decoded frame go: the image is
    // module-wide and would otherwise hold this picture until the next one.
    releaseCanvas(canvas);
    img.onload = null;
    img.onerror = null;
    img.src = '';
  }
}

/**
 * Point the pooled image at `src` and resolve once the frame for THIS src
 * is ready to draw. Rejects on an error, on no load within
 * {@link IMAGE_LOAD_TIMEOUT_MS}, or on a decode that fails.
 */
async function loadDecoded(img: HTMLImageElement, src: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('image load timed out')), IMAGE_LOAD_TIMEOUT_MS);
    // Detach on settle so a late event from THIS src can't also settle
    // the next call's promise — the element outlives every call.
    const settle = (done: () => void) => () => {
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      done();
    };
    img.onload = settle(resolve);
    img.onerror = settle(() => reject(new Error('image failed to load')));
    img.src = src;
  });

  // `load` only means the bytes arrived. WebKit decodes an <img> lazily
  // (an SVG's above all), and until the new frame is ready the POOLED
  // element still holds the one decoded for the previous call — so a
  // drawImage in that window paints the previous picture. Callers draw the
  // same document repeatedly (a journal page exported at three sizes, a
  // figure re-rasterized after an edit, the thumb of a page measured after
  // the last page's), so the stale frame is a plausible-looking earlier
  // version of the same artwork rather than an obvious glitch: it is why
  // an entry's thumbnail could come back showing the page as it was one
  // edit ago. decode() resolves only once the frame backing THIS src is
  // ready to draw.
  //
  // Deliberately not swallowed: a rejected decode means the frame is not
  // ready, and drawing anyway would produce exactly the stale-image bug
  // this prevents. The call answers null, "no picture this time", and
  // callers keep whatever they had, which is the safe outcome.
  if (typeof img.decode === 'function') await img.decode();
}
