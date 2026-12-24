#!/usr/bin/env node
'use strict';

// The gate between the UX suggestions an agent drafts from a presentation
// (skills/generate-ux-suggestions.md) and the place a project files them:
// what a draft must hold before it is filed, and which drafts are filed
// already, so a run that stopped half way files none twice.
//
//   node vendor/UnderwayEngine/tooling/case_studies/suggestions.js check <run> [--max 8] [--chars 2000]
//       every draft of <run> read and held to the shape below, then listed
//       in order, the id of its report beside each one that is filed;
//       exit 1 names each draft that is not right, and why
//   node vendor/UnderwayEngine/tooling/case_studies/suggestions.js filed <run> <draft> <id>
//       the report a draft was filed as, kept in <run>/filed.json
//
// <run> is the folder <caseStudies>/suggestions/<run>/ (paths.js), which
// holds NN-<slug>.txt, a suggestion apiece from 01 up, and report.md, what
// the agent read and what it left out. A draft is plain text, as a report
// is shown:
//
//   <the change, in one sentence> — <Bug|Friction|Polish|Check>
//   Seen: what the presentation shows, naming the slide (or page) by number
//   Suggest: the one change
//   Why: who it is for and what it costs them today
//   Evidence: <strong|some|thin>, and how the presentation knows
//   Check: what to confirm in the app before building it   (may be left out)
//   Suggested by /generate-ux-suggestions from "<title>" (<D Month YYYY>).
//
// A part may run over several lines; each starts a line with its name.

const fs = require('node:fs');
const path = require('node:path');
const { caseStudyPaths, refuseTracked } = require('./paths.js');

/** A finding's kinds, the flow skill's (skills/build-ux-flow.md, §5a). */
const KINDS = ['Bug', 'Friction', 'Polish', 'Check'];
/** How sure a suggestion is, by the presentation's own account. */
const GRADES = ['strong', 'some', 'thin'];
/** The parts every draft has, in the order they are written. */
const PARTS = ['Seen', 'Suggest', 'Why', 'Evidence'];
const DEFAULTS = { max: 8, chars: 2000 };
/** The longest a draft's first line may be: it is the report's title. */
const FIRST_LINE_MAX = 160;
const DRAFT = /^(\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*\.txt$/;
const SIGNED = 'Suggested by /generate-ux-suggestions from ';
const REPORT = 'report.md';
const FILED = 'filed.json';

/** A draft's text as its lines and its named parts (each part's text, its
 *  later lines joined to its first). */
function parse(text) {
  const lines = text.trim().split('\n').map((l) => l.trimEnd());
  const parts = {};
  let open = null;
  for (const line of lines.slice(1, -1)) {
    const named = /^([A-Z][a-z]+): ?(.*)$/.exec(line);
    if (named && [...PARTS, 'Check'].includes(named[1])) {
      [, open] = named;
      parts[open] = named[2];
    } else if (open && line.trim()) parts[open] += ` ${line.trim()}`;
  }
  return { first: lines[0], last: lines[lines.length - 1], parts };
}

/** What is wrong with one draft's text: a list of sentences, empty when it
 *  can be filed. */
function problems(text, { chars = DEFAULTS.chars } = {}) {
  const out = [];
  const trimmed = text.trim();
  if (!trimmed) return ['is empty'];
  if (trimmed.length > chars) out.push(`is ${trimmed.length} characters, over the ${chars} a report takes`);
  const { first, last, parts } = parse(trimmed);
  const kind = new RegExp(`^.+ — (${KINDS.join('|')})$`);
  if (!kind.test(first)) out.push(`its first line does not end " — <${KINDS.join('|')}>"`);
  if (first.length > FIRST_LINE_MAX) out.push(`its first line is ${first.length} characters, over ${FIRST_LINE_MAX}`);
  for (const part of PARTS) if (!parts[part]) out.push(`has no "${part}:" part`);
  if (parts.Seen && !/\b(slide|page)s? \d+/i.test(parts.Seen)) out.push('its "Seen:" names no slide or page by number');
  if (parts.Evidence && !new RegExp(`^(${GRADES.join('|')})\\b`).test(parts.Evidence)) out.push(`its "Evidence:" does not start with one of ${GRADES.join(', ')}`);
  if (!last.startsWith(SIGNED)) out.push(`its last line does not start "${SIGNED}"`);
  return out;
}

/** The reports a run's drafts were filed as: { draft: id }. */
function filedOf(dir) {
  const file = path.join(dir, FILED);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

/** A run's folder read: its drafts in order, each with what is wrong with
 *  it and the report it was filed as, and what is wrong with the run. */
function readRun(dir, { max = DEFAULTS.max, chars = DEFAULTS.chars } = {}) {
  if (!fs.existsSync(dir)) return { drafts: [], wrong: [`no ${dir}`] };
  const names = fs.readdirSync(dir).sort();
  const filed = filedOf(dir);
  const wrong = [];
  const firsts = new Map();
  const drafts = names.filter((n) => DRAFT.test(n)).map((name, k) => {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    const { first } = parse(text);
    const draft = { name, first, filed: filed[name] || null, wrong: problems(text, { chars }) };
    if (Number(DRAFT.exec(name)[1]) !== k + 1) draft.wrong.push(`is not numbered ${String(k + 1).padStart(2, '0')}: drafts count up from 01 with none left out`);
    const same = firsts.get(first.toLowerCase());
    if (same) draft.wrong.push(`has the first line of ${same}`);
    else firsts.set(first.toLowerCase(), name);
    return draft;
  });
  // A file that is neither a draft, the report nor the record was meant as one.
  for (const n of names) if (!DRAFT.test(n) && n !== REPORT && n !== FILED) wrong.push(`${n} is not named NN-<slug>.txt`);
  if (!drafts.length) wrong.push('no drafts');
  if (drafts.length > max) wrong.push(`${drafts.length} drafts, over the ${max} asked for`);
  if (!names.includes(REPORT)) wrong.push(`no ${REPORT}`);
  return { drafts, wrong };
}

/** What `check` prints, and whether every draft can be filed. */
function listing({ drafts, wrong }) {
  const lines = drafts.map((d) => `${d.name.slice(0, 2)} ${d.filed ? `filed ${d.filed}` : 'to file'}  ${d.first}`);
  const bad = [...wrong, ...drafts.flatMap((d) => d.wrong.map((w) => `${d.name} ${w}`))];
  return { ok: bad.length === 0, text: [...lines, ...bad.map((b) => `✗ ${b}`)].join('\n') };
}

/** `filed`: a draft's report, written down. A draft that is not there is
 *  refused, and so is a second report for one that has its own. */
function recordFiled(dir, name, id) {
  if (!DRAFT.test(name) || !fs.existsSync(path.join(dir, name))) throw new Error(`no draft ${name} in ${dir}`);
  if (!id) throw new Error('a report\'s id is needed');
  const filed = filedOf(dir);
  if (filed[name] && filed[name] !== id) throw new Error(`${name} is filed already, as ${filed[name]}`);
  filed[name] = id;
  fs.writeFileSync(path.join(dir, FILED), `${JSON.stringify(filed, null, 2)}\n`);
  return filed;
}

/** `--max 8 --chars 2000` read off the arguments; the rest are returned. */
function options(args) {
  const out = { ...DEFAULTS };
  const rest = [];
  for (let k = 0; k < args.length; k += 1) {
    const key = args[k].startsWith('--') ? args[k].slice(2) : null;
    if (key === null) { rest.push(args[k]); continue; }
    const n = Number(args[k + 1]);
    if (!(key in DEFAULTS) || !Number.isInteger(n) || n < 1) throw new Error(`--${key} ${args[k + 1]}: use --max <count> or --chars <count>`);
    out[key] = n;
    k += 1;
  }
  return { ...out, rest };
}

function main(args) {
  const { rest, ...limits } = options(args);
  const [verb, run, name, id] = rest;
  if (!run || !['check', 'filed'].includes(verb)) throw new Error('usage: node suggestions.js check <run> [--max N] [--chars N] | filed <run> <draft> <id>');
  const dir = caseStudyPaths().suggestionDir(run);
  refuseTracked(dir);
  if (verb === 'filed') {
    recordFiled(dir, name, id);
    console.log(`${name} filed ${id}`);
    return;
  }
  const { ok, text } = listing(readRun(dir, limits));
  console.log(text);
  if (!ok) process.exitCode = 1;
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`suggestions: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { DEFAULTS, FIRST_LINE_MAX, GRADES, KINDS, PARTS, SIGNED, listing, options, parse, problems, readRun, recordFiled };
