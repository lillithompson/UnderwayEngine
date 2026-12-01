/**
 * Rasterize an SVG string to RGBA pixels using a canvas element.
 * Returns null if rasterization fails.
 *
 * The canvas and Image element are pooled module-wide: on iOS a fresh
 * <canvas> allocates a ~4 MB IOSurface backing store per call, and
 * WebKit's RemoteLayerTree frequently fails to reclaim old surfaces,
 * so allocating one per thumbnail caused multi-GB GPU-memory churn.
 *
 * Multiple independent callers (figureTextureCache, thumbnail,
 * compositionExport, eyedropperSnapshot) may invoke this
 * function concurrently from separate Promise chains. Because the pooled
 * Image and Canvas are shared singletons, concurrent calls would overwrite
 * each other's img.onload / img.src, causing the earlier call's promise to
 * never resolve (15-second timeout). The internal _queue serializes access
 * so at most one call uses the pooled resources at a time.
 *
 * Pooling has a second consequence: the element carries the PREVIOUS call's
 * decoded frame into the next one, so a call must wait for `img.decode()`
 * and not merely `load` before it draws. See _rasterizeInner.
 */

import { canvasHasTransparency } from './canvasAlpha';
import { releaseCanvas } from './canvasRelease';

let _pooledCanvas: HTMLCanvasElement | null = null;
let _pooledImg: HTMLImageElement | null = null;

/** Serialization queue — ensures at most one call uses the pooled
 *  canvas / image at a time. See module doc for the full rationale. */
let _queue: Promise<unknown> = Promise.resolve();

function getPooledCanvas(): HTMLCanvasElement {
  if (!_pooledCanvas) _pooledCanvas = document.createElement('canvas');
  return _pooledCanvas;
}

function getPooledImage(): HTMLImageElement {
  if (!_pooledImg) _pooledImg = new Image();
  return _pooledImg;
}

export function rasterizeSvgToObjectURL(
  svg: string,
  width: number,
  height: number,
): Promise<string | null> {
  const job = _queue.then(() => _rasterizeInner(svg, width, height, false, async (canvas) => {
    const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    return blob ? URL.createObjectURL(blob) : null;
  }));
  _queue = job.catch(() => {});
  return job;
}

export function rasterizeSvgToPixels(
  svg: string,
  width: number,
  height: number,
): Promise<Uint8Array | null> {
  const job = _queue.then(() => _rasterizeInner(svg, width, height, false, (_canvas, ctx) => {
    const imageData = ctx.getImageData(0, 0, width, height);
    return new Uint8Array(imageData.data.buffer);
  }));
  // Advance the queue with .catch so a failure in one call doesn't
  // prevent subsequent calls from running.
  _queue = job.catch(() => {});
  return job;
}

/**
 * Rasterize an SVG to a PNG data URI, alpha intact: the canvas is left
 * transparent, so the export covers only what the composition draws.
 *
 * The encoder is the browser's own, unlike {@link rasterizeSvgToPixels} +
 * `encodePNG`, which writes STORED (uncompressed) deflate blocks — fine for a
 * handful of tile pixels, ruinous at page size (a 1080² frame is 4.6 MB of raw
 * RGBA before base64). Every PNG export routes through here for that reason.
 */
export function rasterizeSvgToPngDataUri(
  svg: string,
  width: number,
  height: number,
): Promise<string | null> {
  const job = _queue.then(() => _rasterizeInner(svg, width, height, false, (canvas) =>
    canvas.toDataURL('image/png')));
  _queue = job.catch(() => {});
  return job;
}

/**
 * A host's own layer over a rasterized frame: called with the canvas
 * context once the SVG is drawn and before the frame is probed or
 * encoded, with the pixel box the document was drawn into. For what a
 * page's record does not hold but the page is seen with — a host's
 * sprites laid over its document, say — so a picture of the page carries
 * them without the SVG generator learning what they are. Synchronous,
 * and nothing it draws is written back anywhere; the context is the
 * pooled canvas's, and it is released when the encode is done.
 */
export type RasterPaint = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

/**
 * Rasterize an SVG to the data URI its own pixels call for: PNG, alpha
 * intact, when any pixel of the frame is short of opaque (exactly
 * {@link rasterizeSvgToPngDataUri}); JPEG at `jpegQuality` (0..1) when the
 * frame is opaque edge to edge, where PNG is only bytes — a page that is
 * one photo on a mat encodes to a fraction of the size, and nothing is
 * flattened that was not already flat. The frame is probed after the draw
 * (canvasAlpha.ts), never guessed from the document. Read the mime off the
 * result. `paint`, given, draws over the frame after the SVG and before
 * the probe ({@link RasterPaint}), so what it lays down is in the
 * picture and counts toward its opacity.
 */
export function rasterizeSvgToImageDataUri(
  svg: string,
  width: number,
  height: number,
  jpegQuality: number,
  paint?: RasterPaint,
): Promise<string | null> {
  const job = _queue.then(() => _rasterizeInner(svg, width, height, false, (canvas, ctx) => {
    if (paint) paint(ctx, width, height);
    return canvasHasTransparency(ctx, width, height)
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', jpegQuality);
  }));
  _queue = job.catch(() => {});
  return job;
}

/**
 * Rasterize an SVG to a JPEG data URI. JPEG has no alpha channel, so the
 * canvas is flood-filled opaque white before the SVG is drawn — a
 * transparent composition would otherwise composite over black. `quality`
 * is 0..1.
 */
export function rasterizeSvgToJpegDataUri(
  svg: string,
  width: number,
  height: number,
  quality: number,
): Promise<string | null> {
  const job = _queue.then(() => _rasterizeInner(svg, width, height, true, (canvas) =>
    canvas.toDataURL('image/jpeg', quality)));
  _queue = job.catch(() => {});
  return job;
}

/**
 * Shared pooled-canvas rasterization core: load the SVG into the pooled
 * <img>, size the pooled <canvas>, optionally paint an opaque white
 * backdrop (for the alpha-less JPEG encoder), draw, then hand the
 * canvas/context to `encode`. The pooled backing store is released in
 * `finally` regardless. See the module doc for the pooling/serialization
 * rationale — all callers funnel through the `_queue` so only one uses the
 * shared canvas at a time.
 */
async function _rasterizeInner<T>(
  svg: string,
  width: number,
  height: number,
  opaqueBackground: boolean,
  encode: (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => T | null | Promise<T | null>,
): Promise<T | null> {
  const canvas = getPooledCanvas();
  const img = getPooledImage();

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('SVG image load timed out')), 15000);
      // Detach on settle so a late event from THIS src can't also resolve
      // the next call's promise — the element outlives every call.
      const settle = (done: () => void) => () => {
        clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        done();
      };
      img.onload = settle(resolve);
      img.onerror = settle(() => reject(new Error('Failed to load SVG as image')));
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });

    // `load` only means the bytes arrived. WebKit decodes an SVG <img>
    // lazily, and until the new frame is ready the POOLED element still
    // holds the one decoded for the previous call — so drawImage in that
    // window paints the previous SVG. Every caller here draws the same
    // document repeatedly (a journal page exported at three sizes, a
    // figure re-rasterized after an edit), so the stale frame is a
    // plausible-looking earlier version of the same artwork rather than an
    // obvious glitch: it is why an entry's thumbnail could come back
    // showing the page as it was one edit ago. decode() resolves only once
    // the frame backing THIS src is ready to draw.
    //
    // Deliberately not swallowed: a rejected decode means the frame is not
    // ready, and drawing anyway would produce exactly the stale-image bug
    // this prevents. Callers treat null as "no image this time" and keep
    // whatever they had, which is the safe outcome.
    if (typeof img.decode === 'function') await img.decode();

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    if (opaqueBackground) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);
    return await encode(canvas, ctx);
  } catch {
    return null;
  } finally {
    // Release the canvas backing store (IOSurface on iOS) immediately
    // so the pooled element holds no GPU memory between calls.
    releaseCanvas(canvas);
    img.onload = null;
    img.onerror = null;
    img.src = '';
  }
}
