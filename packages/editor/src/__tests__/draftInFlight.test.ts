import { pickCenter } from '@/engine/compositionArcMath';
import type { SVGSubtype } from '@/engine/svgStroke';
import type { PathSegment, RGBColor } from '@/engine/types';
import type { GestureHooks } from '../components/canvasHooks';
import { relayDraft } from '../draftInFlight';
import {
  DEFAULT_NEW_SHAPE_STYLE, arcShapeSegments, lineShapeGeometry, newShapeDraftFill,
  newShapeDraftWidthCells, polygonShapeSegments, type DraftFill, type NewShapeStyle,
} from '../editorSession';

// The DRAFT IN FLIGHT (`GestureHooks.previewDraft`, draftInFlight.ts): what
// a host is handed while a freehand stroke, a line, an arc or a polygon is
// being drawn, and the one null that ends it. The relay is pure and tested
// here.

type Call = Parameters<NonNullable<GestureHooks['previewDraft']>>;

/** A host that records every call, and the hook getter the surface reads. */
function host() {
  const calls: Call[] = [];
  const previewDraft: NonNullable<GestureHooks['previewDraft']> = (...args) => { calls.push(args); };
  return { calls, previewDraft };
}

const INK: RGBColor = { r: 20, g: 30, b: 40 };
const STROKE = 'rgb(20, 30, 40)';
const STROKE_SCALE = 1.3;

/** The remembered style the commit dresses with: an authored width. */
const AUTHORED: NewShapeStyle = { ...DEFAULT_NEW_SHAPE_STYLE, strokeWidth: 0.75 };
/** …and a fill-only one, which commits a closed shape at width 0. */
const FILL_ONLY: NewShapeStyle = { ...DEFAULT_NEW_SHAPE_STYLE, filled: true, outlined: false };

/** The width the surface asks for: the commit's, as CanvasSurface asks it. */
const widthFor = (style: NewShapeStyle) =>
  jest.fn((subtype: SVGSubtype) => newShapeDraftWidthCells(style, subtype, STROKE_SCALE));

/** A freehand stroke's segments, built from its samples as the surface builds them. */
function freehand(points: readonly [number, number][]): PathSegment[] {
  const segs: PathSegment[] = [];
  for (let i = 1; i < points.length; i++) {
    segs.push({ kind: 'line', start: points[i - 1], end: points[i] });
  }
  return segs;
}

const STROKE_SEGS = freehand([[1, 1], [2, 1.5], [3.5, 3]]);
const NULL_CALL: Call = [null, '', 0, null];

describe('relayDraft: the draft in flight handed to a host', () => {
  test('a freehand stroke goes over with its world segments, its ink, the commit’s width and no fill', () => {
    const h = host();
    const widthCells = widthFor(AUTHORED);
    const relay = relayDraft(() => h.previewDraft, widthCells);
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    expect(h.calls).toEqual([[STROKE_SEGS, STROKE, 0.75, null]]);
    // The surface's own array, lent for the call and never copied: the
    // relay allocates nothing per pointer move.
    expect(h.calls[0][0]).toBe(STROKE_SEGS);
    expect(widthCells).toHaveBeenCalledWith('stroke');
  });

  test('a line, an arc and a polygon go over the same way, each at its own commit width', () => {
    const start: [number, number] = [0, 0];
    const end: [number, number] = [4, 4];
    const line = lineShapeGeometry(start, end, 'line', 0).segments;
    const arc = arcShapeSegments(start, end, pickCenter(0, 0, 4, 4), 'arc');
    const polygon = polygonShapeSegments(start, end, 6);
    // The drafts are what the tools draw: a straight piece, a curve, and
    // a closed six-sided ring.
    expect(line.map((s) => s.kind)).toEqual(['line']);
    expect(arc.some((s) => s.kind === 'arc')).toBe(true);
    expect(polygon).toHaveLength(6);

    const h = host();
    const relay = relayDraft(() => h.previewDraft, widthFor(AUTHORED));
    relay.show(line, STROKE, 'line', null);
    relay.show(arc, STROKE, 'arc', null);
    relay.show(polygon, STROKE, 'polygon', newShapeDraftFill(AUTHORED, 'polygon', INK));
    expect(h.calls).toEqual([
      [line, STROKE, 0.75, null],
      [arc, STROKE, 0.75, null],
      [polygon, STROKE, 0.75, null],
    ]);

    // A fill-only polygon lands with no outline and its fill: the host is
    // told both, so it can draw a shape whose line is 0 wide.
    const filled = host();
    const fill = newShapeDraftFill(FILL_ONLY, 'polygon', INK);
    expect(fill).toEqual({ color: INK, opacity: 1 });
    relayDraft(() => filled.previewDraft, widthFor(FILL_ONLY)).show(polygon, STROKE, 'polygon', fill);
    expect(filled.calls).toEqual([[polygon, STROKE, 0, fill]]);
  });

  test('every move hands the draft over again, and the end is one null', () => {
    const h = host();
    const relay = relayDraft(() => h.previewDraft, widthFor(AUTHORED));
    const longer = freehand([[1, 1], [2, 1.5], [3.5, 3], [5, 3]]);
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    relay.show(longer, STROKE, 'stroke', null);
    relay.end();
    // The surface clears more than once on some endings (a release clears,
    // then a heal finds nothing): the host still hears one end.
    relay.end();
    expect(h.calls).toEqual([
      [STROKE_SEGS, STROKE, 0.75, null],
      [longer, STROKE, 0.75, null],
      NULL_CALL,
    ]);
  });

  test('there is no last call with the final segments: the draft ends on what was last shown', () => {
    const h = host();
    const relay = relayDraft(() => h.previewDraft, widthFor(AUTHORED));
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    relay.end();
    expect(h.calls.map((c) => c[0])).toEqual([STROKE_SEGS, null]);
  });

  test('an end with no draft shown says nothing: a tap is not a draft', () => {
    const h = host();
    const relay = relayDraft(() => h.previewDraft, widthFor(AUTHORED));
    relay.end();
    expect(h.calls).toEqual([]);
  });

  test('empty segments are no draft: they end a live one and start nothing', () => {
    // A stroke past the slop whose second sample has not landed yet, and a
    // shape dragged back onto its own start, both have nothing to show.
    const h = host();
    const relay = relayDraft(() => h.previewDraft, widthFor(AUTHORED));
    relay.show([], STROKE, 'stroke', null);
    expect(h.calls).toEqual([]);
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    relay.show([], STROKE, 'stroke', null);
    relay.show([], STROKE, 'stroke', null);
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    relay.end();
    expect(h.calls).toEqual([
      [STROKE_SEGS, STROKE, 0.75, null],
      NULL_CALL,
      [STROKE_SEGS, STROKE, 0.75, null],
      NULL_CALL,
    ]);
  });

  test('with no hook set it costs nothing: the width is never worked out', () => {
    const widthCells = widthFor(AUTHORED);
    const relay = relayDraft(() => undefined, widthCells);
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    relay.show([], STROKE, 'stroke', null);
    relay.end();
    expect(widthCells).not.toHaveBeenCalled();
  });

  test('the hook is read at every call, so the host’s current hooks are the ones called', () => {
    // A shell hands the surface new hooks on a render: the draft and its
    // end go to whichever is current.
    const a = host();
    const b = host();
    let current: GestureHooks['previewDraft'] = a.previewDraft;
    const relay = relayDraft(() => current, widthFor(AUTHORED));
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    current = b.previewDraft;
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    relay.end();
    expect(a.calls).toEqual([[STROKE_SEGS, STROKE, 0.75, null]]);
    expect(b.calls).toEqual([[STROKE_SEGS, STROKE, 0.75, null], NULL_CALL]);
  });

  test('a host that lets go mid-draft leaves no stray end for the next one', () => {
    const a = host();
    const b = host();
    let current: GestureHooks['previewDraft'] = a.previewDraft;
    const relay = relayDraft(() => current, widthFor(AUTHORED));
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    current = undefined;
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    current = b.previewDraft;
    relay.end();
    // B never saw this draft, so it is not told it ended…
    expect(b.calls).toEqual([]);
    // …and its own next draft starts and ends as any other.
    relay.show(STROKE_SEGS, STROKE, 'stroke', null);
    relay.end();
    expect(b.calls).toEqual([[STROKE_SEGS, STROKE, 0.75, null], NULL_CALL]);
    expect(a.calls).toEqual([[STROKE_SEGS, STROKE, 0.75, null]]);
  });

  test('the hook’s type is the seam’s: world segments or null, ink, width, fill', () => {
    // Compiled, not run: a host fills the member with these four, so
    // narrowing or reordering them fails this file's typecheck.
    const seen: string[] = [];
    const hooks: GestureHooks = {
      previewDraft: (segments, stroke, width, fill) => {
        if (segments === null) { seen.push('end'); return; }
        const first: PathSegment = segments[0];
        const f: DraftFill | null = fill;
        seen.push(`${first.kind} ${stroke} ${width} ${f ? f.opacity : 'none'}`);
      },
    };
    hooks.previewDraft!(STROKE_SEGS, STROKE, 0.5, null);
    hooks.previewDraft!(null, '', 0, null);
    expect(seen).toEqual([`line ${STROKE} 0.5 none`, 'end']);
  });
});
