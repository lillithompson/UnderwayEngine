// A drag on a bar hook's slider previews through the host's `previewSession`
// when it hands one, and through `setSession` when it does not (DrawBots
// report 2bc2e2d3).
//
// DrawBots' shell renders the whole editor on every `setSession`, and a
// drag's moves come faster than frames; its `previewSession` writes the
// session at once and renders the newest once a frame. Its own three
// sliders took it first (report a79a56cc), and the five bar hooks here —
// the Width, Dash, Fill, Shadow, Border, Crop, Corner and Size sliders, the
// sliders dragged most — still put every move through `setSession`. Now a
// move goes through `previewSession` where there is one; the release still
// puts the base back with `setSession` and commits its one entry; and a
// shell that hands none (Sol, CozyJournal) previews through `setSession`
// exactly as before.
//
// There is no renderer here, so the hooks run on the engine's one hook
// runner (editor-ui's hookRunner.test-utils): a slider's handlers are what
// one render of its bar hands back, closing over that render's refs, which
// is all a drag needs. The host is three logging writers over one ref, as
// the shells' are.

jest.mock('react', () => jest.requireActual('@/editor-ui/__tests__/hookRunner.test-utils').fakeReact());

import type {
  BorderModel, FramingModel, ShadowModel, TextStyleModel, TintModel,
} from '@/editor-ui/adapter';
import { runHook } from '@/editor-ui/__tests__/hookRunner.test-utils';
import { DEFAULT_TINT_MODEL } from '@/editor-ui/logic/tint';
import { findItem } from '@/engine/compositionOps';
import type { CompositionState, RGBColor } from '@/engine/types';
import { makeBlankComposition } from '../blankComposition';
import {
  buildPlaceShape, commitEntry, createEditorSession, select, undo,
  type EditorSession, type NewShapeStyle, type SessionEntry,
} from '../editorSession';
import { textStyleToModel } from '../textStyleModel';
import { useDefaultFontCommit } from '../useDefaultFontCommit';
import { useEffectBars } from '../useEffectBars';
import { useFillBar } from '../useFillBar';
import { useImageEdits } from '../useImageEdits';
import { useStrokeBar } from '../useStrokeBar';
import { makeImage, makeScaffoldState, makeText } from './test-utils';

type S = EditorSession;
const INK: RGBColor = { r: 40, g: 40, b: 40 };

/** A shell's three writers over one session ref, each call logged. */
function makeHost(start: S, withPreview: boolean) {
  const sessionRef: { current: S | null } = { current: start };
  const log: string[] = [];
  const setSession = (next: S) => { log.push('set'); sessionRef.current = next; };
  const previewSession = (next: S) => { log.push('preview'); sessionRef.current = next; };
  const applyEntry = (se: SessionEntry | null) => {
    log.push(se ? 'entry' : 'no entry');
    if (se) sessionRef.current = commitEntry(sessionRef.current!, se);
  };
  return {
    log,
    props: {
      sessionRef, setSession, applyEntry,
      ...(withPreview ? { previewSession } : null),
    },
  };
}

type Props = ReturnType<typeof makeHost>['props'];

function rectSession(): { session: S; id: string } {
  const se = buildPlaceShape('rect', { cellX: 4, cellY: 4, cellWidth: 8, cellHeight: 6 }, INK);
  const placed = commitEntry(createEditorSession(makeBlankComposition('c1')), se);
  return { session: select(placed, se.id!), id: se.id! };
}

function imageSession(): { session: S; id: string } {
  const state = makeScaffoldState({ images: [makeImage('img_1')] });
  return { session: select(createEditorSession(state), 'img_1'), id: 'img_1' };
}

function textSession(): { session: S; id: string } {
  const state = makeScaffoldState({ texts: [makeText('txt_1', 'hello')] });
  return { session: select(createEditorSession(state), 'txt_1'), id: 'txt_1' };
}

const strokeBar = (p: Props) => useStrokeBar({
  ...p, noteActiveColor: jest.fn(), newShapeStyle: {} as NewShapeStyle,
  setNewShapeStyle: jest.fn(), setStrokeColorPickerOpen: jest.fn(),
});
const fillBar = (p: Props) => useFillBar({
  ...p, currentColorRef: { current: INK }, noteActiveColor: jest.fn(),
  setNewShapeStyle: jest.fn(), setSvgFillColorPickerOpen: jest.fn(),
});
const effectBars = (p: Props) => useEffectBars({
  ...p, currentColorRef: { current: INK }, noteActiveColor: jest.fn(),
  setShadowColorPickerOpen: jest.fn(), setBorderColorPickerOpen: jest.fn(),
  setFadeColorPickerOpen: jest.fn(), setFadeTarget: jest.fn(),
});
const imageEdits = (p: Props) => useImageEdits(p);

/** One render of a bar hook over the host: what it hands back. */
const render = <R>(bar: (p: Props) => R, p: Props): R => runHook(bar, p).result();
const fontCommit = (p: Props) => useDefaultFontCommit({
  ...p, updateSettings: jest.fn(async () => undefined), fontTouchedRef: { current: false },
  setDefaultFontId: jest.fn(), textStyleBaseRef: { current: null },
});

const stroke = (width: number, dash = 0): BorderModel => ({ width, position: 'center', dash, color: INK });
const shadow = (blur: number): ShadowModel => ({
  dx: 0.5, dy: 0.5, blur, spread: 0, color: { r: 0, g: 0, b: 0 }, opacity: 0.5,
});
const fill = (opacity: number): TintModel => ({ ...DEFAULT_TINT_MODEL, opacity });
const framing = (zoom: number): FramingModel => ({
  mode: 'fill', zoom, margin: 0.875, ratio: 'square', angle: 0, tileScale: 0.46, tileGap: 0.375,
});

/** One slider: the session it starts on, and ONE run of its hook — the
 *  handler a drag moves, `i` the move and `committed` the release. A run is
 *  a render: the refs the drag keeps are that run's. */
interface Slider {
  name: string;
  start: () => { session: S; id: string };
  run: (p: Props, id: string) => (i: number, committed: boolean) => void;
}

const SLIDERS: Slider[] = [
  { name: 'Stroke Width (useStrokeBar.onStroke)', start: rectSession, run: (p) => {
    const { onStroke } = render(strokeBar, p);
    return (i, c) => onStroke(stroke(0.2 + 0.1 * i), c);
  } },
  { name: 'Stroke Dash (useStrokeBar.onStroke)', start: rectSession, run: (p) => {
    const { onStroke } = render(strokeBar, p);
    return (i, c) => onStroke(stroke(0.5, 1 + i), c);
  } },
  { name: 'Stroke Radius (useStrokeBar.onStrokeRadius)', start: rectSession, run: (p) => {
    const { onStrokeRadius } = render(strokeBar, p);
    return (i, c) => onStrokeRadius(0.25 * (i + 1), c);
  } },
  { name: 'Fill opacity (useFillBar.onSvgFill)', start: rectSession, run: (p) => {
    const { onSvgFill } = render(fillBar, p);
    return (i, c) => onSvgFill(fill(0.1 * (i + 1)), c);
  } },
  { name: 'Shadow blur (useEffectBars.onShadow)', start: rectSession, run: (p) => {
    const { onShadow } = render(effectBars, p);
    return (i, c) => onShadow(shadow(0.2 * (i + 1)), c);
  } },
  { name: 'Border width (useEffectBars.onBorder)', start: rectSession, run: (p) => {
    const { onBorder } = render(effectBars, p);
    return (i, c) => onBorder(stroke(0.2 + 0.1 * i), c);
  } },
  { name: 'Shadow hue row (useEffectBars.onShadowColor)', start: rectSession, run: (p) => {
    const { onShadowColor } = render(effectBars, p);
    return (i, c) => onShadowColor({ r: 20 * (i + 1), g: 0, b: 0 }, c);
  } },
  { name: 'Corner radius (useImageEdits.onCornerRadius)', start: imageSession, run: (p) => {
    const { onCornerRadius } = render(imageEdits, p);
    return (i, c) => onCornerRadius(0.25 * (i + 1), c);
  } },
  { name: 'Crop Zoom (useImageEdits.onFraming)', start: imageSession, run: (p) => {
    const { onFraming } = render(imageEdits, p);
    return (i, c) => onFraming(framing(1.1 + 0.1 * i), c);
  } },
  { name: 'Crop pinch (useImageEdits.onCropZoom)', start: imageSession, run: (p, id) => {
    const { onCropZoom } = render(imageEdits, p);
    return (i, c) => onCropZoom(id, 1.1 + 0.1 * i, c);
  } },
  { name: 'Text Size (useDefaultFontCommit.onTextStyle)', start: textSession, run: (p, id) => {
    const { onTextStyle } = render(fontCommit, p);
    const text = findItem(p.sessionRef.current!.state, id);
    if (text?.kind !== 'text') throw new Error('no text');
    const opened: TextStyleModel = textStyleToModel(text.item.style);
    return (i, c) => onTextStyle({ ...opened, size: 3 + i }, c);
  } },
];

/** The edited object as it stands, to compare states by — less its id,
 *  which each placed shape mints afresh. */
const itemOf = (state: CompositionState, id: string) => {
  const item = findItem(state, id)?.item;
  return JSON.stringify(item ? { ...item, id: undefined } : null);
};

/** Run one drag: `moves` moves, then the release, on one run of the hook. */
function drag(slider: Slider, withPreview: boolean, moves = 6) {
  const { session, id } = slider.start();
  const host = makeHost(session, withPreview);
  const ref = host.props.sessionRef;
  const move = slider.run(host.props, id);
  for (let i = 0; i < moves; i += 1) move(i, false);
  const moved = { log: [...host.log], session: ref.current! };
  move(moves - 1, true);
  return { id, start: session, moved, host, end: ref.current! };
}

describe('a bar hook previews a drag through the host’s previewSession', () => {
  it.each(SLIDERS.map((s) => [s.name, s] as const))('%s', (_name, slider) => {
    const { id, start, moved, host, end } = drag(slider, true);
    // Every move a preview, and not one render of the whole shell…
    expect(moved.log).toEqual(Array(6).fill('preview'));
    // …each one written where the next move reads it: the drag shows.
    expect(itemOf(moved.session.state, id)).not.toBe(itemOf(start.state, id));
    // The release: the base put back and the one entry, as before — never
    // a preview after it.
    expect(host.log.slice(6)).toEqual(['set', 'entry']);
    expect(end.undoStack).toHaveLength(start.undoStack.length + 1);
    // It lands where the drag was let go, and one Undo takes it all back.
    expect(itemOf(end.state, id)).toBe(itemOf(moved.session.state, id));
    expect(itemOf(undo(end).state, id)).toBe(itemOf(start.state, id));
  });
});

describe('a host that hands no previewSession previews through setSession, as before', () => {
  it.each(SLIDERS.map((s) => [s.name, s] as const))('%s', (_name, slider) => {
    const withPreview = drag(slider, true);
    const without = drag(slider, false);
    expect(without.moved.log).toEqual(Array(6).fill('set'));
    expect(without.host.log.slice(6)).toEqual(['set', 'entry']);
    // The same drag, the same result: only who renders the moves differs.
    expect(itemOf(without.moved.session.state, without.id))
      .toBe(itemOf(withPreview.moved.session.state, withPreview.id));
    expect(itemOf(without.end.state, without.id)).toBe(itemOf(withPreview.end.state, withPreview.id));
  });
});
