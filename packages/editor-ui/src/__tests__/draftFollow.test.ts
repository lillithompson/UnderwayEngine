jest.mock('react', () => jest.requireActual('./hookRunner.test-utils').fakeReact());

import { readFileSync } from 'fs';
import { resolve } from 'path';
import { useState } from 'react';
import type { BorderModel, OpacityModel, TintModel } from '../adapter';
import { followDraft, followedSig } from '../logic/draftFollow';
import { DEFAULT_TINT_MODEL } from '../logic/tint';
import { useFollowDraft } from '../components/useFollowDraft';
import { runHook } from './hookRunner.test-utils';

// A drafted page follows its object (DrawBots report bb01ecb3): drag an
// object's Opacity slider to 38%, let go, Undo — the object went back to
// 100% and the slider went on reading 38%, because the page's draft was
// seeded when the page opened and nothing after that reached it. Every
// drafted page had the same shape (the effects, Border, Stroke, the
// pattern's line, Text, Fill).
//
// The hook runs on the engine's one hook runner (hookRunner.test-utils),
// inside a page that holds its draft in a state as the panel does: a
// follow sets that state, and the runner renders again for it before the
// page is read.

const INK = { r: 40, g: 40, b: 40 };
const RED = { r: 200, g: 0, b: 0 };
const stroke = (width: number, dash = 0, color = INK): BorderModel => ({
  width, position: 'center', dash, color,
});
const KEEP_COLOR = ['color'] as const;
const KEEP_OPACITY = ['fade', 'fadeColor', 'fadeInk'] as const;

describe('followDraft', () => {
  it('takes the object’s value where it differs — the Undo the report is about', () => {
    const draft: OpacityModel = { opacity: 0.38, fade: 0, fadeColor: INK };
    const object: OpacityModel = { opacity: 1, fade: 0, fadeColor: INK };
    expect(followDraft(draft, object, KEEP_OPACITY)).toEqual({ opacity: 1, fade: 0, fadeColor: INK });
  });

  it('keeps what the page keeps: the Opacity page’s Fade is relative, the object has none', () => {
    // The host spends a fade into the colours and always reports 0; the
    // page's 0.6 is how far from the colours it OPENED on, and stays.
    const draft: OpacityModel = { opacity: 0.38, fade: 0.6, fadeColor: RED, fadeInk: RED };
    const object: OpacityModel = { opacity: 1, fade: 0, fadeColor: INK, fadeInk: INK };
    expect(followDraft(draft, object, KEEP_OPACITY))
      .toEqual({ opacity: 1, fade: 0.6, fadeColor: RED, fadeInk: RED });
  });

  it('is the SAME draft when nothing followed differs, so setting it renders nothing', () => {
    // The echo of the page's own release, and a change to a kept field alone.
    const draft = stroke(0.5, 3);
    expect(followDraft(draft, stroke(0.5, 3), KEEP_COLOR)).toBe(draft);
    expect(followDraft(draft, stroke(0.5, 3, RED), KEEP_COLOR)).toBe(draft);
  });

  it('keeps the colour and takes the rest', () => {
    const draft = stroke(2, 5, RED);
    expect(followDraft(draft, stroke(0.5, 0, INK), KEEP_COLOR)).toEqual(stroke(0.5, 0, RED));
  });

  it('compares nested values by value: a Fill page’s stops', () => {
    const draft: TintModel = { ...DEFAULT_TINT_MODEL, selectedStop: 1 };
    const same: TintModel = { ...DEFAULT_TINT_MODEL, stops: DEFAULT_TINT_MODEL.stops.map((s) => ({ ...s })) };
    expect(followDraft(draft, same, ['solid', 'selectedStop'])).toBe(draft);
    const moved: TintModel = {
      ...DEFAULT_TINT_MODEL,
      stops: [DEFAULT_TINT_MODEL.stops[0], { ...DEFAULT_TINT_MODEL.stops[1], position: 0.7 }],
    };
    const next = followDraft(draft, moved, ['solid', 'selectedStop']);
    expect(next?.stops[1].position).toBe(0.7);
    expect(next?.selectedStop).toBe(1);
  });

  it('is the SAME draft for an object rebuilt with its keys in another order (report d5b79a99)', () => {
    // The Fill page's stops, read back with each stop's keys reversed:
    // JSON.stringify called that a change and moved the draft.
    const tint: TintModel = { ...DEFAULT_TINT_MODEL, selectedStop: 1 };
    const reordered: TintModel = {
      ...DEFAULT_TINT_MODEL,
      stops: DEFAULT_TINT_MODEL.stops.map((s) => Object.fromEntries(Object.entries(s).reverse()) as typeof s),
    };
    expect(followDraft(tint, reordered, ['solid', 'selectedStop'])).toBe(tint);
  });

  it('drops a field the object no longer has, and takes one it gained', () => {
    type M = { size: number; tint?: number };
    expect(followDraft<M>({ size: 1, tint: 0.5 }, { size: 1 }, [])).toEqual({ size: 1 });
    expect(followDraft<M>({ size: 1 }, { size: 1, tint: 0.2 }, [])).toEqual({ size: 1, tint: 0.2 });
  });

  it('moves no draft that is not there, and none toward an object that has none of it', () => {
    // A page reading the model straight (its draft dropped on an Add), and
    // an effect the object does not wear.
    expect(followDraft<BorderModel>(null, stroke(1), KEEP_COLOR)).toBeNull();
    const draft = stroke(1);
    expect(followDraft(draft, undefined, KEEP_COLOR)).toBe(draft);
  });
});

describe('followedSig', () => {
  it('changes with what the page follows and with nothing it keeps', () => {
    const a = followedSig(stroke(1), KEEP_COLOR);
    expect(followedSig(stroke(1, 0, RED), KEEP_COLOR)).toBe(a);
    expect(followedSig(stroke(2), KEEP_COLOR)).not.toBe(a);
    expect(followedSig<BorderModel>(undefined, KEEP_COLOR)).toBe('');
  });
});

describe('useFollowDraft: a page follows a change made elsewhere, and never its own', () => {
  /** A page: its draft, the page's own write to it (its apply's setter), a
   *  render of the hook over the object as it stands, and how many follows
   *  moved the draft. */
  function page(seed: OpacityModel) {
    let follows = 0;
    const held = { current: false };
    /** The page's own write to its draft (its apply's setter). */
    let write: (value: OpacityModel) => void = () => { throw new Error('the page is not open yet'); };
    type Props = { object: OpacityModel | undefined; open: boolean };
    let run: ReturnType<typeof runHook<Props, OpacityModel | null>> | null = null;
    const hook = ({ object, open }: Props) => {
      const [draft, setDraftState] = useState<OpacityModel | null>(seed);
      write = setDraftState;
      // A follow is an update that moves the draft.
      const setDraft = (update: (d: OpacityModel | null) => OpacityModel | null) =>
        setDraftState((d) => {
          const next = update(d);
          if (next !== d) follows += 1;
          return next;
        });
      useFollowDraft(open, object, KEEP_OPACITY, draft, setDraft, held);
      return draft;
    };
    return {
      held,
      write: (value: OpacityModel) => write(value),
      render: (object: OpacityModel | undefined, open = true) => {
        if (run === null) run = runHook(hook, { object, open });
        else run.rerender({ object, open });
      },
      draft: () => run!.result(),
      follows: () => follows,
    };
  }
  const at = (opacity: number): OpacityModel => ({ opacity, fade: 0, fadeColor: INK });

  it('Undo after a drag: the slider comes back with the object, and Redo takes it again', () => {
    const p = page(at(1));
    p.render(at(1)); // the page opens on the object
    // The drag: held, the page writing each move, the echo a frame late.
    p.held.current = true;
    p.write(at(0.9));
    p.render(at(1));
    p.write(at(0.6));
    p.render(at(0.9));
    expect(p.follows()).toBe(0);
    expect(p.draft()?.opacity).toBe(0.6);
    // The release writes 0.38 and commits it, one render.
    p.held.current = false;
    p.write(at(0.38));
    p.render(at(0.38));
    expect(p.follows()).toBe(0);
    // Undo: the object is back at 100%, and so is the slider.
    p.render(at(1));
    expect(p.draft()?.opacity).toBe(1);
    // Redo.
    p.render(at(0.38));
    expect(p.draft()?.opacity).toBe(0.38);
    expect(p.follows()).toBe(2);
  });

  it('a release the host stores rounded is not followed: the thumb stays where it was let go', () => {
    // A Rotation let go at 360 is stored 0; here an opacity let go at
    // 0.384 stored 0.38. The echo lands in the render the draft is written
    // in, so it is the page's own.
    const p = page(at(0.5));
    p.render(at(0.5));
    p.held.current = true;
    p.write(at(0.37));
    p.render(at(0.37));
    p.held.current = false;
    p.write(at(0.384));
    p.render(at(0.38));
    expect(p.draft()?.opacity).toBe(0.384);
    expect(p.follows()).toBe(0);
    // …and the next change from elsewhere is followed as ever.
    p.render(at(0.5));
    expect(p.draft()?.opacity).toBe(0.5);
  });

  it('a render that changes nothing followed runs nothing', () => {
    const p = page(at(0.5));
    p.render(at(0.5));
    p.render({ ...at(0.5), fadeColor: RED });
    p.render(at(0.5));
    expect(p.follows()).toBe(0);
  });

  it('a closed page follows nothing, and opening it follows what it finds', () => {
    const p = page(at(0.5));
    p.render(at(0.2), false);
    expect(p.draft()?.opacity).toBe(0.5);
    p.render(at(0.2), true);
    expect(p.draft()?.opacity).toBe(0.2);
  });

  it('while a drag holds the panel the object is not even read: nothing per frame', () => {
    const p = page(at(0.5));
    p.render(at(0.5));
    p.held.current = true;
    let reads = 0;
    const watched = Object.defineProperty({ fade: 0, fadeColor: INK } as OpacityModel, 'opacity', {
      enumerable: true, get: () => { reads += 1; return 0.7; },
    });
    p.render(watched);
    p.render(watched);
    expect(reads).toBe(0);
  });
});

describe('the panel follows on every drafted page and holds through every drag', () => {
  const PANEL = readFileSync(resolve(__dirname, '..', 'components', 'ObjectPropertiesPanel.tsx'), 'utf8');

  it('each drafted page follows its object, keeping what it keeps', () => {
    for (const line of [
      'model.effectsOpen, model.shadow, KEEP_COLOR,\n    shadowDraft, setShadowDraft, draftsHeld);',
      "model.effectsOpen, model.glows?.outer, KEEP_COLOR,\n    glowDrafts.outer ?? null, followGlow('outer'), draftsHeld);",
      "model.effectsOpen, model.glows?.inner, KEEP_COLOR,\n    glowDrafts.inner ?? null, followGlow('inner'), draftsHeld);",
      'model.effectsOpen, model.lineStyle, KEEP_NOTHING,\n    lineStyleDraft, setLineStyleDraft, draftsHeld);',
      'model.borderOpen, model.border, KEEP_COLOR,\n    borderDraft, setBorderDraft, draftsHeld);',
      'model.opacityOpen, model.objectOpacity, KEEP_OPACITY,\n    opacityDraft, setOpacityDraft, draftsHeld);',
      'model.strokeOpen, model.stroke, KEEP_COLOR,\n    strokeDraft, setStrokeDraft, draftsHeld);',
      'model.svgPatternOpen, model.svgPatternStroke, KEEP_COLOR,\n    svgPatternStrokeDraft, setSvgPatternStrokeDraft, draftsHeld);',
      'model.textStyleOpen, model.textStyle, KEEP_COLOR,\n    textDraft, setTextDraft, draftsHeld);',
      'model.svgFillOpen, model.svgFill, KEEP_FILL,\n    svgFillDraft, followFill, draftsHeld);',
    ]) expect(PANEL).toContain(`useFollowDraft(${line}`);
    expect(PANEL).toContain("const KEEP_OPACITY = ['fade', 'fadeColor', 'fadeInk'] as const;");
    // The two that follow through a wrapper write the draft they name.
    expect(PANEL).toContain('const followFill = (update: (draft: TintModel | null) => TintModel | null) =>\n    setSvgFillDraft((d) => {');
    expect(PANEL).toContain('const followGlow = (kind: GlowKind) => (update: (draft: GlowModel | null) => GlowModel | null) =>\n    setGlowDrafts((d) => {');
    // Every draft the panel seeds from a page's model is followed: a new
    // one without a follow would be the report's bug again.
    const drafts = [...PANEL.matchAll(/const \[(\w+Draft), set\w+Draft\] = useState<\w+ \| null>/g)].map((m) => m[1]);
    expect(drafts.length).toBeGreaterThanOrEqual(10);
    const unfollowed = drafts.filter((d) => !PANEL.includes(`set${d[0].toUpperCase()}${d.slice(1)}, draftsHeld);`));
    // The Fill page's follows through followFill (above). The Crop page
    // follows on its own rule; the Pattern page's two handles rest on the
    // model whenever it changes.
    expect(unfollowed.sort()).toEqual(['cropDraft', 'svgFillDraft', 'svgPatternSizeDraft', 'svgPatternSpanDraft']);
  });

  it('every drafted page’s apply holds the drafts while a drag is going', () => {
    for (const apply of [
      'applyShadow', 'applyGlow', 'applyLineStyle', 'applyBorder', 'applyStroke',
      'applySvgPatternStroke', 'applyOpacity', 'applyTextStyle', 'applySvgFill',
    ]) {
      const at = PANEL.indexOf(`const ${apply} = (`);
      expect(at).toBeGreaterThan(-1);
      const body = PANEL.slice(at, PANEL.indexOf('\n  };', at));
      expect(body).toContain('holdDrafts(committed);');
    }
    expect(PANEL).toContain('const holdDrafts = (committed: boolean) => { draftsHeld.current = !committed; };');
    // The Fill page's hue row writes a gradient's colour into the stops the
    // page follows, so it holds too.
    expect(PANEL).toContain('(color, committed) => { holdDrafts(committed); model.onSvgFillColor?.(color, committed); }');
  });
});
