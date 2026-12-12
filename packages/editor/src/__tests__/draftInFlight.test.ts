import fs from 'fs';
import path from 'path';
import { pickCenter } from '@/engine/compositionArcMath';
import type { SVGSubtype } from '@/engine/svgStroke';
import type { PathSegment, RGBColor } from '@/engine/types';
import type { GestureHooks } from '../components/canvasHooks';
import { relayDraft } from '../draftInFlight';
import {
  DEFAULT_NEW_SHAPE_STYLE, arcShapeSegments, lineShapeGeometry, newShapeDraftFill,
  newShapeDraftWidthCells, polygonShapeSegments, type DraftFill, type NewShapeStyle,
} from '../editorSession';
import { sliceBetween } from './sourceSlice';

// The DRAFT IN FLIGHT (`GestureHooks.previewDraft`, draftInFlight.ts): what
// a host is handed while a freehand stroke, a line, an arc or a polygon is
// being drawn, and the one null that ends it. The relay is pure and tested
// here; the canvas's half (which drafts show it, which clears end it) has
// no renderer to run in, so it is pinned at the source below.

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

// The SURFACE's half. Its drafts are the only callers, and no app's suite
// fails when a call goes (an app's host is the one that would notice, on a
// screen), so the wiring is pinned here: which previews show it, which
// clears end it, and that every way a draft ends reaches one of them.
describe('the surface’s wiring of previewDraft', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'components', 'CanvasSurface.tsx'), 'utf8');
  const HOOKS = fs.readFileSync(path.join(__dirname, '..', 'components', 'canvasHooks.ts'), 'utf8');
  // Counted over the code alone: a comment naming a call would count.
  const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
  const fn = (name: string) => sliceBetween(SRC, `const ${name} = (`, '\n  };');

  test('the seam declares the member beside previewSelectionEntry, with its exact type', () => {
    const member = sliceBetween(HOOKS, 'previewSelectionEntry?: (', 'beforePick?:');
    expect(member).toContain(
      'previewDraft?: (\n'
      + '    segments: ReadonlyArray<PathSegment> | null, stroke: string, width: number, fill: DraftFill | null,\n'
      + '  ) => void;',
    );
  });

  test('the freehand draft hands the host the segments it hands the Symmetry preview', () => {
    const draw = fn('updateDrawPreview');
    const mirrors = draw.indexOf('updateDraftMirrors(segs, stroke, widthPx);');
    const relay = draw.indexOf("draftRelay().show(segs, stroke, 'stroke', null);");
    expect(mirrors).toBeGreaterThan(0);
    expect(relay).toBeGreaterThan(mirrors);
  });

  test('the line, arc and polygon draft does the same, with the subtype the commit is dressed by', () => {
    // updateShapePreview is the one preview of all three shape tools (the
    // polygon slider's circle stops included).
    const shape = fn('updateShapePreview');
    expect(shape).toContain("g.tool === 'line'");
    expect(shape).toContain("g.tool === 'polygon'");
    expect(shape).toContain('arcShapeSegments(g.start, g.end, g.center ?? g.start, propsRef.current.arcToolMode)');
    const mirrors = shape.indexOf('updateDraftMirrors(segments, stroke, widthPx, fill);');
    const relay = shape.indexOf('draftRelay().show(segments, stroke, shapeDraftSubtype(g), fill);');
    expect(mirrors).toBeGreaterThan(0);
    expect(relay).toBeGreaterThan(mirrors);
  });

  test('both clears end it, and nothing else shows or ends it', () => {
    expect(fn('clearDrawPreview')).toContain('draftRelay().end();');
    expect(fn('clearShapePreview')).toContain('draftRelay().end();');
    expect(CODE.match(/draftRelay\(\)\.show\(/g)).toHaveLength(2);
    expect(CODE.match(/draftRelay\(\)\.end\(\)/g)).toHaveLength(2);
    // The hook is named once in the code: the getter the relay reads.
    expect(CODE.match(/previewDraft/g)).toHaveLength(1);
  });

  test('the relay is made once, reads the hook through propsRef, and asks the commit’s width', () => {
    expect(SRC).toContain('const draftRelay = (): DraftRelay => (draftRelayRef.current ??= relayDraft(');
    expect(SRC).toContain('() => propsRef.current.gestures?.previewDraft,');
    expect(SRC).toContain(
      '(subtype) => newShapeDraftWidthCells(\n'
      + '      propsRef.current.newShapeStyle ?? DEFAULT_NEW_SHAPE_STYLE, subtype, stateRef.current.strokeScale,',
    );
  });

  test('a release and a pointercancel clear the draft before anything else', () => {
    // The finger-up's own cases: the clear comes before the cancel's early
    // return, so both a commit and a cancel end the host's draft.
    expect(SRC).toContain(
      "case 'draw': {\n        gestureRef.current = { mode: 'idle' };\n        clearDrawPreview();\n        if (cancelled) return;",
    );
    expect(SRC).toContain(
      "case 'shape': {\n        gestureRef.current = { mode: 'idle' };\n        clearShapePreview();\n        if (cancelled) return;",
    );
  });

  test('a second finger clears it: the pair is a pinch now', () => {
    const takeover = fn('beginTwoPointerGesture');
    expect(takeover).toContain("if (g.mode === 'draw') clearDrawPreview();");
    expect(takeover).toContain("if (g.mode === 'shape') clearShapePreview();");
  });

  test('a lost pointer clears it, a shape draft as well as a stroke', () => {
    // The stale-pointer heal and a page sent to the background both drop
    // the gesture through dropGestureLeftovers, which knew the stroke and
    // not the shape until the host had a view of it.
    const leftovers = sliceBetween(SRC, 'const dropGestureLeftovers = (g: Gesture) => {', '\n  };');
    expect(leftovers).toContain("else if (g.mode === 'draw') clearDrawPreview();");
    expect(leftovers).toContain("else if (g.mode === 'shape') clearShapePreview();");
    expect(fn('cancelStaleGesture')).toContain('dropGestureLeftovers(g);');
  });

  test('a shape dragged back onto its start clears it, and an unmount ends it', () => {
    const degenerate = sliceBetween(
      fn('advanceShapeDrag'), 'if (end.cellX === sx && end.cellY === sy) {', 'return;',
    );
    expect(degenerate).toContain('clearShapePreview();');
    expect(SRC).toContain('useEffect(() => () => draftRelayRef.current?.end(), []);');
  });
});
