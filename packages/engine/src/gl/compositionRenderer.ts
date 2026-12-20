import { CompositionState } from '../types';
import { compSnapStep } from '../compositionCellMath';
import { createGLEngine, GLEngine } from './context';
import { QUAD_VERT, INFINITE_GRID_FRAG, INFINITE_TRIANGLE_GRID_FRAG } from './shaders';
import { CANVAS_BASE_GREY_GL } from '../colors';

/**
 * What the editor's grid canvas asks WebGL for (expo-gl's GLView passes it
 * to `canvas.getContext` as `webglContextAttributes`). The canvas is the
 * whole screen and draws one quad whose shader smooths its own lines, and
 * nothing in it reads depth or stencil — so no multisampled buffer and no
 * depth or stencil buffer, which the defaults (antialias and depth on) would
 * each keep at the screen's size: in a WKWebView at an iPhone 16 Pro's
 * canvas size they were 98 MB of the WebContent process, for the same
 * picture (DrawBots report 9e276928). `alpha` stays at its default: the
 * grid blends over a transparent canvas, and an opaque one draws another
 * picture.
 *
 * One object for the life of the page: expo-gl's web GLView compares the
 * prop by identity on every update and, when it differs, drops its context
 * and makes it again (and calls `onContextCreate` again). An object literal
 * in the JSX would do that on every render of the surface.
 */
export const GRID_GL_CONTEXT_ATTRIBUTES: Readonly<WebGLContextAttributes> = Object.freeze({
  antialias: false,
  depth: false,
  stencil: false,
});

/** Where the grid program's inputs live, read once after it links. */
interface GridLocations {
  a_position: number;
  a_uv: number;
  u_cellCount: WebGLUniformLocation | null;
  u_offset: WebGLUniformLocation | null;
  u_zoom: WebGLUniformLocation | null;
  u_aspect: WebGLUniformLocation | null;
  u_resolution: WebGLUniformLocation | null;
  u_gridIntensity: WebGLUniformLocation | null;
}

export class CompositionRenderer {
  private engine: GLEngine;
  private gridProgram: WebGLProgram;
  private quadBuffer: WebGLBuffer;
  /** A location never changes once its program links, and in WebKit asking
   *  for one is a synchronous call to the GPU process, where setting a
   *  value is not — so render() only sets (DrawBots report c3ae525d). They
   *  belong to this context: a lost context is restored by expo-gl calling
   *  `onContextCreate` again, which builds a new renderer and reads them
   *  anew. */
  private gridLoc: GridLocations;
  /** The grid of triangles' program and its locations (`GridKind`). Linked
   *  the first time a page of triangles is drawn, so a page of squares, which
   *  is every page of most formats, never compiles or holds it. */
  private triangleProgram: WebGLProgram | null = null;
  private triangleLoc: GridLocations | null = null;

  constructor(gl: WebGLRenderingContext) {
    this.engine = createGLEngine(gl);
    const grid = this.linkGrid(INFINITE_GRID_FRAG);
    this.gridProgram = grid.program;
    this.gridLoc = grid.loc;
    this.quadBuffer = this.engine.createQuadBuffer();
  }

  /** One grid program, and where its inputs live, read once now that it has
   *  linked. */
  private linkGrid(frag: string): { program: WebGLProgram; loc: GridLocations } {
    const gl = this.engine.gl;
    const { compileShader, linkProgram } = this.engine;

    const quadVert = compileShader(gl.VERTEX_SHADER, QUAD_VERT);
    const gridFrag = compileShader(gl.FRAGMENT_SHADER, frag);
    const prog = linkProgram(quadVert, gridFrag);

    gl.detachShader(prog, quadVert);
    gl.detachShader(prog, gridFrag);
    gl.deleteShader(quadVert);
    gl.deleteShader(gridFrag);

    return {
      program: prog,
      loc: {
        a_position: gl.getAttribLocation(prog, 'a_position'),
        a_uv: gl.getAttribLocation(prog, 'a_uv'),
        u_cellCount: gl.getUniformLocation(prog, 'u_cellCount'),
        u_offset: gl.getUniformLocation(prog, 'u_offset'),
        u_zoom: gl.getUniformLocation(prog, 'u_zoom'),
        u_aspect: gl.getUniformLocation(prog, 'u_aspect'),
        u_resolution: gl.getUniformLocation(prog, 'u_resolution'),
        u_gridIntensity: gl.getUniformLocation(prog, 'u_gridIntensity'),
      },
    };
  }

  render(state: CompositionState, onPostRender?: (gl: WebGLRenderingContext) => void): void {
    const gl = this.engine.gl;
    const { viewport, camera, gridLevel, gridKind, gridIntensity } = state;

    const bufW = gl.drawingBufferWidth;
    const bufH = gl.drawingBufferHeight;
    gl.viewport(0, 0, bufW, bufH);
    gl.clearColor(...CANVAS_BASE_GREY_GL, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const aspect = bufW / (bufH || 1);
    const offsetU = camera.offsetX / (viewport.width || 1);
    const offsetV = camera.offsetY / (viewport.width || 1);

    this.drawGrid(offsetU, offsetV, camera.zoom, aspect, bufW, bufH, 32 / compSnapStep(gridLevel), gridIntensity, gridKind === 'triangles');

    gl.flush();
    onPostRender?.(gl);
    (gl as any).endFrameEXP?.();
  }

  private drawGrid(
    offsetU: number,
    offsetV: number,
    zoom: number,
    aspect: number,
    viewportW: number,
    viewportH: number,
    cellCount: number,
    gridIntensity: number,
    triangles: boolean,
  ): void {
    const gl = this.engine.gl;
    let program = this.gridProgram;
    let loc = this.gridLoc;
    if (triangles) {
      if (!this.triangleProgram || !this.triangleLoc) {
        const linked = this.linkGrid(INFINITE_TRIANGLE_GRID_FRAG);
        this.triangleProgram = linked.program;
        this.triangleLoc = linked.loc;
      }
      program = this.triangleProgram;
      loc = this.triangleLoc;
    }
    gl.useProgram(program);

    this.bindQuad(loc);

    gl.uniform1f(loc.u_cellCount, cellCount);
    gl.uniform2f(loc.u_offset, offsetU, offsetV);
    gl.uniform1f(loc.u_zoom, zoom);
    gl.uniform1f(loc.u_aspect, aspect);
    gl.uniform2f(loc.u_resolution, viewportW, viewportH);
    gl.uniform1f(loc.u_gridIntensity, gridIntensity);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose(): void {
    const gl = this.engine.gl;
    gl.deleteProgram(this.gridProgram);
    if (this.triangleProgram) gl.deleteProgram(this.triangleProgram);
    gl.deleteBuffer(this.quadBuffer);
  }

  private bindQuad({ a_position, a_uv }: GridLocations): void {
    const gl = this.engine.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);

    gl.enableVertexAttribArray(a_position);
    gl.vertexAttribPointer(a_position, 2, gl.FLOAT, false, 16, 0);

    gl.enableVertexAttribArray(a_uv);
    gl.vertexAttribPointer(a_uv, 2, gl.FLOAT, false, 16, 8);
  }
}
