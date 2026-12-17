import { readFileSync } from 'fs';
import { join } from 'path';
import { declarationBody, sliceBetween } from './sourceSlice';

// A see-through canvas has no opaque ground and no grid, so a host's own
// canvas under it shows wherever the scene draws nothing: Tessie's stage
// draws the whole tiling beneath the one tile the canvas edits, the two
// sharing one camera (installZoomLimits, cameraMath.test.ts). There is no
// renderer, so the surface's wiring is pinned by its source text. The same
// host hides the page itself while its own canvas draws it (pageHidden).

const SRC = readFileSync(join(__dirname, '..', 'components', 'CanvasSurface.tsx'), 'utf8');

describe('CanvasSurface’s seeThrough prop', () => {
  test('is optional and documented on the props, and off when left out', () => {
    const props = sliceBetween(SRC, '\ninterface CanvasSurfaceProps {', '\n}\n');
    expect(props).toMatch(/\*\/\n {2}seeThrough\?: boolean;\n/);
    const params = sliceBetween(SRC, '\nexport function CanvasSurface({', '}: CanvasSurfaceProps)');
    expect(params).toContain(' seeThrough = false,');
  });

  test('the container’s ground is transparent when see-through, the editor’s grey otherwise', () => {
    const container = sliceBetween(SRC, '      ref={containerRef}\n', '      onPointerDown={onPointerDown}');
    expect(container).toContain("background: seeThrough ? 'transparent' : BG_EDITOR_CANVAS,");
    // The ground is set in that one place.
    expect(SRC.match(/background: BG_EDITOR_CANVAS/g)).toBeNull();
  });

  test('the GL grid is not mounted when see-through', () => {
    const mount = sliceBetween(SRC, '{seeThrough ? null : (', ')}');
    expect(mount).toContain('<GLView');
    expect(mount).toContain('onContextCreate={onContextCreate}');
    // The one GLView on the surface is that one.
    expect(SRC.split('<GLView').length).toBe(2);
  });
});

describe('CanvasSurface’s pageHidden prop', () => {
  test('is optional and documented on the props, and off when left out', () => {
    const props = sliceBetween(SRC, '\ninterface CanvasSurfaceProps {', '\n}\n');
    expect(props).toMatch(/\*\/\n {2}pageHidden\?: boolean;\n/);
    const params = sliceBetween(SRC, '\nexport function CanvasSurface({', '}: CanvasSurfaceProps)');
    expect(params).toContain(' pageHidden = false,');
  });

  test('takes the world layer’s opacity alone, and writes nothing when it is off', () => {
    const world = sliceBetween(SRC, '        ref={worldRef}\n', '      >\n');
    expect(world).toContain('...(pageHidden ? { opacity: 0 } : null),');
    // The one place it is drawn by. The gestures read the ref beside it, to
    // hand the host the previews this hides, and no pick or mount asks.
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code.match(/\bpageHidden\b(?! = false|\?:)/g)).toHaveLength(3);
    expect(code).toContain('const pageHiddenRef = useRef(pageHidden);');
    expect(code).toContain('pageHiddenRef.current = pageHidden;');
  });

  test('leaves what is drawn in screen space showing: the marquee is outside the world layer', () => {
    const layer = SRC.indexOf('        ref={worldRef}\n');
    const axes = SRC.indexOf('<g ref={symmetryAxesRef}');
    expect(layer).toBeGreaterThan(0);
    // The world layer closes before the first screen-space <svg>, and the marquee stands after that.
    expect(SRC.slice(layer, axes)).toContain('\n      </div>\n');
    expect(SRC.indexOf('ref={marqueeRectRef}')).toBeGreaterThan(axes);
  });
});

describe('CanvasSurface’s pickInkOnly prop', () => {
  test('is optional, off when left out, and read by the one walk that picks', () => {
    const props = sliceBetween(SRC, '\ninterface CanvasSurfaceProps {', '\n}\n');
    expect(props).toMatch(/\*\/\n {2}pickInkOnly\?: boolean;\n/);
    expect(sliceBetween(SRC, '\nexport function CanvasSurface({', '}: CanvasSurfaceProps)')).toContain(' pickInkOnly = false,');
    expect(SRC.split('findSelectableAtCell(s,')).toHaveLength(2);
    expect(SRC).toContain('const hitTestAt = (pt: { x: number; y: number }, inkOnly = pickInkOnlyRef.current) => {');
    expect(SRC).toContain('findSelectableAtCell(s, cell.cellX, cell.cellY, { pixelsOnly: inkOnly })');
  });

  test('is a tap\'s and a grab\'s alone: two fingers find the drawing they turn by its box', () => {
    const pair = sliceBetween(SRC, 'const beginTwoPointerGesture = () => {', '\n  };\n');
    expect(pair).toContain('const hitA = hitTestAt(onPage(a), false);');
    expect(pair).toContain('const hitB = hitTestAt(onPage(b), false);');
    // Nothing else asks for the box.
    expect(SRC.match(/hitTestAt\([^;]*, false\)/g)).toHaveLength(2);
  });
});

describe('a surface with no GL grid boots and resizes without one', () => {
  test('the first frame is signalled once, by whichever boot comes first', () => {
    const signal = declarationBody(SRC, 'signalFirstFrame');
    expect(signal).toContain('if (readySignaledRef.current) return;');
    expect(signal).toContain('readySignaledRef.current = true;');
    for (const call of ["openTraceRef.current?.mark('glReady');", 'signalReady();', 'pageIsReady();', 'openTraceRef.current?.report();']) {
      expect(signal).toContain(call);
    }
    // The GL boot signals through it, and nowhere else does.
    expect(sliceBetween(SRC, 'const onContextCreate = useCallback(', '}, [signalFirstFrame]);'))
      .toContain('signalFirstFrame();');
    expect(SRC.match(/\bsignalReady\(\);/g)).toHaveLength(1);
    expect(SRC.match(/\bpageIsReady\(\);/g)).toHaveLength(1);
  });

  test('a see-through surface signals from its first commit and lets any grid go', () => {
    const effect = sliceBetween(SRC, 'useEffect(() => {\n    if (!seeThrough) return;', '}, [seeThrough, signalFirstFrame]);');
    expect(effect).toContain('stopGlResizeRef.current?.();');
    expect(effect).toContain('stopGlResizeRef.current = null;');
    expect(effect).toContain('rendererRef.current = null;');
    expect(effect).toContain('signalFirstFrame();');
  });

  test('every draw of the grid and every stop of its resize watch allows for none', () => {
    // The renderer is null on a see-through surface for its whole life: a
    // draw that assumed one would throw on the first camera move.
    const uses = SRC.match(/rendererRef\.current[^\s=;]*/g) ?? [];
    expect(uses.length).toBeGreaterThan(0);
    for (const use of uses) expect(use).not.toMatch(/^rendererRef\.current(!|\.)/);
    const stops = SRC.match(/stopGlResizeRef\.current(?:\?\.)?\(\)/g) ?? [];
    expect(stops.length).toBeGreaterThan(0);
    for (const stop of stops) expect(stop).toBe('stopGlResizeRef.current?.()');
  });
});
