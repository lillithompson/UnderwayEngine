import fs from 'fs';
import path from 'path';
import { CompositionRenderer } from '../gl/compositionRenderer';
import type { CompositionState } from '../types';

// The grid's renderer looked up its uniforms and attributes by name on
// every render. A location never changes once its program links, and in
// WebKit a lookup is a synchronous call to the GPU process where setting a
// value is not: a pan paid nine round trips a frame (DrawBots report
// c3ae525d). They are read once, when the program links.

type Call = { name: string; args: unknown[] };

/** A WebGL context that answers what the renderer asks and records it. */
function fakeGl() {
  const calls: Call[] = [];
  const attribs: Record<string, number> = { a_position: 0, a_uv: 1 };
  const answers: Record<string, (...args: any[]) => unknown> = {
    createShader: () => ({ shader: true }),
    createProgram: () => ({ program: true }),
    createBuffer: () => ({ buffer: true }),
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getAttribLocation: (_p: unknown, name: string) => attribs[name] ?? -1,
    getUniformLocation: (_p: unknown, name: string) => ({ uniform: name }),
  };
  const gl = new Proxy({ drawingBufferWidth: 1206, drawingBufferHeight: 2622 } as Record<string, unknown>, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (/^[A-Z_0-9]+$/.test(prop)) return prop; // a GLenum, by its name
      return (...args: unknown[]) => {
        calls.push({ name: prop, args });
        return answers[prop]?.(...args);
      };
    },
  });
  return { gl: gl as unknown as WebGLRenderingContext, calls };
}

const stateAt = (zoom: number, offsetX: number): CompositionState => ({
  viewport: { width: 402, height: 874 },
  camera: { offsetX, offsetY: 0, zoom },
  gridLevel: 2,
  gridIntensity: 0.5,
} as unknown as CompositionState);

const trianglesAt = (zoom: number, offsetX: number): CompositionState =>
  ({ ...stateAt(zoom, offsetX), gridKind: 'triangles' } as CompositionState);

const named = (calls: Call[], name: string) => calls.filter((c) => c.name === name);

describe('the grid renderer’s locations', () => {
  test('are looked up once, when the program links, and never on a render', () => {
    const { gl, calls } = fakeGl();
    const renderer = new CompositionRenderer(gl);
    const uniforms = named(calls, 'getUniformLocation').map((c) => c.args[1]);
    const attributes = named(calls, 'getAttribLocation').map((c) => c.args[1]);
    expect(uniforms.sort()).toEqual(
      ['u_aspect', 'u_cellCount', 'u_gridIntensity', 'u_offset', 'u_resolution', 'u_zoom'],
    );
    expect(attributes.sort()).toEqual(['a_position', 'a_uv']);
    // …and after the program has linked.
    const linked = calls.findIndex((c) => c.name === 'linkProgram');
    const firstLookup = calls.findIndex((c) => c.name === 'getUniformLocation' || c.name === 'getAttribLocation');
    expect(firstLookup).toBeGreaterThan(linked);

    calls.length = 0;
    for (let i = 0; i < 5; i++) renderer.render(stateAt(1 + i * 0.25, i * 10));
    expect(named(calls, 'getUniformLocation')).toHaveLength(0);
    expect(named(calls, 'getAttribLocation')).toHaveLength(0);
    expect(named(calls, 'drawArrays')).toHaveLength(5);
  });

  test('a render sets each uniform at the location read for it, to this frame’s value', () => {
    const { gl, calls } = fakeGl();
    const renderer = new CompositionRenderer(gl);
    calls.length = 0;
    renderer.render(stateAt(2, 40.2));
    const set = (uniform: string) => [...named(calls, 'uniform1f'), ...named(calls, 'uniform2f')]
      .filter((c) => (c.args[0] as { uniform: string }).uniform === uniform)
      .map((c) => c.args.slice(1));
    expect(set('u_zoom')).toEqual([[2]]);
    expect(set('u_offset')).toEqual([[40.2 / 402, 0]]);
    expect(set('u_cellCount')).toEqual([[32 / 4]]);
    expect(set('u_aspect')).toEqual([[1206 / 2622]]);
    expect(set('u_resolution')).toEqual([[1206, 2622]]);
    expect(set('u_gridIntensity')).toEqual([[0.5]]);
    // No uniform the shader does not declare (u_bgColor was set every
    // render, to a location that was always null).
    expect(named(calls, 'uniform3f')).toHaveLength(0);
  });

  test('the quad is bound at the attribute locations read for it', () => {
    const { gl, calls } = fakeGl();
    const renderer = new CompositionRenderer(gl);
    calls.length = 0;
    renderer.render(stateAt(1, 0));
    expect(named(calls, 'enableVertexAttribArray').map((c) => c.args[0])).toEqual([0, 1]);
    expect(named(calls, 'vertexAttribPointer').map((c) => [c.args[0], c.args[5]])).toEqual([[0, 0], [1, 8]]);
  });

  test('a new context is a new renderer, which reads its own', () => {
    // expo-gl restores a lost context by calling onContextCreate again,
    // where the surface builds a new renderer: nothing carries over.
    const a = fakeGl();
    const b = fakeGl();
    new CompositionRenderer(a.gl);
    new CompositionRenderer(b.gl);
    expect(named(b.calls, 'getUniformLocation')).toHaveLength(6);
  });

  test('render() and the draw it makes name no location lookup (source pin)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'gl', 'compositionRenderer.ts'), 'utf8');
    const ctor = src.indexOf('constructor(');
    const render = src.indexOf('  render(');
    expect(ctor).toBeGreaterThan(0);
    expect(render).toBeGreaterThan(ctor);
    const afterCtor = src.slice(render);
    expect(afterCtor).not.toContain('getUniformLocation');
    expect(afterCtor).not.toContain('getAttribLocation');
  });
});

describe('a grid of triangles', () => {
  const UNIFORMS = ['u_aspect', 'u_cellCount', 'u_gridIntensity', 'u_offset', 'u_resolution', 'u_zoom'];

  test('a page of squares never links its program', () => {
    const { gl, calls } = fakeGl();
    const renderer = new CompositionRenderer(gl);
    for (let i = 0; i < 3; i++) renderer.render(stateAt(1, i));
    expect(named(calls, 'linkProgram')).toHaveLength(1);
    expect(named(calls, 'shaderSource').map((c) => c.args[1])).not.toContainEqual(expect.stringContaining('vec3 across'));
  });

  test('its program is linked the first time it is drawn, its locations read once then', () => {
    const { gl, calls } = fakeGl();
    const renderer = new CompositionRenderer(gl);
    calls.length = 0;
    renderer.render(trianglesAt(1, 0));
    expect(named(calls, 'linkProgram')).toHaveLength(1);
    expect(named(calls, 'shaderSource').map((c) => c.args[1])).toContainEqual(expect.stringContaining('vec3 across'));
    expect(named(calls, 'getUniformLocation').map((c) => c.args[1]).sort()).toEqual(UNIFORMS);
    expect(named(calls, 'drawArrays')).toHaveLength(1);

    calls.length = 0;
    for (let i = 0; i < 4; i++) renderer.render(trianglesAt(1 + i * 0.25, i * 10));
    expect(named(calls, 'linkProgram')).toHaveLength(0);
    expect(named(calls, 'getUniformLocation')).toHaveLength(0);
    expect(named(calls, 'getAttribLocation')).toHaveLength(0);
    expect(named(calls, 'drawArrays')).toHaveLength(4);
  });

  test('a page turned back to squares draws with the squares’ program again', () => {
    const { gl, calls } = fakeGl();
    const renderer = new CompositionRenderer(gl);
    renderer.render(trianglesAt(1, 0));
    calls.length = 0;
    renderer.render(stateAt(1, 0));
    renderer.render(trianglesAt(1, 0));
    const used = named(calls, 'useProgram').map((c) => c.args[0]);
    expect(used).toHaveLength(2);
    expect(named(calls, 'linkProgram')).toHaveLength(0);
  });

  test('both programs go when the renderer does', () => {
    const { gl, calls } = fakeGl();
    const renderer = new CompositionRenderer(gl);
    renderer.render(trianglesAt(1, 0));
    calls.length = 0;
    renderer.dispose();
    expect(named(calls, 'deleteProgram')).toHaveLength(2);
  });
});
