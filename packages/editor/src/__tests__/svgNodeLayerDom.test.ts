/**
 * What a shape node puts on the page (`SvgNodeLayer`, components/NodeLayer.tsx),
 * drawn to markup with react-dom's server renderer: node has no layout, so
 * what is asserted is the elements and where each style lands.
 *
 * A shape with nothing in its matrix wrapper but its own svg — no cast ring,
 * no host's marking — is its own paint host: the wrapper carries
 * `data-paint-host` and the look the host wore (its filter, its isolation,
 * a split shape's opacity), and the node is one element shorter. On a page
 * of 3,000 trail nodes that was 19 MB of the WebContent process's 287
 * (DrawBots report 0ed74cc4). A shape that draws a ring before its svg, or
 * carries a host's marking after it, keeps the host as a box filling the
 * wrapper, as every shape had it before.
 *
 * Whichever form a node takes, the previews find its host the one way
 * (`querySelector('[data-paint-host]')` under the node's element), and
 * that is pinned last.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';
import React from 'react';
import type { CompositionState, PathSegment, SVGObject } from '@/engine/types';
import { makeBlankComposition } from '@/editor/blankComposition';
import { buildPlaceSVGObject, commitEntry, createEditorSession } from '../editorSession';
import { drawnLeaf } from '../drawnPose';
import { graphOf } from '../transformGestures';
import { SvgNodeLayer } from '../components/NodeLayer';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

const BLACK = { r: 0, g: 0, b: 0 };
const SHADOW = { dx: 0.5, dy: 0.5, blur: 1, color: BLACK, alpha: 0.5 };

/** A polyline along y = 0 from x = 0, `n` unit segments: a pen's line. */
function polyline(id: string, n: number, extras: Partial<SVGObject> = {}): SVGObject {
  const segments: PathSegment[] = [];
  for (let k = 0; k < n; k++) segments.push({ kind: 'line', start: [k, 0], end: [k + 1, k % 2] });
  return { id, segments, color: BLACK, stroke: { width: 0.25 }, cellX: 0, cellY: 0, cellWidth: n, cellHeight: 1, ...extras };
}

/** A closed square, filled. */
function square(id: string, extras: Partial<SVGObject> = {}): SVGObject {
  const p: [number, number][] = [[0, 0], [2, 0], [2, 2], [0, 2]];
  const segments: PathSegment[] = p.map((start, k) => ({ kind: 'line', start, end: p[(k + 1) % 4] }));
  return {
    id, segments, color: BLACK, stroke: { width: 0.25 }, cellX: 0, cellY: 0, cellWidth: 2, cellHeight: 2,
    fillColor: { r: 200, g: 20, b: 20 }, ...extras,
  };
}

function stateWith(svgs: SVGObject[]): CompositionState {
  let session = createEditorSession(makeBlankComposition('comp_dom'));
  for (const svg of svgs) session = commitEntry(session, buildPlaceSVGObject(svg));
  return session.state;
}

/** The node's markup, as the canvas renders it. */
function markup(svg: SVGObject, children?: React.ReactNode): string {
  const state = stateWith([svg]);
  const drawn = drawnLeaf(graphOf(state), svg.id);
  expect(drawn).toBeTruthy();
  return renderToStaticMarkup(
    React.createElement(SvgNodeLayer, { drawn: drawn!, strokeScale: state.strokeScale, children }),
  );
}

/** Every opening tag, in document order. */
function tags(html: string): string[] {
  return [...html.matchAll(/<([a-zA-Z]+)[\s>/]/g)].map((m) => m[1]);
}

/** The opening tag of the element carrying `attr`. */
function tagWith(html: string, attr: string): string {
  const at = html.indexOf(attr);
  expect(at).toBeGreaterThanOrEqual(0);
  return html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
}

describe('a pen’s line is its own paint host', () => {
  const html = markup(polyline('line', 4));

  it('is the outer box, the matrix wrapper and its svg: three elements and the path', () => {
    expect(tags(html)).toEqual(['div', 'div', 'svg', 'path']);
  });

  it('the matrix wrapper is the host', () => {
    expect(html.match(/data-paint-host/g)).toHaveLength(1);
    const host = tagWith(html, 'data-paint-host');
    expect(host).toContain('transform:matrix(');
    expect(host).toContain('transform-origin:0 0');
    // …and the box the old host filled: the wrapper's own, at its size.
    expect(host).toMatch(/width:[\d.]+px;height:[\d.]+px/);
    // The svg is still the one the previews look for, directly in it.
    expect(html).toContain('<div data-paint-host="" style="');
    expect(html.indexOf('data-paint-host')).toBeLessThan(html.indexOf('data-shape-fill'));
  });

  it('the outer box is still the element the gestures move', () => {
    expect(html.startsWith('<div data-node-id="line" style="position:absolute;')).toBe(true);
    expect(tagWith(html, 'data-node-id')).not.toContain('transform');
  });
});

describe('a filled shape’s cast rides the wrapper it is turned by', () => {
  it('the drop shadow is on the host, which is the wrapper', () => {
    const html = markup(square('sq', { effects: { shadow: SHADOW } }));
    expect(tags(html).slice(0, 3)).toEqual(['div', 'div', 'svg']);
    const host = tagWith(html, 'data-paint-host');
    expect(host).toContain('transform:matrix(');
    expect(host).toContain('filter:drop-shadow(');
    // Not on the outer box: that keeps the border ring alone.
    expect(tagWith(html, 'data-node-id')).not.toContain('drop-shadow');
  });

  it('a painted shape isolates its paint on the wrapper, the canvas between its halves', () => {
    const overlay = { cols: 2, rows: 2, rgba: new Uint8Array(16), blend: 'normal' as const };
    const html = markup(square('painted', { paintOverlay: overlay }));
    const host = tagWith(html, 'data-paint-host');
    expect(host).toContain('transform:matrix(');
    expect(host).toContain('isolation:isolate');
    const fill = html.indexOf('data-shape-fill');
    const canvas = html.indexOf('data-paint-committed');
    const strokes = html.indexOf('data-shape-strokes');
    expect(fill).toBeLessThan(canvas);
    expect(canvas).toBeLessThan(strokes);
  });
});

describe('a shape that draws more than its svg keeps the host as a box in the wrapper', () => {
  it('an unfilled line casting a shadow: the ring, then the host', () => {
    const html = markup(polyline('cast', 4, { effects: { shadow: SHADOW } }));
    expect(tags(html).slice(0, 4)).toEqual(['div', 'div', 'svg', 'path']);
    const host = tagWith(html, 'data-paint-host');
    expect(host).toContain('position:absolute;inset:0');
    expect(host).not.toContain('transform');
    // The ring is drawn, not filtered, so the host casts nothing.
    expect(host).not.toContain('drop-shadow');
    expect(html.indexOf('aria-hidden')).toBeLessThan(html.indexOf('data-paint-host'));
  });

  it('a host’s marking: the host, then the marking, both in the wrapper', () => {
    const html = markup(polyline('marked', 4), React.createElement('i', { 'data-marking': '' }));
    const host = tagWith(html, 'data-paint-host');
    expect(host).toContain('position:absolute;inset:0');
    expect(html.indexOf('data-paint-host')).toBeLessThan(html.indexOf('data-marking'));
    // The wrapper wears the matrix, and holds both.
    expect(tags(html).slice(0, 3)).toEqual(['div', 'div', 'div']);
    expect(html.slice(0, html.indexOf('data-paint-host'))).toContain('transform:matrix(');
  });
});

describe('the previews find the host by its attribute, whichever form the node is in', () => {
  it('never by its place under the node', () => {
    const CANVAS = readFileSync(resolve(__dirname, '..', 'components', 'CanvasSurface.tsx'), 'utf8');
    const queries = CANVAS.split('\n')
      .filter((line) => line.includes('data-paint-host') && !line.trim().startsWith('//'));
    expect(queries.length).toBeGreaterThanOrEqual(5);
    for (const line of queries) expect(line).toContain(".querySelector<HTMLElement>('[data-paint-host]')");
    expect(CANVAS).not.toMatch(/\[data-node-id[^\]]*\]\s*>/);
  });
});
