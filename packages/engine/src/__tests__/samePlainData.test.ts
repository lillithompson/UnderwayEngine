import { readFileSync } from 'fs';
import { resolve } from 'path';
import { samePlainData } from '../samePlainData';

// The one deep equality (DrawBots report d5b79a99). There were three: the
// properties panel's follow compared by JSON.stringify, so key order
// mattered; the scene graph's leaf probe compared structurally, with a key
// holding undefined unlike no key; DrawBots' designs ignored both. The
// same two values were equal to one and not to another.

describe('samePlainData', () => {
  it('is deep equality whatever the key order, with an undefined key as no key', () => {
    expect(samePlainData({ a: 1, b: [1, { c: 'x' }] }, { b: [1, { c: 'x' }], a: 1 })).toBe(true);
    expect(samePlainData({ a: 1, u: undefined }, { a: 1 })).toBe(true);
    expect(samePlainData({ a: 1 }, { a: 1, u: undefined })).toBe(true);
    expect(samePlainData({ a: 1 }, { a: 2 })).toBe(false);
    expect(samePlainData({ a: 1 }, { a: 1, b: null })).toBe(false);
    expect(samePlainData({ a: 1, b: null }, { a: 1 })).toBe(false);
    expect(samePlainData({ a: 1, u: undefined }, { a: 1, b: 2 })).toBe(false);
    expect(samePlainData([1, 2], [2, 1])).toBe(false);
    expect(samePlainData([1, 2], [1, 2, 3])).toBe(false);
    expect(samePlainData([1], { 0: 1 })).toBe(false);
    expect(samePlainData({ 0: 1 }, [1])).toBe(false);
    expect(samePlainData(null, {})).toBe(false);
    expect(samePlainData({}, null)).toBe(false);
    expect(samePlainData(1, '1')).toBe(false);
    expect(samePlainData(undefined, null)).toBe(false);
  });

  it('settles the cases the three old helpers disagreed on', () => {
    // Key order: the follow's JSON.stringify called these different.
    const style = { color: { r: 1, g: 2, b: 3 }, width: 2 };
    const rebuilt = { width: 2, color: { b: 3, g: 2, r: 1 } };
    expect(JSON.stringify(style) === JSON.stringify(rebuilt)).toBe(false);
    expect(samePlainData(style, rebuilt)).toBe(true);
    // An undefined key: the scene graph's probe counted it as a key.
    expect(samePlainData({ subpaths: [{ d: 'M0 0', dash: undefined }] }, { subpaths: [{ d: 'M0 0' }] })).toBe(true);
    // NaN is NaN, as the follow's Object.is had it at the top level.
    expect(samePlainData(NaN, NaN)).toBe(true);
    expect(samePlainData({ v: [NaN] }, { v: [NaN] })).toBe(true);
    expect(samePlainData(NaN, 0)).toBe(false);
  });

  it('reads only a value’s own keys', () => {
    const proto = { inherited: 1 };
    const a = Object.create(proto) as Record<string, unknown>;
    a.own = 2;
    expect(samePlainData(a, { own: 2 })).toBe(true);
    expect(samePlainData({ own: 2 }, a)).toBe(true);
  });

  it('is the one deep equality: the follow and the leaf probe call it, and keep none of their own', () => {
    const read = (path: string) => readFileSync(resolve(__dirname, '..', '..', '..', path), 'utf8');
    const follow = read('editor-ui/src/logic/draftFollow.ts');
    expect(follow).toContain("import { samePlainData } from '@/engine/samePlainData';");
    expect(follow).not.toContain('JSON.stringify(a) === JSON.stringify(b)');
    const graph = read('engine/src/sceneGraph.ts');
    expect(graph).toContain("import { samePlainData } from './samePlainData';");
    expect(graph).not.toMatch(/function same(Value|Render)\(/);
  });
});
