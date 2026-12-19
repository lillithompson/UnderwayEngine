import { readFileSync } from 'fs';
import { resolve } from 'path';
import { pageIsWelled, submenuHeight } from '../logic/submenuHeight';
import { svgEditOptions, SVG_EDIT_OPTIONS } from '../logic/svgEdit';
import {
  DEFAULT_OFFSET, RING_GAP_MAX, RING_GAP_MIN, RINGS_MAX, RINGS_MIN, offsetFor, offsetSeededFrom,
  parseStickyOffset, rememberedOffset, ringGap, ringsFitNote,
} from '../logic/offset';

// The Offset page (report db7f56dd): the Copies page's box and button, with
// rings off the shape's edge in place of copies.

const read = (file: string) => readFileSync(resolve(__dirname, '..', 'components', file), 'utf8');

describe('the Offset option', () => {
  it('stands beside Copies on every vector, where the host lays the rings', () => {
    for (const subtype of Object.keys(SVG_EDIT_OPTIONS) as (keyof typeof SVG_EDIT_OPTIONS)[]) {
      expect(svgEditOptions(subtype, { offset: true }).slice(-2).map((o) => [o.action, o.label]))
        .toEqual([['transform', 'Copies'], ['offset', 'Offset']]);
      expect(svgEditOptions(subtype).some((o) => o.action === 'offset')).toBe(false);
    }
    expect(svgEditOptions('circle', { offset: true, hidden: ['offset'] }).some((o) => o.action === 'offset')).toBe(false);
  });

  it('is the Copies page’s size, and its own box', () => {
    expect(submenuHeight('offset', {})).toBe(submenuHeight('transform', {}));
    expect(pageIsWelled('offset')).toBe(false);
  });
});

describe('the settings', () => {
  it('open on no rings, a cell apart, outside', () => {
    expect(DEFAULT_OFFSET).toEqual({ count: 0, side: 'outside', distance: 1, finalFade: 0, finalOpacity: 1 });
    expect([RINGS_MIN, RINGS_MAX]).toEqual([0, 24]);
  });

  it('keep the distance to tenths inside its range', () => {
    expect(ringGap(1.2345)).toBe(1.2);
    expect(ringGap(0)).toBe(RING_GAP_MIN);
    expect(ringGap(99)).toBe(RING_GAP_MAX);
  });

  it('remember everything but the count, over the object’s own ink', () => {
    const sticky = rememberedOffset(rememberedOffset({}, { count: 6 }), { side: 'inside', count: 2 });
    expect(sticky).toEqual({ side: 'inside' });
    expect(offsetSeededFrom({ opacity: 0.4 }, sticky))
      .toEqual({ count: 0, side: 'inside', distance: 1, finalFade: 0, finalOpacity: 0.4 });
  });

  it('read back only what is sound', () => {
    expect(parseStickyOffset('x')).toBeNull();
    expect(parseStickyOffset({ side: 'up', distance: 400, finalFade: -1, finalOpacity: NaN, count: 9 }))
      .toEqual({ distance: RING_GAP_MAX, finalFade: 0 });
  });

  it('offset a path with no inside outside, whatever is remembered', () => {
    const inside = { ...DEFAULT_OFFSET, side: 'inside' as const };
    expect(offsetFor(inside, false).side).toBe('outside');
    expect(offsetFor(inside, true)).toBe(inside);
  });

  it('say when fewer rings fit than were asked for', () => {
    expect(ringsFitNote(5, undefined)).toBeNull();
    expect(ringsFitNote(5, 5)).toBeNull();
    expect(ringsFitNote(5, 3)).toBe('Only 3 fit inside at this distance.');
    expect(ringsFitNote(5, 1)).toBe('Only 1 fits inside at this distance.');
    expect(ringsFitNote(5, 0)).toBe('None fit inside at this distance.');
  });
});

describe('the page', () => {
  const SRC = read('OffsetBar.tsx');
  const PANEL = read('ObjectPropertiesPanel.tsx');

  it('has three tabs, Copies, Offset and Color, and Create', () => {
    expect([...SRC.matchAll(/value: '(\w+)' as const, label: '(\w+)'/g)].map((m) => m[2]))
      .toEqual(['Copies', 'Offset', 'Color', 'Outside', 'Inside']);
    expect(SRC).toContain('<EffectButton label="Create" onPress={() => onCreate(offsetFor(draft, encloses))} />');
  });

  it('reports its draft live, and null as it goes', () => {
    expect(SRC).toContain('previewRef.current?.(offsetFor(draft, encloses)); }, [draft, encloses]);');
    expect(SRC).toContain('useEffect(() => () => { previewRef.current?.(null); }, []);');
  });

  it('is offered by the panel only where the host lays the rings, on the row and in the pages alike', () => {
    expect(PANEL).toContain("const svgOffsetable = !!model.showSvgOptions && !!model.onOffsetCopies && !svgHidden.has('offset');");
    expect(PANEL).toContain("...(svgOffsetable ? (['offset'] as const) : []),");
    expect(PANEL).toContain('offset: svgOffsetable,');
  });
});
