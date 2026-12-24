// The host-page seam's two words to the panel that no row carries
// (stage 7a of docs/shared-editor.md): an element that is its OWN BOX,
// and the host hearing which of its pages is up.
//
// The panel is RN with no test renderer here, so both are pinned at the
// source, as every screen fact in this package is.
import { readFileSync } from 'fs';
import { join } from 'path';

const SRC = join(__dirname, '..');
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), 'utf8');

const BAR = read('components', 'HostPageBar.tsx');
const PANEL = read('components', 'ObjectPropertiesPanel.tsx');
const ADAPTER = read('adapter.ts');

describe('a host element that is its own box (HostPage.element.bare)', () => {
  it('is declared beside the element, once', () => {
    expect(ADAPTER).toContain('element?: { node: React.ReactNode; height: number; scrolls?: boolean; bare?: boolean };');
  });

  it('stands alone in the well’s place — no body of rows round it', () => {
    // The Copies page's arrangement: a RowGroup inside a BarBody inside
    // the well framed the box twice. Any other element keeps its body.
    expect(BAR).toContain('if (page.element) return page.element.bare ? <>{page.element.node}</> : <BarBody>{page.element.node}</BarBody>;');
  });

  it('is drawn with no well, and measured with none, off the one flag', () => {
    // The sheet's well and the height arithmetic read the same field, so a
    // page cannot be measured one way and drawn the other (the rule
    // pageIsWelled already keeps for the panel's own pages).
    expect(PANEL).toContain('welled={!displaySub || (shownHostPage ? !shownHostPage.element?.bare : pageIsWelled(displaySub))}');
    expect(PANEL).toContain('bare: shownHostPage.element?.bare,');
  });
});

describe('the host hears which of its pages is up (HostPagesModel.onPageChange)', () => {
  it('is an optional word on the model, keyed by the page', () => {
    expect(ADAPTER).toContain('onPageChange?(page: string | null): void;');
  });

  it('is read off the OPEN page, which goes null the instant the sheet closes', () => {
    // Not `displaySub`: that keeps the last page through the slide down,
    // and a host dropping a base when its page goes would hear nothing.
    expect(PANEL).toContain('const openHostPage = activeSub ? hostPageOfSubmenu(activeSub) : null;');
    // …through a ref, so a model rebuilt every render never re-fires it.
    expect(PANEL).toMatch(/useEffect\(\(\) => \{\s*hostPagesRef\.current\?\.onPageChange\?\.\(openHostPage\);\s*\}, \[openHostPage\]\);/);
  });
});

describe('the panel’s own Opacity rows on a host page (the slider’s checker, the fade row)', () => {
  it('declares a checker on the slider and a fade row beside the hue row', () => {
    expect(ADAPTER).toContain("| { kind: 'slider'; key: string; label: string; value: number; readout: string; checker?: boolean }");
    expect(ADAPTER).toContain("| { kind: 'fade'; key: string; label: string; value: number; color: RGBLike; from?: RGBLike }");
  });

  it('hands a slider’s checker to the row the panel’s Opacity pages draw', () => {
    expect(BAR).toMatch(/<SliderRow\s+label=\{row\.label\}\s+value=\{row\.value\}\s+checker=\{row\.checker\}/);
  });

  it('draws a fade row as the Opacity page’s Fade row, reporting under its own key', () => {
    const fade = BAR.slice(BAR.indexOf("case 'fade':"), BAR.indexOf("case 'stroke':", BAR.indexOf("case 'fade':")));
    expect(fade).toContain('<FadeSliderRow');
    expect(fade).toContain('color={row.color}');
    expect(fade).toContain('from={row.from}');
    expect(fade).toContain('apply={(t, committed) => model.onRowSlider?.(page, row.key, t, committed)}');
    expect(fade).toContain('onOpenPicker={() => model.onPickColor?.(page, row.key)}');
  });
});

describe('a line a host never dashes (the stroke row with no dash)', () => {
  const BORDER = read('components', 'BorderBar.tsx');

  it('leaves its dash out, and has no Dash row', () => {
    expect(ADAPTER).toContain("| { kind: 'stroke'; key: string; width: number; dash?: number; color?: RGBLike }");
    expect(BAR).toContain('showDash={row.dash !== undefined}');
    expect(BORDER).toContain('{showDash ? (');
    expect(BORDER).toContain('showDash = true');
  });

  it('reports its Width alone, and a dashed one both, from the one bar', () => {
    expect(BAR).toContain('row.dash === undefined ? { width } : { width, dash }');
    // A page of rows lays the very row an element of a host's does.
    expect(BAR.match(/<BorderBar/g)).toHaveLength(1);
  });
});

describe('a line of words on a host page (the note row)', () => {
  it('is declared with the lines its host wrote it to fill, and a warning tone', () => {
    expect(ADAPTER).toContain("| { kind: 'note'; key: string; text: string; lines?: number; tone?: 'warn' }");
  });

  it('draws its words, cut at the lines the sheet stands tall for', () => {
    expect(BAR).toContain("<NoteRow text={row.text} lines={row.lines} warn={row.tone === 'warn'} />");
  });
});

describe('the host’s own buttons on the common row (hostCommonActions)', () => {
  it('is an optional list beside the actions a selection withholds', () => {
    expect(ADAPTER).toContain('hostCommonActions?: readonly HostCommonAction[];');
  });

  it('stands after Lock and before Properties, lit while what it turns on is on', () => {
    const row = PANEL.slice(PANEL.indexOf('const row1: React.ReactNode[] = ['), PANEL.indexOf('const hiddenCommon = '));
    const own = row.indexOf('(model.hostCommonActions ?? []).map(');
    expect(own).toBeGreaterThan(row.indexOf('key="lock"'));
    expect(own).toBeLessThan(row.indexOf('key="properties"'));
    expect(row).toContain('iconColor={a.on ? STATE_ACTIVE : undefined}');
    expect(row).toContain('pressed={a.on}');
    // Its key cannot be one of the row's own, so no withheld action takes it away.
    expect(row).toContain('key={`host:${a.key}`}');
  });

  it('wears its word under the icon where the host asks (hostCommonWords; DrawBots report e3a86fc8)', () => {
    expect(ADAPTER).toContain('hostCommonWords?: boolean;');
    const row = PANEL.slice(PANEL.indexOf('const row1: React.ReactNode[] = ['), PANEL.indexOf('const hiddenCommon = '));
    // The host's buttons and Properties, and nothing else on the row: the
    // universal buttons stay bare icons.
    expect(row.split('word={model.hostCommonWords}').length - 1).toBe(2);
    expect(row).toMatch(/key="properties"[^\n]*word=\{model\.hostCommonWords\}/);
    expect(row).not.toMatch(/key="(rotate|flipH|flipV|copy|delete)"[^\n]*word=/);
    // Under the icon, in the icon's own colour (lit with it), two lines at
    // most, within the row's 48 (28 + 2 × 10).
    expect(PANEL).toContain('<Text style={[styles.gridWord, { color: iconColor ?? ICON_COLOR }]} numberOfLines={2}>{label}</Text>');
    expect(PANEL).toContain("gridButton: { flex: 1, height: 48, alignItems: 'center', justifyContent: 'center' },");
    expect(PANEL).toContain("gridWord: { fontSize: 9, lineHeight: 10, textAlign: 'center', paddingHorizontal: 2 },");
    // Under a mouse a worded cell is wider than the bare square, so no word
    // is cut short.
    expect(PANEL).toContain('word && styles.gridButtonFineWord,');
    expect(PANEL).toContain('gridButtonFineWord: { maxWidth: FINE_POINTER_WORD_BUTTON_PX },');
  });
});
