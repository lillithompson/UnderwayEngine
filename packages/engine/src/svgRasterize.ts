/**
 * Rasterize an SVG string to RGBA pixels, or to an encoded image, using a
 * canvas element. Returns null if rasterization fails.
 *
 * Every export here draws through ONE pooled <img> and <canvas>, and
 * `paintToObjectURL`, which draws no SVG, through the same canvas
 * (imagePool.ts, whose header has the why of it): pooled because a fresh
 * <canvas> per call churned iOS's GPU memory by gigabytes; serialized,
 * because independent callers (figureTextureCache, thumbnail,
 * compositionExport, eyedropperSnapshot) call concurrently from separate
 * Promise chains and would otherwise overwrite each other's img.onload /
 * img.src; and drawn only once `img.decode()` has the frame for THIS svg,
 * because the pooled element carries the previous call's into the next.
 * What is here is the SVG's half: its data URI, the canvas sized and
 * drawn, and each export's encode.
 */

import { canvasHasTransparency } from './canvasAlpha';
import { createImagePool } from './imagePool';

/** The rasterizer's pool, shared by every export below. */
const _pool = createImagePool();

export function rasterizeSvgToObjectURL(
  svg: string,
  width: number,
  height: number,
): Promise<string | null> {
  return _rasterizeInner(svg, width, height, false, encodeObjectURL);
}

/**
 * A picture the caller paints, encoded as {@link rasterizeSvgToObjectURL}
 * encodes an SVG's: a PNG with alpha, as an object URL. `paint` is handed
 * the pooled canvas's context at `width` × `height`, transparent; nothing
 * is loaded, parsed or decoded. For a picture a caller can paint itself:
 * an SVG drawn through an image costs the string, its URI, and the SVG
 * document the browser makes of it, which WebKit keeps after the image has
 * let it go: on a phone, four heavy pictures drawn so kept 77 MB of
 * WebKit's own memory, which a picture painted here does not. Null where
 * the context is refused, `paint` throws, or nothing is encoded.
 */
export function paintToObjectURL(
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
): Promise<string | null> {
  return _pool.paint((canvas) => {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    paint(ctx);
    return encodeObjectURL(canvas);
  });
}

/** The canvas as a PNG, alpha intact, behind an object URL. */
async function encodeObjectURL(canvas: HTMLCanvasElement): Promise<string | null> {
  const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  return blob ? URL.createObjectURL(blob) : null;
}

export function rasterizeSvgToPixels(
  svg: string,
  width: number,
  height: number,
): Promise<Uint8Array | null> {
  return _rasterizeInner(svg, width, height, false, (_canvas, ctx) => {
    const imageData = ctx.getImageData(0, 0, width, height);
    return new Uint8Array(imageData.data.buffer);
  });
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
  return _rasterizeInner(svg, width, height, false, (canvas) => canvas.toDataURL('image/png'));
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
  return _rasterizeInner(svg, width, height, false, (canvas, ctx) => {
    if (paint) paint(ctx, width, height);
    return canvasHasTransparency(ctx, width, height)
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', jpegQuality);
  });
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
  return _rasterizeInner(svg, width, height, true, (canvas) => canvas.toDataURL('image/jpeg', quality));
}

/**
 * The SVG's half of every export: draw the SVG through the pool (loaded,
 * its frame decoded, all let go after — imagePool.ts), into the canvas
 * sized to the export, optionally over an opaque white backdrop (for the
 * alpha-less JPEG encoder), then hand the canvas/context to `encode`. Null
 * where the SVG will not load or decode, the context is refused, or
 * `encode` answers null or throws. The data URI is made when the call's
 * turn comes, so a call queued behind others holds only its svg.
 */
function _rasterizeInner<T>(
  svg: string,
  width: number,
  height: number,
  opaqueBackground: boolean,
  encode: (canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) => T | null | Promise<T | null>,
): Promise<T | null> {
  return _pool.draw(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, (img, canvas) => {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    if (opaqueBackground) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);
    return encode(canvas, ctx);
  });
}
