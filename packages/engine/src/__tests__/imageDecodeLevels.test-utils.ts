/**
 * A fake image decoder and re-encoder, so a suite can run the engine's
 * raster paths under node, which has no createImageBitmap or
 * OffscreenCanvas: bitmaps that report a size, a canvas that "encodes" to
 * bytes that tell one width × height from another, and object URLs counted
 * as they are made and revoked. The engine's level suite (imageDecodeLevels)
 * and its import suite (compositionImageImport) use it, and so does any app
 * suite that needs a level in the cache (DrawBots' memory shed) — one
 * stand-in for the platform, so no two suites test two different ones.
 */

/** The object URLs the fakes made and revoked, in order. */
export interface LevelFakeUrls {
  created: string[];
  revoked: string[];
}

/** The work the fakes were asked for, since they were installed. */
export interface DecoderFakeLog {
  /** Every `createImageBitmap` call of a SOURCE (a blob, not a canvas): the
   *  size it was asked for, or null when it was asked for a native
   *  (full-resolution) decode. */
  decodes: ({ width: number; height: number } | null)[];
  /** How many times a canvas was read back for transparency. */
  alphaScans: number;
}

export interface DecoderFakeOptions {
  /** The source behind every blob, as a native decode reports it. */
  width: number;
  height: number;
  /** Whether a decode asked for `resizeWidth` × `resizeHeight` comes back
   *  at that size, as every modern WebKit's does. Off, the decoder ignores
   *  the options, which exercises the callers' draw-to-a-canvas fallback. */
  honourResize?: boolean;
  /** Fake `URL.createObjectURL`/`revokeObjectURL` too, counting into this. */
  urls?: LevelFakeUrls;
}

const FAKED = ['createImageBitmap', 'OffscreenCanvas', 'URL'] as const;
/** What the globals were before the first install, put back by
 *  {@link removeLevelFakes}; null while none is installed. */
let saved: Partial<Record<(typeof FAKED)[number], unknown>> | null = null;
let nextUrl = 0;

/**
 * Put the fakes on `globalThis`. Call again to change the source or the
 * options: the globals saved are still the ones from before the first.
 * Returns the work log of this install.
 */
export function installDecoderFakes(options: DecoderFakeOptions): DecoderFakeLog {
  const { width: nativeW, height: nativeH, honourResize = false, urls } = options;
  const log: DecoderFakeLog = { decodes: [], alphaScans: 0 };
  const g = globalThis as Record<string, unknown>;
  if (!saved) {
    saved = {};
    for (const k of FAKED) saved[k] = g[k];
  }
  g.createImageBitmap = async (src: unknown, opts?: { resizeWidth?: number; resizeHeight?: number }) => {
    // A re-decode of an OffscreenCanvas is the platform fallback path, not a
    // decode of the source; it reports the canvas's own size.
    const c = src as { width?: number; height?: number };
    if (typeof c.width === 'number' && typeof c.height === 'number' && !(src instanceof Blob)) {
      return { width: c.width, height: c.height, close: () => {} };
    }
    if (opts?.resizeWidth && opts?.resizeHeight) {
      log.decodes.push({ width: opts.resizeWidth, height: opts.resizeHeight });
      if (honourResize) return { width: opts.resizeWidth, height: opts.resizeHeight, close: () => {} };
    } else {
      log.decodes.push(null);
    }
    return { width: nativeW, height: nativeH, close: () => {} };
  };
  class FakeOffscreenCanvas {
    width: number;
    height: number;
    constructor(width: number, height: number) { this.width = width; this.height = height; }
    getContext(): unknown {
      return {
        drawImage: () => {},
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          log.alphaScans++;
          // Fully opaque, so a scan has to read every band to say so.
          return { data: new Uint8ClampedArray(w * h * 4).fill(255) };
        },
      };
    }
    convertToBlob(opts?: { type?: string }): Promise<Blob> {
      // As many bytes as the canvas is wide, led by its width and height, so
      // two scales of one photo are two different assets — which is what
      // content addressing then sees.
      const bytes = new Uint8Array(Math.max(8, this.width));
      const view = new DataView(bytes.buffer);
      view.setUint32(0, this.width, false);
      view.setUint32(4, this.height, false);
      return Promise.resolve(new Blob([bytes], { type: opts?.type ?? 'image/png' }));
    }
  }
  g.OffscreenCanvas = FakeOffscreenCanvas;
  if (urls) {
    g.URL = {
      createObjectURL: (_b: Blob) => { const u = `blob:level-${nextUrl++}`; urls.created.push(u); return u; },
      revokeObjectURL: (u: string) => { urls.revoked.push(u); },
    };
  }
  return log;
}

/**
 * The level cache's fakes: a source `nativeEdge` px wide (and half as tall)
 * behind every blob, a decoder that ignores the resize options (a test that
 * wants them honoured installs {@link installDecoderFakes} with
 * `honourResize`), and the object URLs counted into `urls`. Call again to
 * change the source's size: `urls` carries on.
 */
export function installLevelFakes(urls: LevelFakeUrls, nativeEdge = 2048): void {
  installDecoderFakes({ width: nativeEdge, height: nativeEdge / 2, urls });
}

/** Take the fakes off, and whatever a test put in their place, putting back
 *  what was there before the first install. */
export function removeLevelFakes(): void {
  if (!saved) return;
  const g = globalThis as Record<string, unknown>;
  for (const k of FAKED) {
    if (saved[k] === undefined) delete g[k];
    else g[k] = saved[k];
  }
  saved = null;
}
