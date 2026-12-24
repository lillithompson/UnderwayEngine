#!/usr/bin/env node
'use strict';

/**
 * Wire a project to the shared shipping process (tooling/README.md).
 * Idempotent: every file it writes it writes the same way again, and a file
 * the project already has in another shape is reported, not overwritten,
 * except the stubs that are by definition this tooling's (the hook, the ship
 * skill, the workflow), which are kept in step.
 *
 *   node vendor/UnderwayEngine/tooling/init.js [--name <word>]
 *
 * Writes, from the project root:
 *   underway.config.json           from underway.config.example.json, with
 *                                  the name given (or the repository's
 *                                  directory name) — only if absent
 *   .githooks/pre-push             the hook (tooling/pre-push), executable
 *   .claude/skills/uw-ship/SKILL.md   a stub that follows tooling/skills/ship.md
 *   .claude/skills/build-ux-flow/SKILL.md   a stub that follows
 *                                  tooling/skills/build-ux-flow.md
 *   .claude/skills/create-review-board/SKILL.md   a stub that follows
 *                                  tooling/skills/create-review-board.md
 *   .claude/skills/generate-ux-suggestions/SKILL.md   a stub that follows
 *                                  tooling/skills/generate-ux-suggestions.md
 *   .claude/skills/run-ux-panel/SKILL.md   a stub that follows
 *                                  tooling/skills/run-ux-panel.md
 *   .github/workflows/submodule-pointer-check.yml
 *   package.json                   the scripts review, review:pending,
 *                                  review:check, ship, check:doc-paths,
 *                                  check:clone, and the hooks-path line in
 *                                  postinstall
 * and then runs check-clone.js, so a fresh clone is told what it still lacks.
 */

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { CONFIG_FILE } = require('./config.js');

const TOOLING = 'vendor/UnderwayEngine/tooling';

const SCRIPTS = {
  'check:doc-paths': `node ${TOOLING}/check-doc-paths.js`,
  'check:clone': `node ${TOOLING}/check-clone.js`,
  review: `node ${TOOLING}/review.js commit`,
  'review:pending': `node ${TOOLING}/review.js pending`,
  'review:check': `node ${TOOLING}/review.js check`,
  ship: `node ${TOOLING}/ship.js`,
};

const HOOKS_PATH = 'git config core.hooksPath .githooks || true';

const SKILL_STUB = `---
name: uw-ship
description: The review pass — run the checks and one independent review over every unpushed commit on main, fix what the review finds in new commits on top, and push. Run it when the user asks, and at the end of every agent task, once all its work is committed and green (an autonomous pass); sub-agents never run it.
---

# Review and push everything unpushed

Follow \`${TOOLING}/skills/ship.md\` — the shared skill text, which this
stub exists to point at (a skill has to live in the project's own
\`.claude/skills/\`). The project's values the pass reads are in
\`${CONFIG_FILE}\`.
`;

const UX_FLOW_STUB = `---
name: build-ux-flow
description: Film a described user flow in the case-study harness (phone-sized screenshots), publish its writeup as an artifact, and log what it turned up where the project keeps its findings (a report apiece in its bug database, or docs/ux_suggestions.md). Only when the user asks, e.g. "/build-ux-flow start a new thing, change it, and share it".
argument-hint: <the flow to film, in plain words>
disable-model-invocation: true
---

# Build a UX flow capture

The flow to film: **$ARGUMENTS**

Follow \`${TOOLING}/skills/build-ux-flow.md\` — the shared skill text, which
this stub exists to point at (a skill has to live in the project's own
\`.claude/skills/\`). The project's values are in
\`scripts/case_studies/README.md\`.
`;

const REVIEW_BOARD_STUB = `---
name: create-review-board
description: Film the named flows again from current main in the case-study harness and lay every screen out on a Design canvas, the screenshot beside its words, for the owner to comment on for consistency; log what Claude sees and flag it on the board. Only when the user asks, e.g. "/create-review-board the whole making flow on a phone and a desktop".
argument-hint: <the flows and screens to put on the board, in plain words>
disable-model-invocation: true
---

# Create a review board

What to put on the board: **$ARGUMENTS**

Follow \`${TOOLING}/skills/create-review-board.md\` — the shared skill text,
which this stub exists to point at (a skill has to live in the project's
own \`.claude/skills/\`). The project's values are in
\`scripts/case_studies/README.md\`.
`;

const UX_SUGGESTIONS_STUB = `---
name: generate-ux-suggestions
description: Have a fresh agent read one presentation about the app's user experience (an artifact link or a file, however it was made) and draft what the app should change, then file each suggestion where the project keeps its findings, a report apiece. Only when the user asks, e.g. "/generate-ux-suggestions https://claude.ai/artifact/…".
argument-hint: <the presentation: an artifact link or a file> [the most suggestions] [drafts only]
disable-model-invocation: true
---

# Generate UX suggestions from a presentation

The presentation, and anything said of the run: **$ARGUMENTS**

Follow \`${TOOLING}/skills/generate-ux-suggestions.md\` — the shared skill
text, which this stub exists to point at (a skill has to live in the
project's own \`.claude/skills/\`). The project's values are in
\`scripts/case_studies/README.md\`.
`;

const UX_PANEL_STUB = `---
name: run-ux-panel
description: Take a panel of simulated people from the project's roster through the app's web build, a session apiece, toward a goal or on an open-ended first look; have fresh agents read what happened to each, build the findings into a slide deck with the people on it, and go on to /generate-ux-suggestions on that deck. Only when the user asks, e.g. "/run-ux-panel quick: make a robot of your own and watch it draw".
argument-hint: [quick|standard|deep|<people>] <the goal in a person's words, or "open"> [the most findings] [no suggestions|drafts only]
disable-model-invocation: true
---

# Run a UX panel

The goal, the size and anything else said of the run: **$ARGUMENTS**

Follow \`${TOOLING}/skills/run-ux-panel.md\` — the shared skill text, which
this stub exists to point at (a skill has to live in the project's own
\`.claude/skills/\`). The project's values are in
\`scripts/case_studies/README.md\`.
`;

function root() {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
}

/** Write `rel` with `text` unless it already holds it; say which. */
function put(dir, rel, text, { keep = false, mode } = {}) {
  const file = path.join(dir, rel);
  const had = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  // A file that is the same text is still given its mode: git ignores a
  // hook that is not executable, and a clone on macOS or Linux keeps the
  // mode the file was written with.
  if (mode !== undefined && had !== null) fs.chmodSync(file, mode);
  if (had === text) return console.log(`  same     ${rel}`);
  if (had !== null && keep) return console.log(`  kept     ${rel} (differs; not overwritten)`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, mode !== undefined ? { mode } : undefined);
  console.log(`  ${had === null ? 'wrote   ' : 'updated '} ${rel}`);
}

/** The project's package.json with the shared scripts and the hooks-path
 *  postinstall; the text to write, or null when nothing changes. */
function packageJsonWith(text) {
  const pkg = JSON.parse(text);
  pkg.scripts = pkg.scripts || {};
  let changed = false;
  for (const [k, v] of Object.entries(SCRIPTS)) {
    if (pkg.scripts[k] !== v) { pkg.scripts[k] = v; changed = true; }
  }
  const post = pkg.scripts.postinstall || '';
  if (!post.includes('core.hooksPath')) {
    pkg.scripts.postinstall = post ? `${post} && (${HOOKS_PATH})` : `(${HOOKS_PATH})`;
    changed = true;
  }
  return changed ? `${JSON.stringify(pkg, null, 2)}\n` : null;
}

function init(argv, dir = root()) {
  const nameAt = argv.indexOf('--name');
  const name = nameAt >= 0 ? argv[nameAt + 1] : path.basename(dir).toLowerCase();
  console.log(`init: ${dir}`);
  const example = JSON.parse(fs.readFileSync(path.join(__dirname, 'underway.config.example.json'), 'utf8'));
  // The name given; the record directory follows from it in config.js
  // (`<name>-reviews`) unless the project sets one.
  put(dir, CONFIG_FILE, `${JSON.stringify({ ...example, name }, null, 2)}\n`, { keep: true });
  put(dir, '.githooks/pre-push', fs.readFileSync(path.join(__dirname, 'pre-push'), 'utf8'), { mode: 0o755 });
  put(dir, '.claude/skills/uw-ship/SKILL.md', SKILL_STUB);
  put(dir, '.claude/skills/build-ux-flow/SKILL.md', UX_FLOW_STUB);
  put(dir, '.claude/skills/create-review-board/SKILL.md', REVIEW_BOARD_STUB);
  put(dir, '.claude/skills/generate-ux-suggestions/SKILL.md', UX_SUGGESTIONS_STUB);
  put(dir, '.claude/skills/run-ux-panel/SKILL.md', UX_PANEL_STUB);
  put(dir, '.github/workflows/submodule-pointer-check.yml',
    fs.readFileSync(path.join(__dirname, 'workflows', 'submodule-pointer-check.yml'), 'utf8'));
  const pkgFile = path.join(dir, 'package.json');
  if (fs.existsSync(pkgFile)) {
    const next = packageJsonWith(fs.readFileSync(pkgFile, 'utf8'));
    if (next) { fs.writeFileSync(pkgFile, next); console.log('  updated  package.json (scripts, postinstall)'); } else console.log('  same     package.json');
  } else {
    console.log('  missing  package.json (no scripts written)');
  }
  const r = spawnSync(process.execPath, [path.join(__dirname, 'check-clone.js')], { cwd: dir, stdio: 'inherit' });
  return r.status ?? 1;
}

if (require.main === module) process.exitCode = init(process.argv.slice(2));

module.exports = { init, packageJsonWith, REVIEW_BOARD_STUB, SCRIPTS, SKILL_STUB, TOOLING, UX_FLOW_STUB, UX_PANEL_STUB, UX_SUGGESTIONS_STUB };
