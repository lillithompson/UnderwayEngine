#!/usr/bin/env node
'use strict';

// Who sits on a UX panel (skills/run-ux-panel.md): the project's standing
// roster of people, the seats of one run, and what each person's agent is
// told. A person is a record, and what they are like is held to it: their
// screen, how they read and how long they last are the session's own
// options (panel.js), not only words in a brief.
//
//   node vendor/UnderwayEngine/tooling/case_studies/roster.js plan <run> [--size quick|standard|deep|<n>] [--goal "…"]
//       the run's people chosen from the roster, its seats for people
//       written new, and its goal (none: an open-ended run), kept in
//       <run>/panel.json
//   node vendor/UnderwayEngine/tooling/case_studies/roster.js add <run> <person.json>
//       a person written new for this run, into a seat left for one
//   node vendor/UnderwayEngine/tooling/case_studies/roster.js brief <run>
//       every person's brief written to <run>/briefs/<id>.txt, and the
//       command that opens each one's session
//
// <run> is the folder <caseStudies>/panels/<run>/ (paths.js). The roster is
// the project's scripts/case_studies/panel/roster.json:
//
//   audience  who the app is for, in a sentence
//   open      optional: what every session's browser is opened with
//             (panel.js, `--open`), e.g. { "firstOpen": true }
//   groups    [{ id, name, share, fresh? }]: the kinds of people, and how
//             many seats in `share` parts each gets. A `fresh` group's
//             people are written new for every run and never kept
//   people    [{ id, name, age, group, device, reads, actions, about,
//             habits, voice, why }]: `device` a screen of the harness's,
//             `reads` all or skim, `actions` their patience; `about` who
//             they are, `habits` how they use an app, `voice` how they
//             talk, `why` what has them open this one

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DEVICES } = require('./harness.js');
const { READS } = require('./panel.js');
const { caseStudyPaths, readJson: read, refuseTracked } = require('./paths.js');

/** A run's sizes by name: how many people sit on it. */
const PRESETS = { quick: 4, standard: 7, deep: 12 };
const DEFAULT_SIZE = 'standard';
/** The most a panel seats: past this a run is a day long and says little more. */
const MAX_SIZE = 16;
/** A person's patience, in actions: fewer is no session, more is no person. */
const ACTIONS = { min: 10, max: 200 };
/** The longest `about` a deck's card has room for. */
const ABOUT_MAX = 240;
const ROSTER = path.join('scripts', 'case_studies', 'panel', 'roster.json');
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const WORDS = ['about', 'habits', 'voice', 'why'];

/** What is wrong with one person's record, as sentences; empty when it
 *  can sit. `groups` are the roster's. */
function personProblems(p, groups) {
  const out = [];
  const who = p && typeof p.id === 'string' && p.id ? p.id : 'a person';
  if (!p || typeof p !== 'object') return ['a person is not a record'];
  if (!ID.test(String(p.id || ''))) out.push(`${who}: id is lower-case words joined by hyphens`);
  if (typeof p.name !== 'string' || !p.name.trim()) out.push(`${who}: has no name`);
  if (!Number.isInteger(p.age) || p.age < 5 || p.age > 99) out.push(`${who}: age is a whole number of years`);
  if (!groups.some((g) => g.id === p.group)) out.push(`${who}: group "${p.group}" is not one of ${groups.map((g) => g.id).join(', ')}`);
  if (!DEVICES[p.device]) out.push(`${who}: device "${p.device}" is not one of ${Object.keys(DEVICES).join(', ')}`);
  if (!READS.includes(p.reads)) out.push(`${who}: reads is one of ${READS.join(', ')}`);
  if (!Number.isInteger(p.actions) || p.actions < ACTIONS.min || p.actions > ACTIONS.max) out.push(`${who}: actions is a whole number from ${ACTIONS.min} to ${ACTIONS.max}`);
  for (const w of WORDS) if (typeof p[w] !== 'string' || !p[w].trim()) out.push(`${who}: has no "${w}"`);
  if (typeof p.about === 'string' && p.about.length > ABOUT_MAX) out.push(`${who}: about is ${p.about.length} characters, over ${ABOUT_MAX}`);
  return out;
}

/** What is wrong with a roster; empty when a run can be planned from it. */
function rosterProblems(r) {
  if (!r || typeof r !== 'object') return ['the roster is not a record'];
  const out = [];
  if (typeof r.audience !== 'string' || !r.audience.trim()) out.push('the roster has no "audience"');
  const groups = Array.isArray(r.groups) ? r.groups : [];
  if (!groups.length) out.push('the roster has no groups');
  for (const g of groups) {
    if (!ID.test(String(g.id || '')) || typeof g.name !== 'string' || !g.name.trim()) out.push(`a group needs an id and a name: ${JSON.stringify(g)}`);
    if (!Number.isInteger(g.share) || g.share < 1) out.push(`group ${g.id}: share is a whole number, 1 or more`);
  }
  const people = Array.isArray(r.people) ? r.people : [];
  const ids = [...groups.map((g) => g.id), ...people.map((p) => p && p.id)];
  for (const id of new Set(ids.filter((x, k) => ids.indexOf(x) !== k))) out.push(`"${id}" is named twice`);
  for (const p of people) out.push(...personProblems(p, groups));
  for (const g of groups) {
    const has = people.some((p) => p && p.group === g.id);
    if (!g.fresh && !has) out.push(`group ${g.id} has nobody: give it people, or make it fresh`);
    if (g.fresh && has) out.push(`group ${g.id} is fresh, so the roster keeps none of its people`);
  }
  return out;
}

/** A word's place in a draw: people are seated in the order of these. */
const drawn = (text) => crypto.createHash('sha1').update(text).digest('hex');

/** `size` seats shared among the groups by their shares (largest
 *  remainder; a tie goes to the group named first): { group: seats }. */
function seats(groups, size) {
  const total = groups.reduce((s, g) => s + g.share, 0);
  const exact = groups.map((g) => (size * g.share) / total);
  const got = exact.map(Math.floor);
  const order = exact.map((x, k) => [x - got[k], k]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let left = size - got.reduce((s, n) => s + n, 0), k = 0; left > 0; left -= 1, k += 1) got[order[k][1]] += 1;
  return Object.fromEntries(groups.map((g, k) => [g.id, got[k]]));
}

/** The people of one run: each group's seats filled from the roster in an
 *  order the run's name draws, a screen at a time so a group's people are
 *  not all on one, and a seat nobody stands for left to be written new. */
function pick(roster, size, seed) {
  const share = seats(roster.groups, size);
  const people = [];
  const fresh = [];
  for (const g of roster.groups) {
    const pool = roster.people.filter((p) => p.group === g.id)
      .sort((a, b) => (drawn(`${seed}/${a.id}`) < drawn(`${seed}/${b.id}`) ? -1 : 1));
    const chosen = [];
    while (chosen.length < share[g.id] && pool.length) {
      const used = chosen.map((p) => p.device);
      // The screen this group has least of so far, among those still to draw.
      const count = (d) => used.filter((u) => u === d).length;
      const at = pool.reduce((best, p, k) => (count(p.device) < count(pool[best].device) ? k : best), 0);
      chosen.push(pool.splice(at, 1)[0]);
    }
    people.push(...chosen);
    if (share[g.id] > chosen.length) fresh.push({ group: g.id, count: share[g.id] - chosen.length });
  }
  return { people, fresh };
}

/** `quick`, `7`: how many people, or a sentence saying why not. */
function sizeOf(text = DEFAULT_SIZE) {
  const n = PRESETS[text] || Number(text);
  if (!Number.isInteger(n) || n < 1 || n > MAX_SIZE) throw new Error(`--size ${text}: use ${Object.keys(PRESETS).join(', ')} or a number from 1 to ${MAX_SIZE}`);
  return n;
}

/** A run's plan: who sits, the seats still to write, and what is asked. */
function plan(roster, { run, size, goal = '' }) {
  const wrong = rosterProblems(roster);
  if (wrong.length) throw new Error(`the roster cannot seat a panel:\n  ${wrong.join('\n  ')}`);
  const { people, fresh } = pick(roster, size, run);
  return { run, goal: goal.trim() || null, size, audience: roster.audience, open: roster.open || {}, groups: roster.groups, people, fresh };
}

/** A person written new, seated: refused unless a seat of their group is
 *  still open and nobody on the run has their id. The panel handed in is
 *  left as it was. */
function seat(panel, person) {
  const wrong = personProblems(person, panel.groups);
  if (wrong.length) throw new Error(wrong.join('\n'));
  if (panel.people.some((p) => p.id === person.id)) throw new Error(`${person.id} is on this run already`);
  const open = panel.fresh.find((f) => f.group === person.group && f.count > 0);
  if (!open) throw new Error(`no seat is open for a new ${person.group}: ${panel.fresh.filter((f) => f.count).map((f) => `${f.count} ${f.group}`).join(', ') || 'every seat is taken'}`);
  const fresh = panel.fresh.map((f) => (f === open ? { ...f, count: f.count - 1 } : f)).filter((f) => f.count > 0);
  return { ...panel, people: [...panel.people, { ...person, fresh: true }], fresh };
}

/** A value as one shell word. */
const quoted = (s) => `"${String(s).replace(/(["\\$`])/g, '\\$1')}"`;

/** The command that opens a person's session, from the project's root. */
function startCommand(panel, person, { driver, dir }) {
  const open = Object.entries(panel.open).map(([k, v]) => `${k}=${v}`).join(',');
  return [
    'node', driver, quoted(dir), 'start', '--device', person.device, '--actions', person.actions, '--reads', person.reads,
    ...(panel.goal ? ['--goal', quoted(panel.goal)] : []), ...(open ? ['--open', open] : []),
  ].join(' ');
}

/** What a person's agent is told, whole: who they are, what they are here
 *  for, their eyes and hands, and how to end. Nothing of the app. */
function brief(panel, person, { driver, dir, root }) {
  const cmd = `node ${driver} ${quoted(dir)}`;
  const skim = person.reads === 'skim';
  return `You are playing one person using an app they have never seen, for a UX
test. Be this person from your first command to your last. You are not a
tester, an engineer or an assistant: you do not know how the app is built,
and you never look.

WHO YOU ARE
${person.name}, ${person.age}. ${person.about}
How you use an app: ${person.habits}
How you talk: ${person.voice}
Why you have this one open: ${person.why}

WHAT YOU ARE HERE TO DO
${panel.goal
    ? `${panel.goal}\nNobody has told you how. Find your way as ${person.name} would.`
    : `Nothing anyone asked of you. Do with it what ${person.name} would on a first look: follow what catches your eye, try what you would try, and stop when ${person.name} would put it down, pleased or not.`}

YOUR EYES AND HANDS
The app is already open on your ${person.device === 'phone' ? 'phone' : 'tablet'}. You see and touch it one command at a
time, with the Bash tool, from ${root}:

  ${cmd} look [ms]              look again, after watching for ms
  ${cmd} tap "<words>"          touch words the screen shows
  ${cmd} tap x,y                touch a place
  ${cmd} draw x,y x,y …         a finger through the points
  ${cmd} swipe up|down|left|right [x,y]
  ${cmd} hold x,y [ms]          a long press
  ${cmd} type "<text>"          into the field you are in
  ${cmd} key Enter|Backspace [times]
  ${cmd} rotate                 turn the ${person.device === 'phone' ? 'phone' : 'tablet'}
${skim ? `  ${cmd} read                   stop and read what you skimmed past\n` : ''}
Start with \`look\`. Every answer names a picture: open it with the Read tool
and look at it before you do anything else. It is all you can see. A pixel
of it is a place you can tap, so read places off the picture. The answer
also lists the words on the screen; an icon has no words, only its picture.

Everything but \`look\` needs two things said first, in ${person.name}'s own voice:
  --say "<what you think you are looking at>"
  --expect "<what you think will happen>"
Say them before you know the answer, and say what ${person.name} would really
think, wrong guesses and all. They are the whole point of the test.

${skim
    ? `You skim. A passage longer than a few words is blurred in your picture until
you \`read\`, which costs an action. Read only when ${person.name} would stop and read.`
    : 'You read what is on the screen, at your own pace.'}
You have ${person.actions} actions of patience (looking is free). The app will not take one
more. Most people stop well before their last.

RULES
- Use only the commands above, and the Read tool on the pictures they name.
  Never open any other file, search the folder, or look for the app's code,
  its documents or its logs.
- Do what ${person.name} would do, not what would finish soonest. If ${person.name} would be
  lost, be lost. If ${person.name} would be bored or cross, say so and act like it.
- Do not be kind to the app, and do not be hard on it either.

ENDING
When you have done what you came for, or ${person.name} would give up, end with:

  ${cmd} end done|gave-up --say "<how it went>" --ease <1 to 7, 7 easiest> --friend "<what you would tell a friend about this app>" --best "<the best moment>" --worst "<the worst moment>"

All five answers, in ${person.name}'s words. Your last message is one line: done or gave
up, and why.
`;
}

const write = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

function main(args) {
  const notes = {};
  const rest = [];
  for (let k = 0; k < args.length; k += 1) {
    if (args[k].startsWith('--')) { notes[args[k].slice(2)] = args[k + 1]; k += 1; } else rest.push(args[k]);
  }
  const [verb, run, file] = rest;
  if (!run || !['plan', 'add', 'brief'].includes(verb)) throw new Error('usage: node roster.js plan <run> [--size quick|standard|deep|<n>] [--goal "…"] | add <run> <person.json> | brief <run>');
  const paths = caseStudyPaths();
  const dir = paths.panelDir(run);
  refuseTracked(dir);
  const planFile = path.join(dir, 'panel.json');
  const say = (panel) => {
    for (const p of panel.people) console.log(`${p.id}  ${p.name}, ${p.age}, ${p.group}, ${p.device}, reads ${p.reads}, ${p.actions} actions${p.fresh ? ' (new)' : ''}`);
    for (const f of panel.fresh) console.log(`to write: ${f.count} new ${f.group}`);
  };
  if (verb === 'plan') {
    if (fs.existsSync(planFile)) throw new Error(`${planFile} is there already: a run is planned once`);
    const rosterFile = path.join(paths.root, ROSTER);
    if (!fs.existsSync(rosterFile)) throw new Error(`no ${ROSTER}: the project has no roster yet`);
    const panel = plan(read(rosterFile), { run, size: sizeOf(notes.size), goal: notes.goal });
    fs.mkdirSync(dir, { recursive: true });
    write(planFile, panel);
    console.log(`${run}: ${panel.size} people, ${panel.goal ? `goal "${panel.goal}"` : 'open-ended'}`);
    return say(panel);
  }
  const panel = read(planFile);
  if (verb === 'add') {
    if (!file) throw new Error('usage: node roster.js add <run> <person.json>');
    const next = seat(panel, read(file));
    write(planFile, next);
    return say(next);
  }
  if (panel.fresh.length) throw new Error(`the run still has seats to write: ${panel.fresh.map((f) => `${f.count} new ${f.group}`).join(', ')}`);
  const driver = path.relative(paths.root, path.join(__dirname, 'panel.js')).split(path.sep).join('/');
  fs.mkdirSync(path.join(dir, 'briefs'), { recursive: true });
  for (const p of panel.people) {
    const at = { driver, dir: path.relative(paths.root, path.join(dir, p.id)).split(path.sep).join('/'), root: paths.root.split(path.sep).join('/') };
    const out = path.join(dir, 'briefs', `${p.id}.txt`);
    fs.writeFileSync(out, brief(panel, p, at));
    console.log(`${p.id}\n  open:  ${startCommand(panel, p, at)}\n  brief: ${out}`);
  }
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`roster: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { ABOUT_MAX, ACTIONS, MAX_SIZE, PRESETS, ROSTER, brief, personProblems, pick, plan, rosterProblems, seat, seats, sizeOf, startCommand };
