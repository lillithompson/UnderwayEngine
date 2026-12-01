import fs from 'fs';
import path from 'path';
import { GRID_GL_CONTEXT_ATTRIBUTES } from '@/engine/gl/compositionRenderer';

// The canvas grid is a WebGL context the size of the screen. Left to
// expo-gl's defaults it asked for 4x multisampling and a depth buffer that
// nothing draws with: turning both off gave back 98 MB of the WebContent
// process in a WKWebView at an iPhone 16 Pro's canvas size, for the same
// picture (DrawBots report 9e276928).

describe('the grid canvas’s context attributes', () => {
  test('no multisampling, no depth and no stencil buffer', () => {
    expect(GRID_GL_CONTEXT_ATTRIBUTES).toEqual({ antialias: false, depth: false, stencil: false });
  });

  test('alpha is left to the default: the grid blends over a transparent canvas', () => {
    expect('alpha' in GRID_GL_CONTEXT_ATTRIBUTES).toBe(false);
    expect('premultipliedAlpha' in GRID_GL_CONTEXT_ATTRIBUTES).toBe(false);
  });

  test('one frozen object, so no caller can change what every surface asks for', () => {
    expect(Object.isFrozen(GRID_GL_CONTEXT_ATTRIBUTES)).toBe(true);
  });
});

describe('the surface hands them to its GLView', () => {
  const SRC = fs.readFileSync(
    path.join(__dirname, '..', 'components', 'CanvasSurface.tsx'), 'utf8',
  );

  test('the GLView spreads the module’s one props object', () => {
    const at = SRC.indexOf('<GLView');
    expect(at).toBeGreaterThan(0);
    const tag = SRC.slice(at, SRC.indexOf('/>', at));
    expect(tag).toContain('onContextCreate={onContextCreate}');
    expect(tag).toContain('{...GRID_GL_VIEW_PROPS}');
    // Only one GLView on the surface.
    expect(SRC.indexOf('<GLView', at + 1)).toBe(-1);
  });

  test('that object is made once, at module level, from the renderer’s attributes', () => {
    // expo-gl's web GLView drops and remakes its context whenever
    // webglContextAttributes is another object than last render's: a literal
    // in the JSX, or one made in the component, would remake the context
    // (and the renderer) on every render of the surface.
    expect(SRC).toContain(
      '\nconst GRID_GL_VIEW_PROPS = { webglContextAttributes: GRID_GL_CONTEXT_ATTRIBUTES };\n',
    );
    expect(SRC).toContain(
      "import { CompositionRenderer, GRID_GL_CONTEXT_ATTRIBUTES } from '@/engine/gl/compositionRenderer';",
    );
    expect(SRC).not.toMatch(/webglContextAttributes=\{/);
  });
});
