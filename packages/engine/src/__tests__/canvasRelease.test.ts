import { readFileSync } from 'fs';
import { resolve } from 'path';
import { releaseCanvas } from '../canvasRelease';

// Zeroing a canvas so the browser frees its backing store at once is
// written in one place (report b85b5992: it had been written inline
// wherever it was needed, two lines a site, free to drift). The scan for
// a site that writes it by hand runs from the app, over its own trees and
// these packages (DrawBots' web/editor/__tests__/canvasRelease.test.ts,
// through its one source walk).

describe('releaseCanvas', () => {
  it('sizes the canvas to 0 × 0, both sides', () => {
    const canvas = { width: 804, height: 1748 };
    releaseCanvas(canvas);
    expect(canvas).toEqual({ width: 0, height: 0 });
  });

  it('leaves the element to be sized again by its next caller', () => {
    const canvas = { width: 8, height: 2 };
    releaseCanvas(canvas);
    canvas.width = 16;
    canvas.height = 4;
    expect(canvas).toEqual({ width: 16, height: 4 });
  });

  it('is what the rasteriser releases its pooled canvas with', () => {
    const src = readFileSync(resolve(__dirname, '../svgRasterize.ts'), 'utf8');
    expect(src).toContain("import { releaseCanvas } from './canvasRelease';");
    expect(src).toContain('releaseCanvas(canvas);');
    expect(src).not.toMatch(/canvas\.(width|height)\s*=\s*0\s*;/);
  });
});
