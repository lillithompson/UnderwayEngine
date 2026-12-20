import { BOOLEAN_OPS } from '@/engine/compositionGeometricUnion';
import { toolSheetRows } from '../toolSheetGrid';
import {
  SHAPE_COMBINE_ACTIONS, SHAPE_COMBINE_FAILED, SHAPE_GLYPH_BOX, SHAPE_SHEET_COLS,
  shapeCombineGlyph, shapeCombineRefusal,
} from '../shapeCombineMeta';

// The Shape sheet's table (shapeCombineMeta.ts): its four cells, their
// words, and the pictures the engine's own cut draws for them.

describe('the sheet’s cells', () => {
  it('are the engine’s operations, in its order, one row of them', () => {
    expect(SHAPE_COMBINE_ACTIONS.map((a) => a.op)).toEqual([...BOOLEAN_OPS]);
    expect(SHAPE_COMBINE_ACTIONS.map((a) => a.label)).toEqual(['Union', 'Subtract', 'Intersect', 'Exclude']);
    expect(toolSheetRows(SHAPE_COMBINE_ACTIONS, SHAPE_SHEET_COLS)).toHaveLength(1);
  });

  it('each say something of their own when nothing would be left', () => {
    const words = SHAPE_COMBINE_ACTIONS.map((a) => a.nothingLeft);
    expect(new Set(words).size).toBe(words.length);
    for (const a of SHAPE_COMBINE_ACTIONS) {
      expect(shapeCombineRefusal(a.op, true)).toBe(a.nothingLeft);
      expect(shapeCombineRefusal(a.op, false)).toBe(SHAPE_COMBINE_FAILED);
    }
  });
});

describe('the pictures', () => {
  const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);

  it('are four different regions of the same two circles', () => {
    const glyphs = BOOLEAN_OPS.map(shapeCombineGlyph);
    expect(new Set(glyphs.map((g) => g.region)).size).toBe(4);
    expect(new Set(glyphs.map((g) => g.outlines)).size).toBe(1);
    for (const g of glyphs) {
      expect(g.region).toMatch(/^M /);
      expect(g.region).toContain(' Z');
      // Cut along the circles themselves: arcs, never a polygon of one.
      expect(g.region).toContain('A ');
    }
  });

  it('fit the glyph’s box', () => {
    for (const op of BOOLEAN_OPS) {
      const { region, outlines } = shapeCombineGlyph(op);
      for (const n of [...numbers(region), ...numbers(outlines)]) {
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(SHAPE_GLYPH_BOX);
      }
    }
  });

  it('are what the operation leaves: the union the two outlines’ outer edge, the intersection the lens between', () => {
    // Loops by the pieces each is in: one outline for Union and Intersect,
    // one for Subtract (a crescent), and Exclude's two crescents.
    const loops = (d: string) => d.split(' Z').filter((part) => part.trim()).length;
    expect(loops(shapeCombineGlyph('union').region)).toBe(1);
    expect(loops(shapeCombineGlyph('intersect').region)).toBe(1);
    expect(loops(shapeCombineGlyph('subtract').region)).toBe(1);
    expect(loops(shapeCombineGlyph('exclude').region)).toBeGreaterThanOrEqual(1);
    // The lens is the smallest of them and the union the largest: by the
    // span of each one's points.
    const span = (d: string) => {
      const n = numbers(d).filter((v) => v > 1);
      return Math.max(...n) - Math.min(...n);
    };
    expect(span(shapeCombineGlyph('intersect').region)).toBeLessThan(span(shapeCombineGlyph('subtract').region));
    expect(span(shapeCombineGlyph('subtract').region)).toBeLessThan(span(shapeCombineGlyph('union').region));
  });

  it('are worked out once', () => {
    expect(shapeCombineGlyph('exclude')).toBe(shapeCombineGlyph('exclude'));
  });
});
