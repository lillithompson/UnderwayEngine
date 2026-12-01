import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join, relative, resolve, sep } from 'path';

/**
 * The one walk of a tree for its files, for the engine's tests that read
 * the packages as text (the scans for an arithmetic, a pattern or a parser
 * that has one home) and the ones that load every `.tile` fixture. Six
 * suites each wrote their own until DrawBots report d8ddf435, so which
 * files a walk kept and which folders it left out could drift apart
 * between them; that is decided here now, and `sourceFiles.test.ts`
 * refuses a suite that writes another.
 *
 * `sourceFiles` is DrawBots' walk (its `scripts/lib/sourceFiles.js`), with
 * the same options and the same answers, so a scan reads a tree the same
 * way in the engine as in that app.
 *
 * Every path `sourceFiles` returns is absolute, in the order the
 * directories list them, a folder's files where the folder is (depth
 * first).
 */

export interface SourceWalk {
  /** The test side too: `__tests__` and `__mocks__` folders and any
   *  `*.test.*` file. Off by default. */
  tests?: boolean;
  /** The files a walk keeps, by name. `.ts` and `.tsx` by default. */
  match?: RegExp;
}

/** Folders no walk enters: installed or generated, never source. */
const NEVER_WALKED = ['node_modules'];
/** A tree's test side, left out unless the walk asks for it (`tests`). */
const TEST_FOLDERS = ['__tests__', '__mocks__'];
const TEST_FILE = /\.test\./;

/** Every source file under `dir`, recursively. */
export function sourceFiles(dir: string, { tests = false, match = /\.tsx?$/ }: SourceWalk = {}): string[] {
  const out: string[] = [];
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) {
        if (!NEVER_WALKED.includes(name) && (tests || !TEST_FOLDERS.includes(name))) walk(path);
      } else if (match.test(name) && (tests || !TEST_FILE.test(name))) {
        out.push(path);
      }
    }
  };
  walk(dir);
  return out;
}

/** This repo's `packages/` folder: engine, shell, editor-ui, editor. */
const PACKAGES = resolve(__dirname, '..', '..', '..');

/** The engine's `.tile` fixtures, `packages/engine/test_data`. */
export const TEST_DATA = resolve(__dirname, '..', '..', 'test_data');

/** `file`'s name under `root`, with forward slashes on every platform. */
const nameUnder = (root: string, file: string) => relative(root, file).split(sep).join('/');

/**
 * Every source in the packages whose text passes `has`, named under
 * `packages/` (`engine/src/svgArc.ts`): each package's `src`, walked as
 * `sourceFiles` walks (the test side left out unless `walk.tests`).
 */
export function packageSourcesWhere(has: (src: string) => boolean, walk: SourceWalk = {}): string[] {
  return readdirSync(PACKAGES)
    .map((pkg) => join(PACKAGES, pkg, 'src'))
    .filter((src) => existsSync(src))
    .flatMap((src) => sourceFiles(src, walk))
    .filter((file) => has(readFileSync(file, 'utf8')))
    .map((file) => nameUnder(PACKAGES, file));
}

/** Every `.tile` fixture under `TEST_DATA`, at any depth, named under it
 *  (`extrusion/Arc_tests.tile`), sorted. */
export function tileFixtures(): string[] {
  return sourceFiles(TEST_DATA, { match: /\.tile$/ }).map((file) => nameUnder(TEST_DATA, file)).sort();
}
