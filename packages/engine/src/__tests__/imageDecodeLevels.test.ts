import {
  decodeLevelBytes, decodeLevelEdge, decodeLevelKey, dropDecodeLevels,
  ensureDecodeLevel, peekDecodeLevel, purgeDecodeLevels, setDrawnDecodeLevels,
} from '../imageDecodeLevels';
import { perfDelta } from '../debug/perfCounters';
import { installLevelFakes, type LevelFakeUrls, removeLevelFakes } from './imageDecodeLevels.test-utils';

// What the compositor allocates for a drawn photo is width × height × 4 off
// the SOURCE's pixels, not the box it is drawn in. The display copy is
// capped at MAX_EDGE_PX = 1024, sized for a photo that FILLS a page; a photo
// in a 4x3 collage cell is drawn at a quarter of the page's width, where
// 256 px is indistinguishable and costs a sixteenth of the decode.

describe('decodeLevelEdge', () => {
  it('rounds the drawn size up to a power of two, so zooms share a level', () => {
    expect(decodeLevelEdge(200, 1024)).toBe(256);
    expect(decodeLevelEdge(256, 1024)).toBe(256);
    expect(decodeLevelEdge(257, 1024)).toBe(512);
    expect(decodeLevelEdge(500, 1024)).toBe(512);
  });

  it('gives back the source itself when a level would buy nothing', () => {
    // The page-filling photo the display cap was sized for.
    expect(decodeLevelEdge(1024, 1024)).toBe(1024);
    expect(decodeLevelEdge(4000, 1024)).toBe(1024);
    // …and an image already small enough that re-encoding is pure cost.
    expect(decodeLevelEdge(100, 128)).toBe(128);
  });

  it('has a floor: below it the saving stops being worth a re-encode', () => {
    expect(decodeLevelEdge(20, 1024)).toBe(128);
    expect(decodeLevelEdge(1, 1024)).toBe(128);
  });

  it('degrades to the source for a size it cannot read', () => {
    expect(decodeLevelEdge(0, 1024)).toBe(1024);
    expect(decodeLevelEdge(-5, 1024)).toBe(1024);
    expect(decodeLevelEdge(200, 0)).toBe(0);
  });

  it('defaults the source to the import cap for a node that records none', () => {
    expect(decodeLevelEdge(4000)).toBe(1024);
  });
});

describe('the level cache', () => {
  const urls: LevelFakeUrls = { created: [], revoked: [] };
  const { created, revoked } = urls;
  /** The fake re-encoder (imageDecodeLevels.test-utils), behind every blob
   *  a source `nativeEdge` px wide; the URLs it makes and revokes counted. */
  const installFakes = (nativeEdge = 2048): void => installLevelFakes(urls, nativeEdge);

  beforeEach(() => {
    purgeDecodeLevels();
    created.length = 0;
    revoked.length = 0;
    installFakes();
  });

  afterEach(() => {
    purgeDecodeLevels();
    removeLevelFakes();
  });

  const PHOTO = new Uint8Array([1, 2, 3, 4]);

  it('keys a level by asset AND size — an id is its bytes, so the pair is exact', () => {
    expect(decodeLevelKey('imgblob_a', 256)).toBe('imgblob_a@256');
  });

  it('makes a level once and serves it after, budgeted in DECODED bytes', async () => {
    expect(peekDecodeLevel('imgblob_a', 256)).toBeNull();
    const level = await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg');
    expect(level).not.toBeNull();
    expect(peekDecodeLevel('imgblob_a', 256)?.url).toBe(level!.url);
    // 256 × 256 × 4 — what the bitmap costs, not what the JPEG compresses to.
    expect(decodeLevelBytes()).toBe(256 * 256 * 4);
    await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg');
    expect(created).toHaveLength(1);
  });

  /** A JPEG declaring w x h with no Exif: a header the level maker can read. */
  function jpegHeader(w: number, h: number): Uint8Array {
    return new Uint8Array([
      0xff, 0xd8,
      0xff, 0xc0, 0x00, 0x11, 0x08,
      (h >> 8) & 0xff, h & 0xff, (w >> 8) & 0xff, w & 0xff,
      0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    ]);
  }

  it('spends NO decode discovering that a level would buy nothing', async () => {
    // The source is already under the level's edge, and the header says so.
    // This used to cost a full decode of every pixel to find out.
    const { result, counters } = await perfDelta(
      () => ensureDecodeLevel('imgblob_small', 512, jpegHeader(400, 300), 'image/jpeg'),
    );
    expect(result).toBeNull();
    expect(counters.decodeFullCount).toBe(0);
    expect(counters.decodeScaledCount).toBe(0);
  });

  it('asks the decoder for the level\'s size, not the source\'s', async () => {
    // A decoder that honours resizeWidth/resizeHeight, which every modern
    // WebKit does — the fake above deliberately ignores them to exercise the
    // fallback, so this installs its own.
    const g = globalThis as Record<string, unknown>;
    g.createImageBitmap = async (src: unknown, opts?: { resizeWidth?: number; resizeHeight?: number }) => {
      if (opts?.resizeWidth && opts?.resizeHeight) {
        return { width: opts.resizeWidth, height: opts.resizeHeight, close: () => {} };
      }
      const c = src as { width?: number; height?: number };
      if (typeof c.width === 'number' && !(src instanceof Blob)) {
        return { width: c.width, height: c.height, close: () => {} };
      }
      return { width: 2048, height: 1024, close: () => {} };
    };

    const { counters } = await perfDelta(
      () => ensureDecodeLevel('imgblob_big', 256, jpegHeader(2048, 1024), 'image/jpeg'),
    );
    // The whole point: a zoom level no longer materializes the full raster.
    expect(counters.decodeFullCount).toBe(0);
    expect(counters.decodeScaledCount).toBe(1);
    expect(counters.headerHitCount).toBeGreaterThan(0);
  });

  it('serves a made level without decoding again', async () => {
    await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg');
    const { counters } = await perfDelta(
      () => ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg'),
    );
    expect(counters.decodeFullCount).toBe(0);
    expect(counters.decodeScaledCount).toBe(0);
  });

  it('collapses concurrent asks for one level', async () => {
    await Promise.all([
      ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg'),
      ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg'),
      ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg'),
    ]);
    expect(created).toHaveLength(1);
  });

  it('revokes a level’s object URL when it leaves the cache, however it leaves', async () => {
    // A leaked URL per photo per zoom level visited is exactly the kind of
    // thing a long collage session accumulates.
    const level = await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg');
    expect(dropDecodeLevels('imgblob_a')).toBe(1);
    expect(revoked).toEqual([level!.url]);
    expect(peekDecodeLevel('imgblob_a', 256)).toBeNull();

    revoked.length = 0;
    const again = await ensureDecodeLevel('imgblob_b', 512, PHOTO, 'image/jpeg');
    purgeDecodeLevels();
    expect(revoked).toEqual([again!.url]);
  });

  // Report 1b845b0c: a purge that dropped the levels a canvas draws freed
  // their encoded bytes (a few dozen KB each) and moved every visible node
  // onto its display copy at the canvas's next render, up to sixteen times
  // the decoded bitmap, at the moment memory was shortest.
  describe('a purge spares the levels a mounted canvas draws', () => {
    const canvasA = {};
    const canvasB = {};
    afterEach(() => {
      setDrawnDecodeLevels(canvasA, null);
      setDrawnDecodeLevels(canvasB, null);
    });

    it('drops the zooms left and the nodes culled, and keeps what is drawn, URL and all', async () => {
      const drawn = await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg');
      const zoomLeft = await ensureDecodeLevel('imgblob_a', 512, PHOTO, 'image/jpeg');
      const culled = await ensureDecodeLevel('imgblob_b', 256, PHOTO, 'image/jpeg');
      setDrawnDecodeLevels(canvasA, new Set([decodeLevelKey('imgblob_a', 256)]));
      expect(purgeDecodeLevels()).toBe(2);
      expect(revoked).toEqual([zoomLeft!.url, culled!.url]);
      expect(peekDecodeLevel('imgblob_a', 256)?.url).toBe(drawn!.url);
      expect(peekDecodeLevel('imgblob_a', 512)).toBeNull();
      expect(peekDecodeLevel('imgblob_b', 256)).toBeNull();
      expect(decodeLevelBytes()).toBe(256 * 256 * 4);
      // A second purge has nothing more to give.
      expect(purgeDecodeLevels()).toBe(0);
      expect(revoked).toHaveLength(2);
    });

    it('a key that names no level (a node on its display copy) spares nothing', async () => {
      await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg');
      setDrawnDecodeLevels(canvasA, new Set([decodeLevelKey('imgblob_a', 1024)]));
      expect(purgeDecodeLevels()).toBe(1);
      expect(decodeLevelBytes()).toBe(0);
    });

    it('what a canvas says replaces what it said; one that stops drawing lets its levels go', async () => {
      await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg');
      await ensureDecodeLevel('imgblob_a', 512, PHOTO, 'image/jpeg');
      setDrawnDecodeLevels(canvasA, new Set([decodeLevelKey('imgblob_a', 256)]));
      // A pinch settles on the next zoom: the canvas now draws the 512.
      setDrawnDecodeLevels(canvasA, new Set([decodeLevelKey('imgblob_a', 512)]));
      expect(purgeDecodeLevels()).toBe(1);
      expect(peekDecodeLevel('imgblob_a', 256)).toBeNull();
      expect(peekDecodeLevel('imgblob_a', 512)).not.toBeNull();
      // Unmounted, it draws nothing, and with no canvas left a purge
      // empties the cache, as a page closing always did.
      setDrawnDecodeLevels(canvasA, null);
      expect(purgeDecodeLevels()).toBe(1);
      expect(decodeLevelBytes()).toBe(0);
    });

    it('spares what EVERY mounted canvas draws: one unmounting keeps the other’s', async () => {
      await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg');
      const otherCanvas = await ensureDecodeLevel('imgblob_b', 256, PHOTO, 'image/jpeg');
      setDrawnDecodeLevels(canvasA, new Set([decodeLevelKey('imgblob_a', 256)]));
      setDrawnDecodeLevels(canvasB, new Set([decodeLevelKey('imgblob_b', 256)]));
      expect(purgeDecodeLevels()).toBe(0);
      // Canvas A unmounts and purges, as CanvasSurface does.
      setDrawnDecodeLevels(canvasA, null);
      expect(purgeDecodeLevels()).toBe(1);
      expect(peekDecodeLevel('imgblob_b', 256)?.url).toBe(otherCanvas!.url);
    });
  });

  it('evicts under the budget, revoking as it goes', async () => {
    // 24 MB of budget; a 2048 level is 2048² × 4 = 16 MB, so two do not fit.
    installFakes(8192); // a source big enough that a 2048 level is real
    const first = await ensureDecodeLevel('imgblob_a', 2048, PHOTO, 'image/jpeg');
    await ensureDecodeLevel('imgblob_b', 2048, PHOTO, 'image/jpeg');
    expect(peekDecodeLevel('imgblob_a', 2048)).toBeNull();
    expect(peekDecodeLevel('imgblob_b', 2048)).not.toBeNull();
    expect(revoked).toEqual([first!.url]);
  });

  it('never levels an SVG — its markup IS full resolution at every size', async () => {
    expect(await ensureDecodeLevel('imgblob_v', 256, PHOTO, 'image/svg+xml')).toBeNull();
    expect(created).toHaveLength(0);
  });

  it('makes no level for a source already at or under the size asked for', async () => {
    installFakes(200); // a 200 px source, asked for at 256
    expect(await ensureDecodeLevel('imgblob_small', 256, PHOTO, 'image/jpeg')).toBeNull();
    expect(decodeLevelBytes()).toBe(0);
  });

  it('is null where the environment cannot re-encode — the caller keeps the display copy', async () => {
    delete (globalThis as Record<string, unknown>).OffscreenCanvas;
    expect(await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg')).toBeNull();
    delete (globalThis as Record<string, unknown>).createImageBitmap;
    expect(await ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg')).toBeNull();
  });

  it('a source that will not decode is null, not a throw', async () => {
    (globalThis as Record<string, unknown>).createImageBitmap = async () => { throw new Error('bad jpeg'); };
    await expect(ensureDecodeLevel('imgblob_a', 256, PHOTO, 'image/jpeg')).resolves.toBeNull();
  });
});
