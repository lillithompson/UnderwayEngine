/**
 * A browser `<img>` that decodes LAZILY, as WebKit's does: the behaviour
 * the image pool (`imagePool.ts`) is built to defend against. Setting a
 * src fires `load` on the next turn (or `error`, or nothing, as the script
 * says), but the frame a draw would paint (`decodedFrame`) and the
 * picture's natural size swap to the new src only once `decode()`
 * resolves: until then a pooled element still holds the frame decoded for
 * the PREVIOUS call. Setting `''` (the pool's teardown) fires nothing.
 *
 * One copy, for the pool's own suite, the SVG rasterizer's
 * (`svgRasterize.test.ts`, which draws through the pool) and an app's
 * measurement drawn through the pool (DrawBots'
 * `web/editor/__tests__/thumbTopLuma.test.ts`), which had each written it
 * out (DrawBots reports c2e70ab3, 93314523).
 */

export interface LazyImage {
  onload: (() => void) | null;
  onerror: (() => void) | null;
  naturalWidth: number;
  naturalHeight: number;
  /** The src whose frame is drawable now: what a draw would paint. */
  decodedFrame: string;
  src: string;
  decode(): Promise<void>;
}

/** What the images do, which a test sets as it goes, and what was made. */
export interface LazyImages {
  /** What setting a src does, read as it is set: `load` fires, `error`
   *  fires, or nothing does. */
  load: 'load' | 'error' | 'never';
  /** Whether `decode()` rejects. */
  decodeFails: boolean;
  /** The natural size a decoded frame has. */
  size: { w: number; h: number };
  /** Every image made, in order. */
  readonly made: LazyImage[];
  /** The constructor, to install as the global `Image`. */
  readonly Image: new () => LazyImage;
  /** Loading and decoding again, at 300 × 300; what was made is kept. */
  reset(): void;
}

export function lazyImages(): LazyImages {
  const made: LazyImage[] = [];

  class FakeImage implements LazyImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 0;
    naturalHeight = 0;
    decodedFrame = '';
    private srcValue = '';
    constructor() {
      made.push(this);
    }
    set src(value: string) {
      this.srcValue = value;
      if (value === '') return;
      if (images.load === 'load') setTimeout(() => this.onload?.(), 0);
      if (images.load === 'error') setTimeout(() => this.onerror?.(), 0);
    }
    get src(): string {
      return this.srcValue;
    }
    decode(): Promise<void> {
      return new Promise((resolve, reject) => setTimeout(() => {
        if (images.decodeFails) {
          reject(new Error('decode failed'));
          return;
        }
        this.decodedFrame = this.srcValue;
        this.naturalWidth = images.size.w;
        this.naturalHeight = images.size.h;
        resolve();
      }, 0));
    }
  }

  const images: LazyImages = {
    load: 'load',
    decodeFails: false,
    size: { w: 300, h: 300 },
    made,
    Image: FakeImage,
    reset() {
      images.load = 'load';
      images.decodeFails = false;
      images.size = { w: 300, h: 300 };
    },
  };
  return images;
}
