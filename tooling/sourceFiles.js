'use strict';
/**
 * The one recursive walk of a tree for its source files, for the tests
 * that read a codebase as text — the engine's scans of the packages for a
 * pattern that has one home, the loaders of every `.tile` fixture, and an
 * app's source pins — and for the scripts that have to walk the same files
 * those tests do.
 *
 * Six engine suites and as many of DrawBots' each wrote their own (DrawBots
 * reports d8ddf435 and e2be2e2e), so a folder to leave out had to be added
 * to every copy and the answers drifted apart; it is added here, once, for
 * the engine and for every app that vendors it.
 *
 * Plain node, and in `tooling/` rather than a package's `src`, because a
 * script outside any test run has to be able to require it: DrawBots'
 * `scripts/assets/iconFont.js` reads the icons the app draws off this walk
 * (report 84925e5b) and is reached from `metro.config.js`, which cannot
 * load an app's TypeScript. Each side gives it a typed face of its own —
 * the engine's `packages/engine/src/__tests__/sourceFiles.test-utils.ts`,
 * DrawBots' `web/__tests__/sourceFiles.test-utils.ts` over its
 * `scripts/lib/sourceFiles.js` — and neither writes a walk.
 *
 * Every path is absolute, in the order the directories list them, a
 * folder's files where the folder is (depth first).
 */
const { readdirSync, statSync } = require('fs');
const { join } = require('path');

/** Folders no walk enters: installed or generated, never source. */
const NEVER_WALKED = ['node_modules'];
/** A tree's test side, left out unless the walk asks for it (`tests`). */
const TEST_FOLDERS = ['__tests__', '__mocks__'];
const TEST_FILE = /\.test\./;

/**
 * Every source file under `dir`, recursively.
 *
 * @param {string} dir
 * @param {{ tests?: boolean, match?: RegExp }} [walk] `tests`: the test
 *   side too, `__tests__` and `__mocks__` folders and any `*.test.*` file
 *   (off by default); `match`: the files kept, by name (`.ts` and `.tsx`
 *   by default).
 * @returns {string[]}
 */
function sourceFiles(dir, { tests = false, match = /\.tsx?$/ } = {}) {
  /** @type {string[]} */
  const out = [];
  /** @param {string} at */
  const walk = (at) => {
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

module.exports = { sourceFiles };
