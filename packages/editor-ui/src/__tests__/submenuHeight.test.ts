import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  BAR_CUSHION, CONTENT_PAD, editSheetHeight, HINT_HEIGHT, hostPageOfSubmenu, hostRowShape, hostRowsHeight,
  hostSubmenu, NOTE_LINE, pageIsWelled, ROW_GAP, ROW_PILL, ROW_SEGMENTED, ROW_SLIDER, SHADOW_PAD_SIZE,
  SHEET_CONTENT_TOP, SHEET_EDGE_CLEAR, SHEET_PAD_BOTTOM, SHEET_PAD_TOP, SHEET_REMOVE, SHEET_TABS,
  sheetBottomInset, SLIDER_CONTROL, SLIDER_LABEL, SLIDER_LABEL_GAP, submenuHeight, SubmenuKey,
} from '../logic/submenuHeight';
import type { HostRowModel } from '../adapter';
import { svgStrokeRows } from '../logic/svgEdit';

/** The content area's chrome around any page: its padding and the cushion. */
const CHROME = CONTENT_PAD * 2 + BAR_CUSHION;
/** What a page of `rows` should measure, beside an aside `aside` tall (0 for
 *  a page with none): the taller of the two, in the chrome. */
const pageOf = (rows: number[], aside = 0) =>
  CHROME + Math.max(rows.reduce((a, b) => a + b, 0) + (rows.length - 1) * ROW_GAP, aside);

describe('submenuHeight (a page’s content area)', () => {
  test('a page is its chrome plus its rows and their gaps', () => {
    // Opacity is the plain case: two sliders, nothing conditional, no aside.
    expect(submenuHeight('opacity')).toBe(pageOf([ROW_SLIDER, ROW_SLIDER]));
  });

  test('the Opacity page drops its Fade row for a selection with no colour to fade', () => {
    // A paint island is raster brushwork: no fill, no border, no stroke, so
    // the row has nothing to interpolate and the page is one slider tall.
    expect(submenuHeight('opacity', { opacityFade: false })).toBe(pageOf([ROW_SLIDER]));
    expect(submenuHeight('opacity', { opacityFade: true })).toBe(submenuHeight('opacity'));
  });

  test('the Endpoints page is a marker row per end — there is no Caps row to count', () => {
    expect(submenuHeight('endpoints')).toBe(pageOf([ROW_SEGMENTED, ROW_SEGMENTED]));
  });

  test('the two colour-only pages: a frame’s Background is one hue row, a sticker’s Card one chip', () => {
    expect(submenuHeight('background')).toBe(pageOf([ROW_SLIDER]));
    expect(submenuHeight('card')).toBe(pageOf([ROW_SEGMENTED]));
  });

  test('a page counts its own hue row — exactly when the host has that colour to write', () => {
    // The shared Color page is gone: a colour is a row of the page that owns
    // the thing it colours, so each page grows a slider row for it.
    expect(submenuHeight('svgFill')).toBe(pageOf([ROW_SLIDER]));
    expect(submenuHeight('svgFill', { svgFillColor: true })).toBe(pageOf([ROW_SLIDER, ROW_SLIDER]));
    // …and the hint under it where the row is drawn disabled (the host's
    // svgFillColorNote).
    expect(submenuHeight('svgFill', { svgFillColor: true, svgFillColorNote: true }))
      .toBe(pageOf([ROW_SLIDER, HINT_HEIGHT, ROW_SLIDER]));
    // Width, Dash, (Color), Position — and no Radius: rounding is the
    // object's, so an image rounds itself on its Image page.
    expect(submenuHeight('border')).toBe(pageOf([ROW_SLIDER, ROW_SLIDER, ROW_SEGMENTED]));
    expect(submenuHeight('border', { borderRows: { position: true, color: true } }))
      .toBe(pageOf([ROW_SLIDER, ROW_SLIDER, ROW_SLIDER, ROW_SEGMENTED]));
    // An effect page's rows only outgrow its offset pad once the colour row
    // joins them — three sliders are exactly the pad's height.
    expect(submenuHeight('shadow', { effectColor: true }))
      .toBeGreaterThan(submenuHeight('shadow'));
  });

  test('the Text pages: Text is its colours and Size, Type two rows, Spacing three sliders, Align two segmented rows', () => {
    // The text's own page: its ink, then the Size that sets it.
    expect(submenuHeight('text')).toBe(pageOf([ROW_SLIDER]));
    expect(submenuHeight('text', { textColor: true })).toBe(pageOf([ROW_SLIDER, ROW_SLIDER]));
    // Size came off Type onto it, beside the ink it sizes.
    expect(submenuHeight('font')).toBe(pageOf([ROW_PILL, ROW_SEGMENTED]));
    // Char, Line and Bend each on a line of their own.
    expect(submenuHeight('spacing')).toBe(pageOf([ROW_SLIDER, ROW_SLIDER, ROW_SLIDER]));
    expect(submenuHeight('align')).toBe(pageOf([ROW_SEGMENTED, ROW_SEGMENTED]));
  });

  test('the Tint page grows a row per gradient feature', () => {
    const solid = submenuHeight('tint', { tintType: 'solid' });
    const radial = submenuHeight('tint', { tintType: 'radial' });
    const linear = submenuHeight('tint', { tintType: 'linear' });
    // Radial adds the stop editor; linear adds the angle slider on top.
    expect(radial - solid).toBe(ROW_PILL + ROW_GAP);
    expect(linear - radial).toBe(ROW_SLIDER + ROW_GAP);
  });

  test('the Fill page is solid-only: one fixed row, deaf to any tint type', () => {
    // No context feeds it — a mid-gradient image tint doesn't grow it.
    expect(submenuHeight('svgFill', { tintType: 'linear' }))
      .toBe(submenuHeight('svgFill'));
    // …which keeps it strictly shorter than the full Tint page.
    expect(submenuHeight('svgFill'))
      .toBeLessThan(submenuHeight('tint', { tintType: 'solid' }));
  });

  test('the Stroke page drops the rows a subtype has no answer for, and never has Radius', () => {
    // A line has no stroke position: Width + Dash only.
    const line = submenuHeight('stroke', { strokeRows: svgStrokeRows('line') });
    expect(line).toBe(pageOf([ROW_SLIDER, ROW_SLIDER]));
    // A rectangle adds Position, last — its corner Radius is the Shape
    // page's.
    const rect = submenuHeight('stroke', { strokeRows: svgStrokeRows('rectangle') });
    expect(rect).toBe(pageOf([ROW_SLIDER, ROW_SLIDER, ROW_SEGMENTED]));
    expect(rect).toBeGreaterThan(line);
    expect(submenuHeight('shape')).toBe(pageOf([ROW_SLIDER]));
  });

  test('the Crop page counts the rows its mode brings — and nothing else', () => {
    // The mode row, then the mode's own rows. No resolution caption, no
    // Replace row: both came off the page.
    expect(submenuHeight('crop', { cropMode: 'crop' })).toBe(pageOf([ROW_SEGMENTED, ROW_SEGMENTED, ROW_SLIDER]));
    // Fill is the Zoom slider alone: its "drag the artwork" hint came off.
    expect(submenuHeight('crop', { cropMode: 'fill' })).toBe(pageOf([ROW_SEGMENTED, ROW_SLIDER]));
    expect(submenuHeight('crop', { cropMode: 'fit' })).toBe(pageOf([ROW_SEGMENTED, ROW_SLIDER, HINT_HEIGHT]));
    expect(submenuHeight('crop', { cropMode: 'tile' })).toBe(pageOf([ROW_SEGMENTED, ROW_SLIDER, ROW_SLIDER]));
    // A live mode switch resizes the page.
    expect(submenuHeight('crop', { cropMode: 'tile' })).not.toBe(submenuHeight('crop', { cropMode: 'fill' }));
  });

  test('an effect page is its three sliders, the offset pad the SQUARE beside them', () => {
    expect(submenuHeight('shadow'))
      .toBe(pageOf([Math.max(ROW_SLIDER * 3 + ROW_GAP * 2, SHADOW_PAD_SIZE)]));
    // The Effects page itself is the three Add / Remove buttons, one row —
    // and BARE: no well behind them, so none of the well's padding either.
    expect(pageIsWelled('effects')).toBe(false);
    expect(submenuHeight('effects')).toBe(ROW_SEGMENTED + BAR_CUSHION);
    // The pad is exactly as tall as the three rows it stands against, and
    // square — a direction chooser has to read the same distance on both
    // axes, and a smaller square in a taller column read as squat. Derived
    // from the rows, so neither can drift from the other.
    expect(SHADOW_PAD_SIZE).toBe(ROW_SLIDER * 3 + ROW_GAP * 2);
    // …which leaves the page exactly as tall as its rows: the pad fills the
    // column rather than setting a floor above it. And so a GLOW face —
    // the same rows with the pad gone — stands at exactly the same height,
    // which is why the sheet never moves as the chooser is pressed.
    expect(submenuHeight('shadow'))
      .toBe(pageOf([ROW_SLIDER, ROW_SLIDER, ROW_SLIDER]));
    expect(submenuHeight('glowOuter')).toBe(submenuHeight('shadow'));
    expect(submenuHeight('glowInner')).toBe(submenuHeight('shadow'));
    const effects = readFileSync(resolve(__dirname, '..', 'components', 'effectBar.tsx'), 'utf8');
    expect(effects).toContain('width: SHADOW_PAD_SIZE, height: SHADOW_PAD_SIZE,');
  });

  test('a slider row is its caption, the gap under it, and the control line', () => {
    expect(ROW_SLIDER).toBe(SLIDER_LABEL + SLIDER_LABEL_GAP + SLIDER_CONTROL);
    // The control line holds the pill track with a hair to spare for the
    // thumb's ring and shadow — read from the Slider's source, since the
    // component can't be imported here.
    const slider = readFileSync(resolve(__dirname, '..', 'components', 'Slider.tsx'), 'utf8');
    const track = Number(/export const SLIDER_TRACK = (\d+);/.exec(slider)?.[1]);
    expect(track).toBeGreaterThan(0);
    expect(SLIDER_CONTROL).toBeGreaterThanOrEqual(track);
    expect(SLIDER_CONTROL - track).toBeLessThanOrEqual(6);
  });

  test('the Layout page grows the Arrange row only when Grid is wired up', () => {
    const aligns = pageOf([ROW_SEGMENTED, ROW_SEGMENTED]);
    expect(submenuHeight('layout')).toBe(aligns);
    expect(submenuHeight('layout', { layoutHasGrid: false })).toBe(aligns);
    expect(submenuHeight('layout', { layoutHasGrid: true }))
      .toBe(aligns + ROW_SEGMENTED + ROW_GAP);
  });

  test('every page reports a real height, not a fallback', () => {
    // A key with no case would fall through; each of these is a whole page,
    // so none may come back as bare chrome — at least one row (a word
    // sticker's Card page, one chip, is the shortest real page).
    const ALL: SubmenuKey[] = [
      'tint', 'crop', 'effects', 'shadow', 'glowOuter', 'glowInner', 'border', 'opacity',
      'font', 'spacing', 'align', 'stroke', 'svgFill', 'endpoints', 'transform', 'offset', 'layout', 'shape',
      'background', 'card',
      'patternTiles', 'patternTools', 'patternSymmetry',
    ];
    for (const key of ALL) {
      // …counted against that page's own chrome: a page drawn with no well
      // pays none of the well's padding (pageIsWelled).
      const chrome = pageIsWelled(key) ? CHROME : BAR_CUSHION;
      expect([key, submenuHeight(key) >= chrome + ROW_SEGMENTED]).toEqual([key, true]);
    }
  });

  test('defaults to the shortest reading when a page is undescribed', () => {
    // An unopened Tint is solid; an unopened Crop is Fill.
    expect(submenuHeight('tint')).toBe(submenuHeight('tint', { tintType: 'solid' }));
    expect(submenuHeight('crop')).toBe(submenuHeight('crop', { cropMode: 'fill' }));
  });

  test('the page metrics are the ones the layouts draw with', () => {
    // The well's padding and the aside column are laid out from these same
    // constants (effectBar.tsx / EditSheet.tsx), so the arithmetic can't
    // drift from the layout it predicts.
    const bar = readFileSync(resolve(__dirname, '..', 'components', 'effectBar.tsx'), 'utf8');
    expect(bar).toMatch(/body: \{[^}]*gap: ASIDE_GAP/);
    expect(bar).toMatch(/rows: \{ gap: ROW_GAP \}/);
    const sheet = readFileSync(resolve(__dirname, '..', 'components', 'EditSheet.tsx'), 'utf8');
    expect(sheet).toMatch(/well: \{[^}]*padding: CONTENT_PAD/s);
    const effects = readFileSync(resolve(__dirname, '..', 'components', 'EffectsBar.tsx'), 'utf8');
    expect(effects).toContain('const PAD_SIZE = SHADOW_PAD_SIZE;');
  });
});

describe('editSheetHeight (the sheet around a page)', () => {
  // No title over the tabs: the sheet opens straight on its tab row.
  const HEAD = SHEET_PAD_TOP + SHEET_TABS;

  test('a sheet with a page showing is its tabs, the well, and the bottom padding', () => {
    const content = submenuHeight('opacity');
    expect(editSheetHeight(content))
      .toBe(HEAD + SHEET_CONTENT_TOP + content + sheetBottomInset());
  });

  test('each page stands only as tall as it needs — the sheet resizes between tabs', () => {
    // An image's Crop (Fill mode) and Border pages are different heights,
    // and the sheet is different with them: nothing is reserved for the
    // tallest page a selection can reach.
    const crop = editSheetHeight(submenuHeight('crop', { cropMode: 'fill' }));
    const border = editSheetHeight(submenuHeight('border'), { removable: true });
    expect(crop).not.toBe(border);
    expect(border - crop).toBe(submenuHeight('border') - submenuHeight('crop', { cropMode: 'fill' }) + SHEET_REMOVE);
  });

  test('a removable page adds the Remove line; an absent one adds nothing', () => {
    const content = submenuHeight('shadow');
    expect(editSheetHeight(content, { removable: true }) - editSheetHeight(content)).toBe(SHEET_REMOVE);
    expect(editSheetHeight(content, { removable: false })).toBe(editSheetHeight(content));
  });

  test('a sheet with no page (every tab an action) is the tabs alone', () => {
    expect(editSheetHeight(null)).toBe(HEAD + sheetBottomInset());
    // Remove means nothing without a page under it.
    expect(editSheetHeight(null, { removable: true })).toBe(editSheetHeight(null));
  });

  test('pads the device’s bottom inset under its last line', () => {
    const grew = 34 - SHEET_EDGE_CLEAR;
    expect(editSheetHeight(null, { safeBottom: 34 })).toBe(editSheetHeight(null) + grew);
    const content = submenuHeight('border');
    expect(editSheetHeight(content, { removable: true, safeBottom: 34 }))
      .toBe(editSheetHeight(content, { removable: true }) + grew);
  });

  // A page's last row is often a DRAGGABLE one now — the Fill page's Color,
  // and the Stroke page's wherever no Position row follows it (every
  // pattern). A drag that starts in the screen's bottom edge band is taken
  // by the system before the page sees it, so a device that reports NO
  // bottom inset left that row visible and immovable.
  test('the last row clears the screen’s edge even where the device reports no inset', () => {
    expect(sheetBottomInset(0)).toBe(SHEET_PAD_BOTTOM + SHEET_EDGE_CLEAR);
    expect(sheetBottomInset()).toBe(sheetBottomInset(0));
    // A smaller inset than the band is raised to it…
    expect(sheetBottomInset(10)).toBe(SHEET_PAD_BOTTOM + SHEET_EDGE_CLEAR);
    // …and a home indicator's own inset, which already clears it, stands.
    expect(sheetBottomInset(34)).toBe(SHEET_PAD_BOTTOM + 34);
  });

  test('the sheet metrics are the ones EditSheet lays out with', () => {
    const sheet = readFileSync(resolve(__dirname, '..', 'components', 'EditSheet.tsx'), 'utf8');
    expect(sheet).toMatch(/sheet: \{\s*paddingTop: SHEET_PAD_TOP/);
    expect(sheet).toContain('paddingBottom: sheetBottomInset(safeBottom)');
    expect(sheet).toMatch(/tabs: \{ height: SHEET_TABS, marginHorizontal: -SHEET_PAD_HORIZONTAL \}/);
    expect(sheet).toMatch(/well: \{\s*marginTop: SHEET_CONTENT_TOP/);
    expect(sheet).toMatch(/removeRow: \{ height: SHEET_REMOVE/);
  });
});

describe('a host page', () => {
  it('stands one segmented row tall with no rows, so the sheet is never empty', () => {
    expect(submenuHeight('host:anything')).toBe(submenuHeight('host:anything', { hostPage: { rows: [] } }));
    expect(submenuHeight('host:anything', { hostPage: { rows: [{ kind: 'segmented' }] } })).toBe(submenuHeight('host:anything'));
  });

  it('grows by a slider row for each slider, hue row and fade row the host lists', () => {
    const bare = submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'switch' }] } });
    expect(submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'switch' }, { kind: 'slider' }, { kind: 'color' }] } }))
      .toBe(bare + 2 * (ROW_SLIDER + ROW_GAP));
    expect(submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'switch' }, { kind: 'fade' }] } }))
      .toBe(bare + ROW_SLIDER + ROW_GAP);
  });

  it('grows by a line for each line a note was written to fill', () => {
    const bare = submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'switch' }] } });
    expect(submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'switch' }, { kind: 'note' }] } })).toBe(bare + NOTE_LINE + ROW_GAP);
    expect(submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'switch' }, { kind: 'note', lines: 2 }] } }))
      .toBe(bare + 2 * NOTE_LINE + ROW_GAP);
    expect(hostRowShape({ kind: 'note', key: 'n', text: 'Keeps them.', lines: 2 })).toEqual({ kind: 'note', lines: 2 });
  });

  it('counts a stroke row as the Border page’s Width and Dash, and its hue row when it carries a colour', () => {
    const one = submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'stroke' }] } });
    expect(one).toBe(submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'slider' }, { kind: 'slider' }] } }));
    expect(submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'stroke', colored: true }] } })).toBe(one + ROW_SLIDER + ROW_GAP);
  });

  it('stands at the height the host declares for its own element, whatever its rows', () => {
    const element = submenuHeight('host:processes', { hostPage: { elementHeight: 300 } });
    expect(element).toBe(submenuHeight('host:processes', { hostPage: { elementHeight: 300, rows: [{ kind: 'slider' }] } }));
    expect(submenuHeight('host:processes', { hostPage: { elementHeight: 310 } })).toBe(element + 10);
  });

  it('counts no well round an element that is its own box (bare), like the Copies page', () => {
    // A bare element pays none of the well's padding — there is no well —
    // just the cushion: the Copies page's own arithmetic (bareArea), so a
    // host's boxed page stands exactly as the panel's would.
    const welled = submenuHeight('host:joints', { hostPage: { elementHeight: 120 } });
    const bare = submenuHeight('host:joints', { hostPage: { elementHeight: 120, bare: true } });
    expect(bare).toBe(120 + BAR_CUSHION);
    expect(welled).toBe(bare + CONTENT_PAD * 2);
    // …and the flag means nothing to a page of rows.
    expect(submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'slider' }], bare: true } }))
      .toBe(submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'slider' }] } }));
  });

  it('reads a row’s shape off the very model it renders', () => {
    expect(hostRowShape({ kind: 'slider', key: 'k', label: 'K', value: 0.5, readout: '1' })).toEqual({ kind: 'slider', colored: false });
    expect(hostRowShape({ kind: 'stroke', key: 'pen', width: 1, dash: 0 })).toEqual({ kind: 'stroke', colored: false });
    expect(hostRowShape({ kind: 'stroke', key: 'pen', width: 1, dash: 0, color: { r: 0, g: 0, b: 0 } })).toEqual({ kind: 'stroke', colored: true });
    expect(hostRowShape({ kind: 'stroke', key: 'pen', width: 1 })).toEqual({ kind: 'stroke', colored: false, dashless: true });
  });

  it('counts no Dash for a stroke row that has none', () => {
    const page = (row: { colored?: boolean; dashless?: boolean }) => submenuHeight('host:pen', { hostPage: { rows: [{ kind: 'stroke', ...row }] } });
    // Width and Color stand as high as Width and Dash, and Width alone a row less.
    expect(page({ colored: true, dashless: true })).toBe(page({}));
    expect(page({}) - page({ dashless: true })).toBe(page({ colored: true }) - page({}));
  });

  it('says how high some rows stand by themselves, for a host’s element that draws them', () => {
    const rows: HostRowModel[] = [
      { kind: 'note', key: 'n', text: 'Words.' },
      { kind: 'stroke', key: 'pen', width: 1, color: { r: 0, g: 0, b: 0 } },
      { kind: 'actions', key: 'back', options: [{ value: 'back', label: 'Back' }] },
    ];
    // Boxed as an element, they are the page the same rows are.
    expect(submenuHeight('host:pen', { hostPage: { elementHeight: hostRowsHeight(rows) } }))
      .toBe(submenuHeight('host:pen', { hostPage: { rows: rows.map(hostRowShape) } }));
  });

  it('is routed under its own key, prefixed so it can never collide with the panel’s pages', () => {
    expect(hostSubmenu('pen')).toBe('host:pen');
    expect(hostPageOfSubmenu('host:pen')).toBe('pen');
    expect(hostPageOfSubmenu('stroke')).toBeNull();
  });
});
