import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative, resolve, sep } from 'path';
import { packageSourcesWhere, sourceFiles, TEST_DATA, tileFixtures } from './sourceFiles.test-utils';

// The one walk the engine's tests read the packages and the fixtures
// through (DrawBots report d8ddf435).

describe('sourceFiles', () => {
  let dir: string;
  const rel = (files: string[]) => files.map((f) => relative(dir, f).split(sep).join('/')).sort();

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'engineSourceFiles-'));
    const files = [
      'a.ts', 'b.tsx', 'c.js', 'notes.md', 'd.test.ts', 'e.test.tsx',
      'deep/f.ts', 'deep/deeper/g.tsx',
      '__tests__/h.test.ts', '__tests__/i.test-utils.ts', 'deep/__tests__/j.ts',
      '__mocks__/k.ts', 'node_modules/pkg/l.ts', 'deep/node_modules/m.ts',
    ];
    for (const f of files) {
      mkdirSync(join(dir, f, '..'), { recursive: true });
      writeFileSync(join(dir, f), '');
    }
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps the .ts and .tsx files, at every depth, leaving the test side out', () => {
    expect(rel(sourceFiles(dir))).toEqual(['a.ts', 'b.tsx', 'deep/deeper/g.tsx', 'deep/f.ts']);
  });

  it('with tests, keeps the test side too, and still never enters node_modules', () => {
    expect(rel(sourceFiles(dir, { tests: true }))).toEqual([
      '__mocks__/k.ts', '__tests__/h.test.ts', '__tests__/i.test-utils.ts', 'a.ts', 'b.tsx',
      'd.test.ts', 'deep/__tests__/j.ts', 'deep/deeper/g.tsx', 'deep/f.ts', 'e.test.tsx',
    ]);
  });

  it('keeps the files a match names', () => {
    expect(rel(sourceFiles(dir, { match: /\.tsx$/ }))).toEqual(['b.tsx', 'deep/deeper/g.tsx']);
  });
});

describe('packageSourcesWhere', () => {
  const all = packageSourcesWhere(() => true);

  it('reads every package\'s src, naming each file under packages/', () => {
    for (const pkg of ['engine', 'shell', 'editor-ui', 'editor']) {
      expect(all.some((f) => f.startsWith(`${pkg}/src/`))).toBe(true);
    }
    expect(all).toContain('engine/src/svgArc.ts');
  });

  it('leaves the test side out, and keeps it with tests', () => {
    const testSide = (f: string) => /\/(__tests__|__mocks__)\//.test(f) || /\.test\./.test(f);
    expect(all.filter(testSide)).toEqual([]);
    expect(packageSourcesWhere(() => true, { tests: true })).toContain('engine/src/__tests__/sourceFiles.test.ts');
  });

  it('keeps the sources whose text passes', () => {
    expect(packageSourcesWhere((src) => /^export function svgArcToCubics\(/m.test(src)))
      .toEqual(['engine/src/svgArc.ts']);
  });
});

describe('tileFixtures', () => {
  const tiles = tileFixtures();

  it('names every .tile under test_data, a subfolder\'s too, sorted', () => {
    expect(tiles).toContain('Castle.tile');
    expect(tiles).toContain('extrusion/Arc_tests.tile');
    expect(tiles.every((t) => t.endsWith('.tile'))).toBe(true);
    expect([...tiles].sort()).toEqual(tiles);
    for (const t of tiles) expect(existsSync(join(TEST_DATA, t))).toBe(true);
  });
});

it('is the one recursive walk in the engine\'s tests: no suite writes its own', () => {
  const ours = ['engine/src/__tests__/sourceFiles.test-utils.ts', 'engine/src/__tests__/sourceFiles.test.ts'];
  const walks = packageSourcesWhere(
    (src) => /\breaddirSync\(/.test(src) && /\bstatSync\(|\.isDirectory\(\)/.test(src),
    { tests: true },
  ).filter((f) => !ours.includes(f));
  expect(walks).toEqual([]);
});

it('takes the walk from `tooling/sourceFiles.js`, and writes none of its own', () => {
  // Plain node and in tooling/, so an app that vendors the engine requires
  // the same walk from a script no test run loads (DrawBots' icon font,
  // report 84925e5b, reached from its metro.config.js): the folders a walk
  // leaves out are added once, there, and both faces read them from it.
  const face = readFileSync(join(__dirname, 'sourceFiles.test-utils.ts'), 'utf8');
  expect(face).toContain("require('../../../../tooling/sourceFiles.js')");
  expect(face).not.toMatch(/\bstatSync\(|\.isDirectory\(\)/);
  const walk = readFileSync(resolve(__dirname, '..', '..', '..', '..', 'tooling', 'sourceFiles.js'), 'utf8');
  expect(walk).toContain("const NEVER_WALKED = ['node_modules'];");
  expect(walk).toContain('module.exports = { sourceFiles };');
});
