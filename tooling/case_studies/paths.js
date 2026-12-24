'use strict';

/**
 * Where what a project's UX skills make goes: its filmed flows, its review
 * boards, its panel sessions and its drafted suggestions. One folder in
 * the project holds them, a folder to a skill. It is working output, made
 * again at will and never checked in, so the project's .gitignore lists
 * the folder and every tool that writes there first asks that it does
 * (`refuseTracked`). The folder is
 * `caseStudies` in the project's underway.config.json (tooling/config.js),
 * and CASE_STUDIES_DIR overrides it for one run. Scratch files (the web
 * build, the built page) go under `<tmp>/<name>-capture`.
 */

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DEFAULT_CASE_STUDIES, loadConfig } = require('../config.js');

function projectRoot() {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
}

function caseStudyPaths(root = projectRoot(), env = process.env) {
  const cfg = loadConfig(root);
  const caseStudies = env.CASE_STUDIES_DIR
    ? path.resolve(env.CASE_STUDIES_DIR)
    : path.resolve(root, cfg.caseStudies);
  return {
    root,
    caseStudies,
    /** The folder of one filmed flow: <caseStudies>/flows/<flow>[/<sub>]. */
    flowDir: (...parts) => path.join(caseStudies, 'flows', ...parts),
    /** The folder of one review board: <caseStudies>/boards/<board>. */
    boardDir: (...parts) => path.join(caseStudies, 'boards', ...parts),
    /** The folder of one UX panel run, or of a session in it:
     *  <caseStudies>/panels/<run>[/<session>] (panel.js). */
    panelDir: (...parts) => path.join(caseStudies, 'panels', ...parts),
    /** The folder of one run of drafted UX suggestions:
     *  <caseStudies>/suggestions/<run> (suggestions.js). */
    suggestionDir: (...parts) => path.join(caseStudies, 'suggestions', ...parts),
    captureDir: path.join(env.TMPDIR || os.tmpdir(), `${cfg.name}-capture`),
  };
}

/** Whether git would take the files of `dir` (which need not be there
 *  yet): it is in a repository, and nothing there ignores it. */
function tracked(dir) {
  let at = path.resolve(dir);
  while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at);
  try {
    execFileSync('git', ['-C', at, 'check-ignore', '-q', path.join(path.resolve(dir), 'a')], { stdio: 'ignore' });
    return false;
  } catch (e) {
    // 1 is git's "not ignored"; anything else is no repository, or no git.
    return e.status === 1;
  }
}

/** What every tool that writes a flow's, a board's or a session's files
 *  asks first: a folder whose files git would take is refused, in the
 *  project's own repository or in another (a portfolio's, say). */
function refuseTracked(dir) {
  if (tracked(dir)) {
    throw new Error(`${dir} is in a repository that would take these files. What the UX skills make is kept in a folder of the project's own that its .gitignore lists: "caseStudies" in underway.config.json, ${DEFAULT_CASE_STUDIES}/ by default`);
  }
}

/** A JSON file of a run, a board or the project, read. */
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

module.exports = { caseStudyPaths, projectRoot, readJson, refuseTracked, tracked };
