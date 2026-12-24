/**
 * The Edit sheet: the type-specific half of the object-properties panel,
 * popped up over the common-actions row as an "Edit" title, a row of tabs
 * and a darkened well holding the lit tab's controls. There is no test
 * renderer for these components (the same constraint the other panel suites
 * work under), so the structure is pinned by source, and the arithmetic the
 * sheet animates to is covered in submenuHeight.test.ts.
 */

import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import {
  BAR_CUSHION, CONTENT_PAD, GROUP_PAD, PATTERN_SYMMETRY_GRID, ROW_GAP, ROW_SECTION_TABS, ROW_SLIDER,
  SECTION_TABS_ROW, SHADOW_PAD_SIZE, rowGroupHeight, submenuHeight,
} from '../logic/submenuHeight';

const SRC = (...p: string[]) => readFileSync(resolve(__dirname, '..', ...p), 'utf8');
const fileExists = (...p: string[]) => existsSync(resolve(__dirname, '..', ...p));
const PANEL = SRC('components', 'ObjectPropertiesPanel.tsx');
const SHEET = SRC('components', 'EditSheet.tsx');
const BAR = SRC('components', 'effectBar.tsx');

const PAGE_FILES = [
  'BorderBar.tsx', 'CropBar.tsx', 'EndpointsBar.tsx', 'LayoutBar.tsx', 'OpacityBar.tsx',
  'EffectsBar.tsx', 'TextBar.tsx', 'TintBar.tsx', 'TransformBar.tsx',
  'PatternBars.tsx',
];

describe('the sheet: a tab row over the well', () => {
  it('opens straight on its tabs — no title — with the well under them', () => {
    expect(SHEET).not.toContain('accessibilityRole="header"');
    expect(SHEET).not.toContain('>Edit<');
    expect(SHEET).not.toContain('SHEET_TITLE');
    const order = ['<EditTabs tabs={tabs} />', 'styles.well : styles.bare']
      .map((s) => SHEET.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // No well at all when no tab has a page showing (every tab an action).
    expect(SHEET).toContain('{content != null ? (');
  });

  it('runs the tabs from the left edge one gap apart, and scrolls them with a fade when they overflow', () => {
    // A horizontal ScrollView: the tabs start at the left and never spread
    // to fill the row, so two tabs and six start the same way.
    expect(SHEET).toContain('horizontal');
    expect(SHEET).toContain('showsHorizontalScrollIndicator={false}');
    expect(SHEET).toMatch(/tabsContent: \{[^}]*justifyContent: 'flex-start'/s);
    expect(SHEET).toMatch(/tabsContent: \{[^}]*gap: TAB_GAP/s);
    expect(SHEET).not.toContain("'space-evenly'");
    expect(SHEET).not.toContain('flexGrow');
    // Edge to edge, so the last reachable tab is cut by the SCREEN rather
    // than stopping neatly inside the sheet's margin (which read as a row
    // that had simply ended) — and its content puts that margin back, so
    // the first tab still lines up with the well below.
    expect(SHEET).toContain('marginHorizontal: -SHEET_PAD_HORIZONTAL');
    expect(SHEET).toMatch(/tabsContent: \{[^}]*paddingHorizontal: SHEET_PAD_HORIZONTAL/s);
    // The fade is wide enough to take a word from ink to nothing, so the
    // cut reads as a fade rather than a chop.
    expect(SHEET).toMatch(/const TAB_FADE = (4[0-9]|[5-9][0-9]);/);
    expect(SHEET).toMatch(/fade: \{[^}]*width: TAB_FADE/s);
    // The fades are worked out from the measured row, its content and the
    // scroll offset: only an overflowing row fades, and only at the end
    // that has more.
    expect(SHEET).toContain('const overflow = contentW > viewW + 1;');
    expect(SHEET).toContain('const fadeRight = overflow && scrollX < contentW - viewW - 1;');
    expect(SHEET).toContain('const fadeLeft = overflow && scrollX > 1;');
    // A fade INTO the surface — the same colour at zero alpha, never
    // 'transparent'.
    expect(SHEET).toContain('colors={[PANEL_BG_CLEAR, PANEL_BG]}');
    expect(SHEET).not.toContain("'transparent'");
    // The fade overlays are not tappable, so they can't swallow a tab press.
    expect(SHEET.match(/pointerEvents="none"/g)).toHaveLength(2);
  });

  it('re-renders the tab row on scroll only when a fade appears or goes', () => {
    // scrollX is stored only when it changes which edges fade — a scroll
    // through the middle of an overflowing row is not a render.
    expect(SHEET).toContain('return was.l === now.l && was.r === now.r ? prev : x;');
  });

  it('lights the showing tab and leaves action tabs unlit', () => {
    expect(SHEET).toContain('const lit = !!tab.selected || !!tab.toggled;');
    expect(SHEET).toContain('tab.selected ? styles.tabPillSelected : null,');
    // A toggle keeps its own colour (Repeat's pattern orange), whatever page
    // is showing.
    expect(SHEET).toContain('tab.toggled ? { backgroundColor: tab.tint ?? STATE_ACTIVE } : null,');
  });

  it('puts Remove under the well, on the page’s centre line, in place of the old trash', () => {
    expect(SHEET).toContain('<Text style={styles.removeLabel}>Remove</Text>');
    expect(SHEET).toContain('accessibilityLabel={remove.label}');
    // Centred, not tucked into the right corner: it sits in the same place
    // on every page that has one, whatever that page's last row looks like.
    expect(SHEET).toMatch(/removeRow: \{[^}]*justifyContent: 'center'/s);
    expect(SHEET).not.toMatch(/removeRow: \{[^}]*justifyContent: 'flex-end'/s);
    // Only under a page — never under a bare tab row.
    expect(SHEET).toContain('{content != null && remove ? (');
    // …and the panel names it per page: the pages that can be removed or
    // reset, and no others.
    for (const label of ['Remove fill', 'Remove border', 'Remove stroke']) {
      expect(PANEL).toContain(`removeAction = { label: '${label}'`);
    }
    // …and an effect's own page names whichever effect it is showing, one
    // line for the shadow and the two glows alike. (The Effects page has
    // none: each of its three buttons IS a Remove when it is lit.)
    expect(PANEL).toContain('label: `Remove ${effectLabel(shownEffect).toLowerCase()}`,');
    // The Ends page has none: its markers are a shape each end wears, and
    // 'None' is one of the shapes the page already offers — the line said
    // twice what one of its own controls says once.
    expect(PANEL).not.toContain('Remove endpoints');
    // …and the stroke's is gated: an open path IS its stroke, so a line
    // cannot remove one (svgStrokeRemovable). The HOST answers first
    // (model.strokeRemovable, asked of every member) because `svgSubtype`
    // names the shared option MENU, which a mixed multi-selection collapses
    // to the open-path one — a rectangle beside a circle lost the Remove
    // line that either offers alone. The subtype reading stays as the
    // fallback for the single selection it was written for. All of it, and
    // "never over a pattern", is one function now (strokePageRemovable —
    // svgEdit.test.ts holds its cases).
    expect(PANEL).toContain('if (strokePageRemovable({');
    expect(PANEL).toContain('removable: model.strokeRemovable,');
    expect(PANEL).toContain('subtype: model.svgSubtype,');
    // Opacity is not a layer an object can be without, so it has no Remove.
    for (const key of ['opacity', 'transform', 'layout', 'crop', 'patternTiles', 'patternTools', 'patternSymmetry', 'font']) {
      const branch = PANEL.slice(PANEL.indexOf(`displaySub === '${key}'`), PANEL.indexOf('} else if', PANEL.indexOf(`displaySub === '${key}'`) + 1));
      expect([key, branch.includes('removeAction =')]).toEqual([key, false]);
    }
  });
});

describe('the pages have no chrome of their own', () => {
  it('no page carries a header, a back chevron or a trash any more', () => {
    expect(BAR).not.toContain('EffectBarHeader');
    for (const file of PAGE_FILES) {
      const src = SRC('components', file);
      expect([file, src.includes('EffectBarHeader')]).toEqual([file, false]);
      expect([file, src.includes('onBack')]).toEqual([file, false]);
      expect([file, src.includes('chevron-down" size={19}')]).toEqual([file, false]);
      // The old bar container (top hairline, bar padding) is gone: the well
      // is the container now.
      expect([file, /borderTopWidth: BAR_BORDER/.test(src)]).toEqual([file, false]);
    }
    // The only trash left is the Tint page's per-stop delete, a control
    // inside the page rather than a way to remove the page's effect.
    expect(SRC('components', 'TintBar.tsx')).toContain('accessibilityLabel="Delete stop"');
    for (const file of PAGE_FILES.filter((f) => f !== 'TintBar.tsx')) {
      expect([file, SRC('components', file).includes('trash-can-outline')]).toEqual([file, false]);
    }
  });

  it('no page carries a colour swatch any more — a colour is a Color row', () => {
    expect(BAR).toContain('export function BarBody(');
    expect(BAR).not.toContain('ColorAside');
    // Not one page opens the picker itself: the Color page's rows do (the
    // Tint page's onPickColor is the gradient STOP editor's, a control
    // inside the page).
    for (const file of PAGE_FILES) {
      expect([file, SRC('components', file).includes('<ColorAside')]).toEqual([file, false]);
    }
    for (const file of PAGE_FILES.filter((f) => f !== 'TintBar.tsx')) {
      expect([file, SRC('components', file).includes('onPickColor')]).toEqual([file, false]);
    }
    // The one aside left is the Effects page's offset pad, with its sliders
    // spread beside it — on the shadow face, the only one with somewhere to
    // fall.
    const effects = SRC('components', 'EffectsBar.tsx');
    expect(effects).toMatch(/<BarBody\s+spread=\{directional\}\s+aside=\{directional \? \(\s*<XYPad/);
    for (const file of PAGE_FILES.filter((f) => f !== 'EffectsBar.tsx')) {
      expect([file, SRC('components', file).includes('aside=')]).toEqual([file, false]);
    }
  });

  // The Effects page's three sliders are one run of "how much" — how far it
  // softens, how far it is dilated, how much of it shows — and the colour
  // used to stand between Spread and Opacity, breaking that run in half and
  // squeezing the column against the pad. It reads across the foot of the
  // page now, under the pad and the sliders alike.
  it('the Effects page runs Blur · Spread · Opacity, with the colour full width beneath', () => {
    const shadow = SRC('components', 'EffectsBar.tsx');
    const at = (needle: string) => {
      const i = shadow.indexOf(needle);
      expect([needle, i]).not.toEqual([needle, -1]);
      return i;
    };
    expect(at('label="Blur"')).toBeLessThan(at('label="Spread"'));
    expect(at('label="Spread"')).toBeLessThan(at('label="Opacity"'));
    // The colour is OUTSIDE the two-column block, after it closes.
    expect(at('</BarBody>')).toBeLessThan(at('<ColorSliderRow'));
    expect(at('label="Opacity"')).toBeLessThan(at('</BarBody>'));
    // …in a wrapper that stacks the block and the row on the page's own gap.
    expect(shadow).toContain('<View style={styles.page}>');
    expect(shadow).toContain('page: { gap: ROW_GAP },');
  });

  it('…and the page measures the same either way, the colour row included', () => {
    // The row moved from the right-hand column to the foot; it occupied a
    // row's height in both places, so the sheet does not resize.
    const block = ROW_SLIDER * 3 + ROW_GAP * 2;
    expect(SHADOW_PAD_SIZE).toBe(block);
    expect(submenuHeight('shadow', { effectColor: true }))
      .toBe(CONTENT_PAD * 2 + block + ROW_GAP + ROW_SLIDER + BAR_CUSHION);
    // No colour to write: the block alone, as tall as the pad.
    expect(submenuHeight('shadow'))
      .toBe(CONTENT_PAD * 2 + block + BAR_CUSHION);
    expect(submenuHeight('shadow', { effectColor: true }) - submenuHeight('shadow'))
      .toBe(ROW_GAP + ROW_SLIDER);
    // A GLOW's page is that page with the pad gone — the same rows, so the
    // same height, so the sheet never moves between the effect tabs.
    for (const glow of ['glowOuter', 'glowInner'] as const) {
      expect(submenuHeight(glow, { effectColor: true }))
        .toBe(submenuHeight('shadow', { effectColor: true }));
    }
  });

  it('a colour reads on the page of the thing it colours — there is no Color page', () => {
    // Every colour was collected onto one Color tab, which left pages named
    // after a colour unable to set it: a Fill page whose only control was
    // Opacity. Each is a hue row of its own page now (ColorSliderRow — the
    // slider's proportions with the hue wheel as its track).
    expect(fileExists('components', 'ColorBar.tsx')).toBe(false);
    expect(PANEL).not.toContain("label: 'Color', sub: 'color'");
    expect(PANEL).not.toContain('ColorRowSpec');
    for (const [branch, write, pick] of [
      ["displaySub === 'svgFill'", 'model.onSvgFillColor', 'model.onPickSvgFillColor'],
      ["displaySub === 'border'", 'model.onBorderColor', 'model.onPickBorderColor'],
      ["displaySub === 'stroke'", 'model.onStrokeColor', 'model.onPickStrokeColor'],
      // The three effect pages share one branch — they are the same rows —
      // and its hue row forks on which effect is showing.
      ['} else if (shownEffect) {', 'model.onGlowColor', 'model.onPickGlowColor'],
      ['} else if (shownEffect) {', 'model.onShadowColor', 'model.onPickShadowColor'],
    ]) {
      // The LAST branch for the key: the first is the absent-effect Add page
      // (EmptyEffectBar), which has no controls to colour.
      const bar = PANEL.slice(PANEL.lastIndexOf(branch) + branch.length);
      const body = bar.slice(0, bar.indexOf('} else if ('));
      expect([branch, write, body.includes(write)]).toEqual([branch, write, true]);
      expect([branch, pick, body.includes(pick)]).toEqual([branch, pick, true]);
    }
    // …and the two settings with no such page of their own get one: a
    // frame's Background (its boundary rect's fill) and a word sticker's
    // card scheme.
    expect(PANEL).toContain("if (displaySub === 'background') {");
    expect(PANEL).toContain("} else if (displaySub === 'card') {");
    expect(PANEL).toContain('model.onFrameBackgroundColor?.(color, committed)');
    // Each row writes down the host path the full picker writes, and reads
    // its colour back off the MODEL — a row fed by its own draft is exactly
    // what left the Stroke page's handle unable to move.
    for (const cb of [
      'onSvgFillColor?(color: RGBLike, committed: boolean): void;',
      'onShadowColor?(color: RGBLike, committed: boolean): void;',
      'onBorderColor?(color: RGBLike, committed: boolean): void;',
      'onTextColor?(color: RGBLike, committed: boolean): void;',
      'onFrameBackgroundColor?(color: RGBLike, committed: boolean): void;',
    ]) {
      expect([cb, SRC('adapter.ts').includes(cb)]).toEqual([cb, true]);
    }
  });

  it('a Fill page whose host colours the fills (svgFillColorNote) draws its Color row disabled, with the host’s line under it', () => {
    // The panel hands the note to the Fill page's TintBar…
    const fill = PANEL.slice(PANEL.lastIndexOf("displaySub === 'svgFill'"));
    expect(fill.slice(0, fill.indexOf('} else if ('))).toContain('colorNote={model.svgFillColorNote}');
    // …which draws the row dimmed and touchless, showing the fill's colour,
    // writing nothing, and the line as a Hint under it — ahead of the
    // ordinary row, so a host that passes both is never offered the hue.
    const tint = SRC('components', 'TintBar.tsx');
    const noted = tint.indexOf('{solidOnly && colorNote ? (');
    expect(noted).toBeGreaterThan(-1);
    expect(tint.indexOf('solidOnly && onColor ? (')).toBeGreaterThan(noted);
    expect(tint).toContain('<ColorSliderRow label="Color" color={shown.solid} disabled onColor={noColor} onOpenPicker={noPicker} />');
    expect(tint).toContain('<Hint>{colorNote}</Hint>');
    expect(BAR).toContain("pointerEvents={disabled ? 'none' : 'auto'}");
    expect(BAR).toContain('rowDisabled: { opacity: 0.4 }');
    // The page is measured with the line, and with its Color row: the
    // note takes onSvgFillColor off the model, so the row is counted by
    // the note as well, or the page would be measured a slider short.
    expect(PANEL).toContain('svgFillColorNote: !!model.svgFillColorNote,');
    expect(PANEL).toContain('svgFillColor: !!model.onSvgFillColor || !!model.svgFillColorNote,');
  });

  it('the Crop page: no Mode label, no Replace, no resolution line — those are the Image page’s', () => {
    const crop = SRC('components', 'CropBar.tsx');
    // The Fill / Fit / Crop / Tile row names itself.
    expect(crop).toMatch(/<SegmentedRow\s+options=\{MODES\}/);
    expect(crop).not.toContain('label="Mode"');
    expect(crop).not.toContain("label: 'Replace'");
    expect(crop).not.toContain('<ActionRow');
    expect(crop).not.toContain('onReplace');
    expect(crop).not.toContain('Drag the artwork');
    expect(crop).not.toContain('pixelSize');
    expect(crop).not.toContain('formatPixelSize');
    // An unlabelled segmented row spans the whole line.
    expect(BAR).toContain('{label ? <Text style={styles.segLabel}>{label}</Text> : null}');
    // …and the height context no longer grows the Crop page for either.
    expect(SRC('logic', 'submenuHeight.ts')).not.toContain('cropCanReplace');
    expect(SRC('logic', 'submenuHeight.ts')).not.toContain('cropHasResolution');
  });

  it('the Image page holds the photo’s own two controls: Replace and Radius', () => {
    const image = SRC('components', 'ImageBar.tsx');
    // Replace is an ACTION (it is something you do, not a state the image
    // is in) and fires straight out of the press — the host opens a file
    // picker, which WebKit only shows while the gesture's activation lives.
    // Replace is the page's one ACT, so it wears the filled full-width
    // button the effect pages use for theirs — the same control as "Add
    // Drop Shadow", with a swap glyph instead of a plus. It was a
    // segmented ActionRow, the shape the pages use for CHOOSING between
    // states, which read as a setting with exactly one option.
    expect(image).toContain('<EffectButton label="Replace" icon="image-sync-outline" onPress={onReplace} />');
    expect(image).not.toContain('REPLACE_OPTION');
    expect(image).toContain('label="Replace"');
    expect(image).not.toMatch(/onPress=\{\s*async/);
    // Radius rounds the PICTURE, so it came off the Border page (where
    // everything around it dressed the outline drawn on top) onto the
    // image's own page, through the same shared row a shape's Shape page
    // uses.
    expect(image).toContain('<RadiusRow cornerRadius={cornerRadius} onCornerRadius={onCornerRadius} />');
    expect(PANEL).toContain('cornerRadius={model.cornerRadius ?? 0}');
    expect(image.indexOf('REPLACE_OPTION')).toBeLessThan(image.indexOf('<RadiusRow'));
    // A source-resolution caption stood under them and came off: a number
    // to read, on a page of things to do. Nothing measures it any more.
    expect(image).not.toContain('formatPixelSize');
    expect(image).not.toContain('accessibilityLabel={`Image resolution');
    expect(image).not.toContain('<Text');
    expect(SRC('logic', 'imageEdit.ts')).not.toContain('formatPixelSize');
    expect(SRC('logic', 'submenuHeight.ts')).not.toContain('imageHasResolution');
    expect(SRC('logic', 'submenuHeight.ts')).not.toContain('IMAGE_CAPTION_HEIGHT');
    expect(SRC('adapter.ts')).not.toContain('imagePixelSize');
    // The page leads an image's tabs, and exists only where the host wired
    // Replace up.
    expect(PANEL).toContain("[...(model.onReplaceImage ? (['image'] as const) : []), 'crop', ...effectPages, 'border', 'opacity', 'transform'])");
    expect(PANEL).toContain(".filter((opt) => opt.action !== 'image' || !!model.onReplaceImage)");
    // A multi-selection drops it with Crop: one photo, one frame.
    expect(PANEL).toContain('.filter((opt) => !multi || !isSingleImageAction(opt.action))');
    expect(SRC('adapter.ts')).toContain('onReplaceImage?(): void;');
  });
});

// Every page the sheet can land on must actually OPEN, and having opened,
// must be the one the sheet shows. A page is opened either by the panel
// itself (a LocalSubmenu, for a page holding nothing the host must track)
// or by a host flag openSubmenu sets — and a key that is neither falls
// through every branch, silently. That is what left the Image page dead:
// pressing its tab did nothing, and since it LEADS an image's tabs the
// sheet landed on it and came up as a bare tab row with nothing lit.
describe('every page can be opened and shown', () => {
  /** The SubmenuKey union, read from its own source so a page added there
   *  is a page this suite demands the panel can open. */
  const ALL_KEYS: string[] = (() => {
    const src = SRC('logic', 'submenuHeight.ts');
    const union = src.slice(
      src.indexOf('export type SubmenuKey ='),
      src.indexOf(';', src.indexOf('export type SubmenuKey =')),
    );
    return [...union.matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1]);
  })();
  const openBody = PANEL.slice(
    PANEL.indexOf('const openSubmenu = (key: SubmenuKey) => {'),
    PANEL.indexOf('const dismissHostSubmenus = () => {'),
  );
  const localList = PANEL.slice(
    PANEL.indexOf('const isLocalSubmenu ='),
    PANEL.indexOf('interface OptionSpec'),
  );
  const activeSubChain = PANEL.slice(
    PANEL.indexOf('const activeSub: SubmenuKey | null ='),
    PANEL.indexOf('const submenuOpen = activeSub != null;'),
  );
  /** The one family openSubmenu dispatches through a lookup rather than
   *  by name — its keys are covered by that call, not by a branch. */
  const viaLookup = (key: string) => key.startsWith('pattern');
  /** The EFFECTS family: the page that makes the tabs and the four it
   *  makes. Like the text pages they ride ONE host flag with a page state
   *  picking between them, and openSubmenu dispatches the four through
   *  EFFECT_OF_PAGE rather than naming them. Exempted the same way — the
   *  lookup itself is what these assert. */
  const EFFECT_FAMILY = ['effects', 'shadow', 'glowOuter', 'glowInner', 'lineStyle'];
  const inEffectFamily = (key: string) => EFFECT_FAMILY.includes(key);
  /** RETIRED pages: keys still in the union with nothing left to offer
   *  them. `tint` is the image Tint page, which came off the options row
   *  (images no longer tint) while its key and its height stayed for
   *  TintBar, which lives on as the shape Fill page. Listed by name so a
   *  page that is merely BROKEN can't hide here — anything else unopenable
   *  fails these tests, which is how the dead Image tab was found. */
  const RETIRED = ['tint'];

  test('the union really was read (a parse failure must not pass this suite)', () => {
    expect(ALL_KEYS).toContain('image');
    expect(ALL_KEYS).toContain('crop');
    expect(ALL_KEYS.length).toBeGreaterThanOrEqual(20);
  });

  test.each(ALL_KEYS)('openSubmenu(%s) reaches something', (key) => {
    const handled = RETIRED.includes(key)
      || localList.includes(`'${key}'`)
      || openBody.includes(`key === '${key}'`)
      || viaLookup(key)
      || (inEffectFamily(key) && openBody.includes('EFFECT_OF_PAGE[key]'));
    expect([key, handled]).toEqual([key, true]);
  });

  test.each(ALL_KEYS)('activeSub can report %s', (key) => {
    // A page the panel opens but activeSub can never name would open and
    // then show nothing — the same empty sheet by the other route.
    const shown = RETIRED.includes(key)
      || localList.includes(`'${key}'`)
      || activeSubChain.includes(`'${key}'`)
      || viaLookup(key)
      // The text pages ride one host flag; `textPage` names which shows.
      || (['text', 'font', 'spacing', 'align'].includes(key) && activeSubChain.includes('textPage'))
      // …and the Effects family rides one flag the same way, with
      // `effectsPage` naming which of its four shows.
      || (inEffectFamily(key) && activeSubChain.includes('effectsPage'));
    expect([key, shown]).toEqual([key, true]);
  });

  test.each(ALL_KEYS)('the sheet has a body to put in the well for %s', (key) => {
    // …and one that renders: a key with no branch here would open, be
    // named, and still leave the well empty.
    const rendered = RETIRED.includes(key)
      || PANEL.includes(`displaySub === '${key}'`)
      // The three cast-effect pages share one branch, picked by
      // `shownEffect` — they are the same rows with and without the offset
      // pad; the Style page has rows of its own and a branch of its own.
      || (key === 'lineStyle' && PANEL.includes("} else if (shownEffect === 'lineStyle') {"))
      || (inEffectFamily(key) && PANEL.includes('} else if (shownEffect) {'));
    expect([key, rendered]).toEqual([key, true]);
  });

  // …and opening one must leave NO other page open. `activeSub` picks the
  // showing page by running down a fixed chain of host flags, so a flag left
  // set from an earlier page that sits higher in that chain keeps winning it:
  // the tab pressed lights nothing, the well holds the old page, and the
  // press reads as dead. That is what a text duplicated through Copies hit —
  // `transformOpen` was still set, it outranks the text pages, and Text /
  // Font / Spacing / Align did nothing at all until the selection changed.
  // The hosts used to each close a hand-named few of their siblings; the
  // panel closes all of them now, in one place.
  describe('opening a page closes every other one', () => {
    const openBodyFull = PANEL.slice(
      PANEL.indexOf('const openSubmenu = (key: SubmenuKey) => {'),
      PANEL.indexOf('const dismissSubmenu = () => {'),
    );
    const dismissBody = openBodyFull.slice(openBodyFull.indexOf('const dismissHostSubmenus = () => {'));

    it('clears the panel’s own page and the host’s too, before opening anything', () => {
      const body = openBodyFull.slice(0, openBodyFull.indexOf('const dismissHostSubmenus = () => {'));
      expect(body).toContain('setLocalSub(isLocalSubmenu(key) ? key : null);');
      expect(body).toContain('dismissHostSubmenus();');
      expect(body).toContain('if (isLocalSubmenu(key)) return;');
      // UNCONDITIONALLY, and first: the local-page branch used to be the
      // only one that closed the host's pages, which is exactly how a host
      // page outlived the press that left it.
      expect(body.indexOf('dismissHostSubmenus();'))
        .toBeLessThan(body.indexOf("if (key === 'crop')"));
      expect(body).not.toContain('if (isLocalSubmenu(key)) { dismissHostSubmenus(); return; }');
    });

    // Every flag the chain can read has to be a flag the dismiss can clear.
    const hostFlags = [...new Set(
      [...activeSubChain.matchAll(/model\.([A-Za-z]+)Open\b/g)].map((m) => m[1]),
    )];

    it('the chain really was read', () => {
      expect(hostFlags).toContain('transform');
      expect(hostFlags).toContain('textStyle');
      expect(hostFlags.length).toBeGreaterThanOrEqual(10);
    });

    test.each(hostFlags)('dismissHostSubmenus closes %sOpen', (flag) => {
      const setter = `on${flag[0].toUpperCase()}${flag.slice(1)}OpenChange`;
      expect([flag, dismissBody.includes(setter)]).toEqual([flag, true]);
    });
  });
});

describe('the common row ends on Properties, the way in', () => {
  const row = PANEL.slice(PANEL.indexOf('const row1: React.ReactNode[] = ['), PANEL.indexOf('// The sheet\'s type tabs'));

  it('stands where Delete did, and opens the sheet through the one opener', () => {
    expect(row).toContain('<GridButton key="properties" label="Properties" icon="tune" onPress={openSheet} compact={compact} word={model.hostCommonWords} />');
    // The two traded places: Properties after Duplicate, Delete LAST —
    // the one press that takes the object off the page, at the end of the
    // row and away from everything that merely changes it.
    expect(row.indexOf('key="copy"')).toBeLessThan(row.indexOf('key="properties"'));
    expect(row.indexOf('key="properties"')).toBeLessThan(row.indexOf('key="delete"'));
    expect(row.indexOf('key="union"')).toBeLessThan(row.indexOf('key="delete"'));
    // The gestures raise the same sheet through the same function, so the
    // button and a swipe can never land differently.
    expect(PANEL).toContain('const openSheet = () => setSheetWanted(true);');
    expect(PANEL).toContain('openSheetRef.current = openSheet;');
  });

  it('is absent on a selection with no pages — there would be nothing behind it', () => {
    expect(row).toContain('...(hasOptions');
  });

  it('has Lock on its left: the row locks again, a seat each', () => {
    // Properties briefly stood IN Lock's seat (2026-09-11) and the row
    // stopped locking altogether; they have a seat each again, Lock first.
    expect(row).toContain('key="lock"');
    expect(row).toContain('onPress={model.onToggleLock}');
    expect(row.indexOf('key="copy"')).toBeLessThan(row.indexOf('key="lock"'));
    expect(row.indexOf('key="lock"')).toBeLessThan(row.indexOf('key="properties"'));
    // Locked reads as a shut padlock in full ink, a step up from the row's
    // resting grey — the button's state and what a press does come from the
    // one `locked` flag the host resolves.
    expect(row).toContain("label={model.locked ? 'Locked' : 'Lock'}");
    expect(row).toContain("icon={model.locked ? 'lock' : 'lock-open-outline'}");
    expect(row).toContain('iconColor={model.locked ? ICON_COLOR_STRONG : ICON_COLOR}');
    expect(PANEL).toContain('const ICON_COLOR_STRONG = PANEL_INK;');
    // Rotate, the mirrors, Duplicate and Delete stand as they were.
    for (const key of ['rotate', 'flipH', 'flipV', 'copy', 'delete']) {
      expect(row).toContain(`key="${key}"`);
    }
  });

  it('the whole row, in order', () => {
    // One reading of the seat order, so a change has to be deliberate.
    const seats = [...row.matchAll(/key="([a-zA-Z]+)"/g)].map((m) => m[1]);
    expect(seats).toEqual([
      'rotate', 'flipH', 'flipV', 'copy', 'lock', 'properties',
      'group', 'ungroup', 'join', 'union', 'delete',
    ]);
  });
});

describe('the panel drives the sheet', () => {
  it('pops it over the panel, rounded, sized to its page', () => {
    // The rise: sized first, then slid up from below the screen edge.
    const open = PANEL.slice(PANEL.indexOf('if (sheetOpen && !prevSheetOpen.current) {'), PANEL.indexOf('if (!sheetOpen && prevSheetOpen.current) {'));
    expect(open).toContain('sheetH.setValue(sheetHeightRef.current);');
    expect(open).toContain('sheetY.setValue(sheetHeightRef.current);');
    expect(open).toContain('Animated.timing(sheetY, { toValue: 0, duration: PANEL_ANIM_MS, useNativeDriver: false })');
    // The sheet's height is what the arithmetic says for the showing page.
    expect(PANEL).toContain('const sheetHeight = editSheetHeight(contentHeight, { removable: !!removeAction, safeBottom });');
    expect(PANEL).toContain('{ height: sheetH, transform: [{ translateY: sheetY }, { translateY: keyboardY }] },');
  });

  it('rides up over the keyboard a value field summons, and back down with it', () => {
    // The sheet is anchored to the very edge the keyboard rises from, so a
    // page's value field would otherwise be typed into from behind it. The
    // host measures the overlap (the editor's keyboardInset, the same one
    // the text-edit bar tracks) and the sheet lifts by it.
    expect(PANEL).toContain('keyboardInset = 0');
    expect(PANEL).toContain('keyboardInset?: number;');
    expect(PANEL).toContain('toValue: -keyboardInset,');
    expect(PANEL).toContain('duration: KEYBOARD_LIFT_MS,');
    // It rides ALONGSIDE the slide rather than replacing it, so a dismissing
    // swipe still reads the sheet's own travel while the lift holds.
    expect(PANEL).toContain('{ height: sheetH, transform: [{ translateY: sheetY }, { translateY: keyboardY }] },');
    // Animated, not set straight from the inset: the host measures the
    // keyboard in steps as it comes up, and stepping after it stutters.
    const lift = PANEL.slice(PANEL.indexOf('const keyboardY = useRef('), PANEL.indexOf('// …and, while it is up, the resize'));
    expect(lift).toContain('Animated.timing(keyboardY, {');
    expect(lift).toContain('useNativeDriver: false,');
    expect(lift).toContain('return () => anim.stop();');
  });

  it('a height change can never cancel the rise — they are separate effects', () => {
    // They shared one effect with `sheetHeight` in its deps, so a height
    // change re-ran it, React ran the previous cleanup first, and the
    // cleanup stopped the rise MID-FLIGHT: sheetY froze partway and the
    // sheet sat pushed past the screen edge with only its tabs showing.
    // A height change is guaranteed the moment the sheet opens (the page
    // lands a render after the flag), so this was the common case.
    expect(PANEL).toContain('}, [sheetOpen, sheetH, sheetY]);');
    expect(PANEL).toContain('}, [sheetOpen, sheetHeight, sheetH]);');
    // The rise reads the height through a ref, which is what keeps it out
    // of those deps.
    expect(PANEL).toContain('const sheetHeightRef = useRef(sheetHeight);');
    expect(PANEL).toContain('sheetHeightRef.current = sheetHeight;');
    // No effect drives BOTH values: one would be able to stop the other.
    const rise = PANEL.slice(PANEL.indexOf('if (sheetOpen && !prevSheetOpen.current) {'), PANEL.indexOf('}, [sheetOpen, sheetH, sheetY]);'));
    expect(rise).not.toContain('Animated.timing(sheetH');
    const resize = PANEL.slice(PANEL.indexOf('if (!sheetOpen) return undefined;'), PANEL.indexOf('}, [sheetOpen, sheetHeight, sheetH]);'));
    expect(resize).not.toContain('sheetY');
  });

  it('rises at the height of the page it is ABOUT to land on, not the bare tab row', () => {
    // For the frame between asking for the sheet and the page arriving,
    // `activeSub` is null — and measuring the sheet at its tab-row height
    // there made it rise short and grow in a second motion.
    expect(PANEL).toContain("?? (sheetOpen ? landingSubmenu(submenuOrder, lastSubRef.current) : lastSubRef.current);");
  });

  it('animates the height when a tab is chosen — a shorter page pushes the top edge down', () => {
    const resize = PANEL.slice(PANEL.indexOf('if (!sheetOpen) return undefined;'), PANEL.indexOf('}, [sheetOpen, sheetHeight, sheetH]);'));
    expect(resize).toContain('Animated.timing(sheetH, { toValue: sheetHeight, duration: PANEL_ANIM_MS, useNativeDriver: false })');
    // The height rides the page: the Crop mode from the live draft, the
    // stroke rows from the subtype.
    expect(PANEL).toContain('const contentHeight = !displaySub ? null : addPage ? emptyEffectHeight() : submenuHeight(displaySub, {');
    expect(PANEL).toContain('cropMode: framingForBar.mode,');
    // Nothing reserves the tallest page a selection can reach any more.
    expect(PANEL).not.toContain('typeMenuHeight');
  });

  it('a downward swipe on the sheet drops it; sideways swipes are left to the tab row', () => {
    const pan = PANEL.slice(PANEL.indexOf('const sheetPan = useRef('), PANEL.indexOf('// Fold the effect pages away'));
    // Claims only a clearly-downward drag…
    expect(pan).toContain('g.dy > 10 && g.dy > Math.abs(g.dx) * 1.5,');
    // …never while a slider is taking a value or a popover list is open…
    expect(pan).toContain('!fontSheetOpenRef.current && !pageScrollsRef.current && !isValueDragging() &&');
    // …follows the finger down and drops past the threshold, else springs back.
    expect(pan).toContain('sheetY.setValue(Math.max(0, g.dy));');
    expect(pan).toContain('if (swipeDismissDirection(g.dy) === 1) closeSheetRef.current();');
    // No page carousel: a sideways fling changes nothing.
    expect(pan).not.toContain('g.dx) > 10');
    expect(PANEL).not.toContain('runNavRef');
    expect(PANEL).not.toContain('navX');
  });

  it('dropping the sheet closes every page and forgets the ask; the panel hiding does the same', () => {
    expect(PANEL).toContain('const closeSheet = () => {\n    setSheetWanted(false);\n    dismissSubmenu();\n  };');
    expect(PANEL).toContain('if (!model.visible) closeSheetRef.current();');
  });

  it('reports the sheet’s height as the occlusion while it is up — it covers the panel', () => {
    expect(PANEL).toContain('const occludedPx = !model.visible ? 0 : sheetOpen ? sheetHeight : panelBox.height;');
  });

  it('keeps showing the last page through the slide down', () => {
    // Closed, the well keeps what it last showed so it doesn't empty as the
    // sheet drops; open with nothing yet, it shows what it is landing on.
    expect(PANEL).toContain('const displaySub: SubmenuKey | null = activeSub');
    expect(PANEL).toContain(': lastSubRef.current);');
  });

  it('the text tabs are named for their pages: Font, not the component’s "Type"', () => {
    expect(PANEL).toContain("{ key: 'font', label: 'Font', sub: 'font', onPress: () => openSubmenu('font') },");
    expect(PANEL).not.toContain("label: 'Type'");
  });

  it('the Font page carries no Font or Weight label — the pill and the segments name themselves', () => {
    const text = SRC('components', 'TextBar.tsx');
    expect(text).not.toContain('>Font</Text>');
    expect(text).not.toContain('label="Weight"');
    expect(text).toContain('accessibilityLabel={`Font: ${label}`}');
  });

  it('the Text page is the text itself — its colours and its Size — and leads the row', () => {
    const text = SRC('components', 'TextBar.tsx');
    const page = text.slice(text.indexOf("{page === 'text' ? ("), text.indexOf(") : isFont ? ("));
    expect(page).toContain('<ColorSliderRow');
    expect(page).toContain('label="Size"');
    // The ink comes FIRST: it is the text, where Size merely sets it.
    expect(page.indexOf('<ColorSliderRow')).toBeLessThan(page.indexOf('label="Size"'));
    // Size came OFF the Type page, where it sat under the weight row.
    const font = text.slice(text.indexOf('isFont ? ('), text.indexOf("page === 'spacing' ? ("));
    expect(font).not.toContain('label="Size"');
    expect(PANEL).toContain("model.showTextStyle ? ['text', 'font', 'spacing', 'align', ...effectPages, 'opacity', 'transform']");
    // …and the panel opens it through the same one flag the other text
    // pages ride, landing on it by default.
    expect(PANEL).toContain("else if (key === 'text' || key === 'font' || key === 'spacing' || key === 'align') {");
    expect(PANEL).toContain("const [textPage, setTextPage] = useState<TextPage>('text');");
    // …and it LEADS the tab row, in the order the pages come.
    expect(PANEL).toContain("{ key: 'text', label: 'Text', sub: 'text', onPress: () => openSubmenu('text') },");
    expect(PANEL.indexOf("key: 'text', label: 'Text'")).toBeLessThan(PANEL.indexOf("key: 'font', label: 'Font'"));
  });

  it('the Size slider reaches three times as far as it used to', () => {
    // 96pt was not big enough for a word meant to carry a page: the knob hit
    // the end and the only way on was to drag the box. The floor is
    // unchanged — small text was never the problem — so the whole widening
    // is at the top, and the host's own clamp (100 cells) still sits far
    // above it.
    const text = SRC('components', 'TextBar.tsx');
    expect(text).toContain('const SIZE_MIN = 0.5; // 8pt ÷ 16');
    expect(text).toContain('const SIZE_MAX = 18; // 288pt ÷ 16');
    // Both ends run through the same two constants, so widening the range is
    // this one edit and the knob and the value can't disagree about it.
    expect(text).toContain('value={(style.size - SIZE_MIN) / (SIZE_MAX - SIZE_MIN)}');
    expect(text).toContain('apply={(t, c) => set({ size: SIZE_MIN + t * (SIZE_MAX - SIZE_MIN) }, c)}');
  });

  it('the Spacing page is Char, Line and Bend on separate lines; Align is the two unlabelled alignment rows', () => {
    const text = SRC('components', 'TextBar.tsx');
    const spacing = text.slice(text.indexOf("page === 'spacing' ? ("), text.indexOf(') : (', text.indexOf("page === 'spacing' ? (")));
    for (const label of ['Char', 'Line', 'Bend']) expect(spacing).toContain(`label="${label}"`);
    expect(text).not.toContain('DualSliderRow');
    const align = text.slice(text.lastIndexOf(') : (\n          <>'), text.indexOf('</BarBody>'));
    expect(align).toContain('options={ALIGNS}');
    expect(align).toContain('options={VALIGNS}');
    expect(align).not.toContain('label="Align"');
    expect(align).not.toContain('label="Vertical"');
    expect(align).not.toContain('Bend');
    // …and the panel offers them as two tabs.
    expect(PANEL).toContain("{ key: 'spacing', label: 'Spacing', sub: 'spacing', onPress: () => openSubmenu('spacing') },");
  });

  it('text offers Type · Spacing · Align · Effects — no Edit tab; a tap on the text edits its content', () => {
    expect(PANEL).not.toContain("key: 'edit'");
    expect(PANEL).not.toContain('showEdit');
    // No tab fires an edit-the-content callback. (model.onEditOpenChange is
    // a different thing entirely: the sheet's own open state.)
    expect(PANEL).not.toContain('model.onEdit}');
    expect(PANEL).not.toContain('model.onEdit(');
    expect(SRC('adapter.ts')).not.toContain('showEdit');
    expect(SRC('adapter.ts')).not.toContain('onEdit(): void;');
  });

  it('the unlabelled Position row is set off from the row above it', () => {
    // Every row before it carries a caption, which is the space that
    // tells one row from the next; this one has none (Inside / Center /
    // Outside name themselves), so without the gap its cells sat flush
    // under the colour slider and read as part of that row.
    const border = SRC('components', 'BorderBar.tsx');
    expect(border).toContain('<View style={labelPosition ? undefined : styles.unlabelledRow}>');
    expect(border).toContain('unlabelledRow: { marginTop: 10 },');
    // Both pages that draw the row label-less — a shape's Stroke and an
    // image's Border — therefore get it.
    expect(PANEL).toContain('labelPosition={false}');
  });

  it('a word sticker offers Word (its Invert button) first, then Effects and Opacity', () => {
    // The tab is named for the OBJECT, as every other type's first tab
    // is (Image, Text, Stroke). "Card" named the white rectangle behind
    // the word — a part of the thing rather than the thing.
    expect(PANEL).toContain("{ key: 'card', label: 'Word', sub: 'card' as const, onPress: () => openSubmenu('card') }");
    expect(PANEL).toContain("{ key: 'effects', label: 'Effects', sub: 'effects', onPress: () => openSubmenu('effects') },");
    expect(PANEL).toContain("{ key: 'opacity', label: 'Opacity', sub: 'opacity', onPress: () => openSubmenu('opacity') },");
    expect(PANEL).toContain(": model.showInvert ? [...(cardable ? (['card'] as const) : []), ...effectPages, 'opacity']");
    // A sticker's opacity is its ink alpha, and its ink is its card
    // scheme's rather than a colour of its own — so its Opacity page is one
    // row: the host offers no fade picker for it, and the panel counts and
    // renders the second row on exactly that.
    expect(PANEL).toContain('showFade={!!model.onPickFadeColor}');
    // Its card scheme IS its colour, so Word leads its own tab row, and
    // the shared pages follow in the order every other type lists them.
    const sticker = PANEL.slice(PANEL.indexOf('} else if (model.showInvert) {'));
    expect(sticker.indexOf("label: 'Word'"))
      .toBeLessThan(sticker.indexOf('...effectSpecs()'));
    expect(sticker.indexOf('...effectSpecs()'))
      .toBeLessThan(sticker.indexOf("label: 'Opacity'"));
    // Invert is the page's one ACT, in the button the effect pages give
    // theirs — not a lit chip on a darkened row, which said "this is a
    // setting, currently off" about a thing that has no off.
    expect(PANEL).not.toContain("label: 'Invert', toggled: model.inverted");
    expect(PANEL).not.toContain("label: 'Invert', active: !!model.inverted");
    expect(PANEL).toContain('<EffectButton label="Invert" icon="invert-colors" onPress={() => model.onInvert?.()} />');
    // …and its open state is the panel's own, closed as any host page opens
    // and folded when the selection stops offering it.
    expect(PANEL).toContain('setLocalSub(isLocalSubmenu(key) ? key : null);');
    expect(PANEL).toContain('if (isLocalSubmenu(key)) return;');
    // …and folded by the ONE rule every page folds by: the tab row stops
    // listing 'card' (cardable goes false), so the page goes.
    expect(PANEL).toContain("...(cardable ? (['card'] as const) : []), ...effectPages, 'opacity']");
    // Opacity: the page an image opens, kept open for a sticker. Its second
    // row is FADE now (the Soften it replaced was a mask; this moves the
    // colours the object draws with — engine/fade.ts), and it stands exactly
    // when the host can serve its picker, with its height counted on the
    // same rule.
    expect(PANEL).toContain("'stroke' as const,\n          'opacity' as const,");
    expect(PANEL).toContain('showFade={!!model.onPickFadeColor}');
    expect(PANEL).toContain('opacityFade: !!model.onPickFadeColor,');
    const opacity = SRC('components', 'OpacityBar.tsx');
    expect(opacity).toContain('{showFade && onOpenFadePicker ? (');
    expect(opacity).toContain('label="Fade"');
    // No Soften CONTROL left (the comment explaining its removal says the
    // word, which is the one place it belongs).
    expect(opacity).not.toContain('label="Soften"');
    expect(opacity).not.toContain('edgeSoften');
    expect(opacity).not.toContain('showSoften');
  });

  it("the Fade target comes from the model, never the Opacity page's own draft", () => {
    // The target is picked in the full-screen colour picker, which leaves
    // the Opacity page open and its draft seeded — so a draft that owned
    // fadeColor would keep answering with the colour the page opened on
    // (white), show white in the trailing circle, and write white back over
    // the pick on the next drag of the Fade slider. Sliders from the draft,
    // colour from the model — the split the shadow's, border's and stroke's
    // colours already keep.
    expect(PANEL).toContain(
      'fadeColor: model.objectOpacity?.fadeColor ?? opacityDraft.fadeColor,',
    );
    expect(PANEL).not.toContain('opacityDraft ?? model.objectOpacity ?? DEFAULT_OPACITY_MODEL');
    // The ramp's NEAR end is the panel's OWN reading: the object's raw ink
    // (the model's) stood where the page opened it, toward the target of
    // the moment. Frozen at the open — a near end that chased the drag
    // would slide the ground out from under the thumb every frame — and
    // computed rather than reported, so re-picking the target mid-page
    // moves it correctly.
    expect(PANEL).toContain(
      'const fadeFrom = fadeInk ? fadeMix(fadeInk, fadeTarget, fadeBaseRef.current) : undefined;',
    );
    expect(PANEL).toContain('fadeFrom={fadeFrom}');
  });

  it('the Fade slider always opens at the left, on the object as it is', () => {
    // Fade is a walk from the object's colour to a target, and once walked
    // the object's colour IS where the walk ended: a slider still sitting
    // at 0.6 would point at a journey already made, over a track whose near
    // end is where it finished. So the page re-bases on every open — 0 on
    // the slider, the standing fade kept beside it — and the number the row
    // gives back is how much FURTHER.
    expect(PANEL).toContain('fadeBaseRef.current = open.fade;');
    expect(PANEL).toContain('setOpacityDraft({ ...open, fade: 0 });');
    // A fade is a linear mix, so the two compose exactly, which is what
    // makes the re-base free: open the page, drag back to the left, and the
    // object is precisely where it was. The arithmetic itself lives in
    // logic/opacityEdit, where node can check that identity.
    expect(PANEL).toContain(
      'model.onObjectOpacity?.({ ...o, fade: composeFade(fadeBaseRef.current, o.fade) }, committed);',
    );
  });

  it('the Endpoints page carries markers alone — no Caps row, and no plumbing left for one', () => {
    const ends = SRC('components', 'EndpointsBar.tsx');
    expect(ends).toContain('label="Start"');
    expect(ends).toContain('label="End"');
    // No Caps CONTROL (the comment explaining its removal may say the word).
    expect(ends).not.toContain('label="Caps"');
    expect(ends).not.toContain('showCaps');
    expect(ends).not.toContain('EndCapKind');
    expect(ends).not.toContain('DualSegmentedRow');
    expect(PANEL).not.toContain('svgHasEndCaps');
    expect(SRC('logic', 'submenuHeight.ts')).not.toContain('endpointCaps');
  });

  it('a polygonal shape rounds its corners on a Shape page; its Stroke page has no Radius row and an unlabelled Position row', () => {
    expect(PANEL).toContain("...(svgShapeable ? (['shape'] as const) : []),");
    expect(PANEL).toContain("const svgShapeable = !!model.showSvgOptions && !svgHidden.has('shape')\n    && svgHasShape(model.svgSubtype ?? 'stroke');");
    expect(PANEL).toContain(": action === 'shape' ? 'shape'");
    // The Shape page is the panel's own (like Color) and folds when the
    // subtype stops offering it — by the one rule, which reads the very
    // line above: no 'shape' in the row, no Shape page.
    expect(PANEL).toContain('if (!activeSubRef.current) return;');
    expect(PANEL).toContain('<ShapeBar');
    expect(PANEL).toContain('cornerRadius={model.strokeRadius ?? 0}');
    expect(PANEL).toContain('onCornerRadius={(r, committed) => model.onStrokeRadius?.(r, committed)}');
    const shape = SRC('components', 'ShapeBar.tsx');
    expect(shape).toContain('<RadiusRow cornerRadius={cornerRadius} onCornerRadius={onCornerRadius} />');
    // The Stroke page: Position's cells name themselves. Neither it nor the
    // image's Border page draws a Radius row any more — the page that owns
    // the rounding draws it (an image's Image page, a shape's Shape page),
    // so BorderBar has no such row at all.
    const stroke = PANEL.slice(PANEL.indexOf("} else if (displaySub === 'stroke') {"), PANEL.indexOf("} else if (shownHostPage && model.hostPages) {"));
    expect(stroke).toContain('labelPosition={false}');
    const border = SRC('components', 'BorderBar.tsx');
    expect(border).not.toContain('showRadius');
    expect(border).not.toContain('<RadiusRow');
    expect(border).toContain('export function RadiusRow(');
    expect(border).toContain("label={labelPosition ? 'Position' : undefined}");
    // Width, Dash, then Position: the line's own two properties together,
    // then where it sits against the edge (Position used to divide them).
    expect(border.indexOf('label="Dash"')).toBeLessThan(border.indexOf("'Position'"));
    expect(border.indexOf('label="Width"')).toBeLessThan(border.indexOf('label="Dash"'));
    // The image's Border page drops the label column too — Inside /
    // Center / Outside name themselves wherever the row is drawn, and this
    // was the last page that still spelled "Position" out. It rounds
    // nothing either.
    const imageBorder = PANEL.slice(PANEL.indexOf("} else if (displaySub === 'border') {"), PANEL.indexOf("} else if (displaySub === 'stroke') {"));
    expect(imageBorder).toContain('labelPosition={false}');
    expect(imageBorder).not.toContain('cornerRadius');
    // Both pages that draw the row pass it, so none is left labelled.
    expect(PANEL.match(/labelPosition=\{false\}/g)).toHaveLength(2);
    expect(PANEL).not.toContain('labelPosition={true}');
    // The label column costs no height either way — an unlabelled
    // SegmentedRow spans the row at the same ROW_SEGMENTED — so the
    // sheet's arithmetic is untouched by this.
    const eb = SRC('components', 'effectBar.tsx');
    expect(eb).toContain('segmentedRow: { flexDirection: \'row\', alignItems: \'center\', height: ROW_SEGMENTED }');
    expect(submenuHeight('border')).toBe(submenuHeight('border', { borderRows: { position: true } }));
  });

  it('a SegmentedRow given a height draws its control that tall, the row never shorter than ROW_SEGMENTED', () => {
    // A host's own page may want the control taller (DrawBots' collision
    // page); the sheet's pages pass none, so their arithmetic is untouched.
    const eb = SRC('components', 'effectBar.tsx');
    expect(eb).toContain('<View style={[styles.segmentedRow, height !== undefined && { height: Math.max(ROW_SEGMENTED, height) }]}>');
    expect(eb).toContain('<View style={[styles.segmented, height !== undefined && { height }]}>');
  });

  it('sub-tabs head their box as one solid line, edge to edge', () => {
    // A page with SECTIONS (Pattern's Tile / Symmetry / Stroke, Copies'
    // four faces) wears SectionTabs, not the inset SegmentedRow a property
    // uses: the cells meet with no gaps and no track padding, and the strip
    // cancels the holding box's top and side padding so it runs to its
    // edges instead of floating inside them.
    expect(BAR).toContain("sectionTabs: { flexDirection: 'row', height: ROW_SECTION_TABS, backgroundColor: SEG_TRACK }");
    expect(BAR).toContain('{ marginTop: -pad, marginHorizontal: -pad, marginBottom: pad - ROW_GAP }');
    // Only the OUTER corners round, to whichever box holds the strip; the
    // seams between cells stay square, which is what makes it one line.
    expect(BAR).toContain('i === 0 && { borderTopLeftRadius: radius }');
    expect(BAR).toContain('i === last && { borderTopRightRadius: radius }');
    expect(BAR).toContain('sectionTab: { flex: 1');
    expect(BAR).not.toContain('sectionTab: { flex: 1, paddingVertical');
    // The strip puts the cancelled top padding back UNDER itself, so the
    // first control keeps its normal inset and the page stands exactly one
    // ROW_GAP shorter than the inset row it replaced.
    expect(SECTION_TABS_ROW).toBe(ROW_SECTION_TABS - ROW_GAP);
    // …which is the number both boxes that head with one are measured by.
    expect(submenuHeight('svgPattern', { svgPatternSection: 'symmetry' })).toBe(
      CONTENT_PAD * 2 + SECTION_TABS_ROW + ROW_GAP + PATTERN_SYMMETRY_GRID + BAR_CUSHION,
    );
    const copiesBox = rowGroupHeight([SECTION_TABS_ROW, ROW_SLIDER, ROW_SLIDER]);
    expect(copiesBox).toBe(GROUP_PAD * 2 + ROW_SECTION_TABS + ROW_SLIDER * 2 + ROW_GAP);
  });

  it('a tab that opens a page opens it — it never toggles the page closed', () => {
    // The old options toggled their bar; a lit tab pressed again stays lit.
    expect(PANEL).not.toContain('toggleShadow');
    expect(PANEL).not.toContain('toggleCrop');
    expect(PANEL).toContain("{ key: 'effects', label: 'Effects', sub: 'effects', onPress: () => openSubmenu('effects') },");
    expect(PANEL).toContain("onPress: () => openSubmenu(opt.action as SubmenuKey),");
  });
});
