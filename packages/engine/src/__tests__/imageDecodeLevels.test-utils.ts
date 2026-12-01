/**
 * A fake re-encoder for the level cache (imageDecodeLevels), so a suite can
 * put real levels in it under node, which has no createImageBitmap or
 * OffscreenCanvas: bitmaps that report a size, a canvas that "encodes" to
 * bytes proportional to its width, and object URLs counted as they are made
 * and revoked. The engine's level suite uses it, and so does any app suite
 * that needs a level in the cache (DrawBots' memory shed).
 */

/** The object URLs the fakes made and revoked, in order. */
export interface LevelFakeUrls {
  created: string[];
  revoked: string[];
}

const FAKED = ['createImageBitmap', 'OffscreenCanvas', 'URL'] as const;
/** What the globals were before the first install, put back by
 *  {@link removeLevelFakes}; null while none is installed. */
let saved: Partial<Record<(typeof FAKED)[number], unknown>> | null = null;
let nextUrl = 0;

/**
 * Put the fakes on `globalThis`, with a source `nativeEdge` px wide (and
 * half as tall) behind every blob. The fake decoder ignores the resize
 * options, which exercises the level maker's fallback; a test that wants
 * them honoured installs its own `createImageBitmap` over this one. Call
 * again to change the source's size: `urls` carries on.
 */
export function installLevelFakes(urls: LevelFakeUrls, nativeEdge = 2048): void {
  const g = globalThis as Record<string, unknown>;
  if (!saved) {
    saved = {};
    for (const k of FAKED) saved[k] = g[k];
  }
  g.createImageBitmap = async (src: unknown) => {
    const c = src as { width?: number; height?: number };
    if (typeof c.width === 'number' && typeof c.height === 'number' && !(src instanceof Blob)) {
      return { width: c.width, height: c.height, close: () => {} };
    }
    return { width: nativeEdge, height: nativeEdge / 2, close: () => {} };
  };
  class FakeOffscreenCanvas {
    width: number;
    height: number;
    constructor(width: number, height: number) { this.width = width; this.height = height; }
    getContext(): unknown { return { drawImage: () => {} }; }
    convertToBlob(opts?: { type?: string }): Promise<Blob> {
      return Promise.resolve(new Blob([new Uint8Array(this.width)], { type: opts?.type ?? 'image/png' }));
    }
  }
  g.OffscreenCanvas = FakeOffscreenCanvas;
  g.URL = {
    createObjectURL: (_b: Blob) => { const u = `blob:level-${nextUrl++}`; urls.created.push(u); return u; },
    revokeObjectURL: (u: string) => { urls.revoked.push(u); },
  };
}

/** Take the fakes off, and whatever a test put in their place, putting back
 *  what was there before the first {@link installLevelFakes}. */
export function removeLevelFakes(): void {
  if (!saved) return;
  const g = globalThis as Record<string, unknown>;
  for (const k of FAKED) {
    if (saved[k] === undefined) delete g[k];
    else g[k] = saved[k];
  }
  saved = null;
}
