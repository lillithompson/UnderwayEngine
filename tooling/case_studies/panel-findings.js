#!/usr/bin/env node
'use strict';

// What a UX panel's sessions come to (skills/run-ux-panel.md): each
// session's record laid out for the agent that reads it, and the check
// that holds what the agents write to the records. A finding says who hit
// it and shows where: every person, step and quote it names must be in a
// session's own record, word for word, or the run is refused.
//
//   node vendor/UnderwayEngine/tooling/case_studies/panel-findings.js digest <run>
//       every session's record written out as <run>/<id>/digest.md, and
//       the run printed, a line a person
//   node vendor/UnderwayEngine/tooling/case_studies/panel-findings.js check <run> [--max 8]
//       each <run>/<id>/observations.json and <run>/findings.json held to
//       the records; exit 1 names what is not in them
//
// <run> is the folder <caseStudies>/panels/<run>/ (paths.js), with
// panel.json (roster.js) and a folder a person, the session's (panel.js).
//
// observations.json, one session's, by the agent that watched it:
//   [{ steps: [n, …], kind, what, quote? }]
// findings.json, the run's, by the agent that read every session's:
//   title      the deck's title: what the panel was about
//   lede       one or two sentences for its cover
//   takeaways  three of { title, text }: what to remember
//   findings   [{ title, kind, what, people: [id, …],
//               evidence: [{ person, step, quote?, shot? }] }], the worst
//               first; `kind` is how it went for the people it names
//   limits     optional: sentences on what this run cannot say
// A `step` is a step's number, or "end" for what the person said as they
// stopped. A `quote` is that person's own words there. `shot: true` puts
// on the finding's slide the screen they were looking at as they spoke:
// a person speaks before they touch, so that is the picture the step
// before left them with, not the one this step made.

const fs = require('node:fs');
const path = require('node:path');
const { ACTS } = require('./panel.js');
const { caseStudyPaths, readJson: read, refuseTracked } = require('./paths.js');

/** How a thing went for the people who met it; the last is praise. */
const KINDS = ['blocked', 'slowed', 'annoyed', 'liked'];
/** The answers every person gives as they stop (roster.js, `brief`). */
const EXIT = ['ease', 'friend', 'best', 'worst'];
const DEFAULT_MAX = 8;
/** The longest of each text a slide has room for (build-panel-deck.js). */
const LIMITS = { title: 64, lede: 220, what: 360, quote: 150, takeawayTitle: 60, takeawayText: 230, limits: 320 };
const TAKEAWAYS = 3;
/** The most screens one finding's slide shows. */
const SHOTS_MAX = 2;

/** Text with its runs of space made one and its quote marks made straight,
 *  so a quote is found however it was typed. */
function straight(text) {
  return String(text ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim();
}

/** What a session came to, in numbers: its actions against its patience. */
function tally(session) {
  const used = session.steps.filter((s) => ACTS.includes(s.verb)).length;
  const ms = session.ended ? new Date(session.ended) - new Date(session.started) : null;
  const ease = Number(session.notes?.ease);
  return { steps: session.steps.length, used, actions: session.actions, result: session.result || null, minutes: ms === null ? null : Math.round(ms / 6000) / 10, ease: Number.isInteger(ease) && ease >= 1 && ease <= 7 ? ease : null };
}

/** The words of `step` a quote may be taken from: what the person said and
 *  expected there, and their notes; at "end", how they said it went. */
function saidAt(session, step) {
  if (step === 'end') return [session.said, ...Object.values(session.notes || {})].filter(Boolean).map(straight);
  const s = session.steps.find((x) => x.n === step);
  return s ? [s.say, s.expect, ...Object.values(s.notes || {})].filter(Boolean).map(straight) : null;
}

/** The picture a person had in front of them as they spoke at `step`: the
 *  one the step before left (a step's own `view` is what it led to), their
 *  own at a look or a first step, and the last one at "end". */
function seenAt(session, step) {
  const { steps } = session;
  if (step === 'end') return steps.length ? steps[steps.length - 1].view : null;
  const k = steps.findIndex((x) => x.n === step);
  if (k < 0) return null;
  return k === 0 || !steps[k].say ? steps[k].view : steps[k - 1].view;
}

/** What is wrong with one piece of evidence against a session's record. */
function evidenceProblems(session, { step, quote, shot }) {
  const said = saidAt(session, step);
  if (!said) return [`has no step ${step}`];
  const out = [];
  if (quote !== undefined && !said.some((t) => t.includes(straight(quote)))) out.push(`did not say "${quote}" at step ${step}`);
  if (shot && !seenAt(session, step)) out.push(`has no screen at step ${step}`);
  return out;
}

/** A session's record as an agent reads it: every step, what was done and
 *  where, what was under the finger, what the screen did, and the words. */
function digest(id, person, session) {
  const t = tally(session);
  const lines = [
    `# ${person.name}, ${person.age} (${id})`,
    '',
    `${person.about} How they use an app: ${person.habits}`,
    `Screen: ${session.device}. Reads: ${session.reads}. Patience: ${session.actions} actions.`,
    `Asked: ${session.goal || 'nothing; an open-ended look'}`,
    `Came to: ${t.result || 'not ended'}, ${t.used} of ${t.actions} actions, ${t.steps} steps${t.minutes === null ? '' : `, ${t.minutes} minutes`}.`,
    '',
    '## Steps',
    '',
  ];
  for (const s of session.steps) {
    const did = [s.verb, s.target ? `"${s.target}"` : null, s.at ? `at ${s.at.join(',')}` : null].filter(Boolean).join(' ');
    const under = s.hit ? ` Under the finger: ${s.hit.label || s.hit.text || s.hit.tag || 'nothing named'}.` : '';
    const screen = s.changed === false ? ' THE SCREEN DID NOT CHANGE.' : '';
    lines.push(`${s.n}. ${did}.${under}${screen}${s.moving ? ' The screen was still moving.' : ''}${s.skipped ? ` Skimmed past ${s.skipped} passage(s).` : ''}`);
    if (s.say) lines.push(`   looking at: ${seenAt(session, s.n)}`, `   said: ${straight(s.say)}`);
    if (s.expect) lines.push(`   expected: ${straight(s.expect)}`);
    for (const [k, v] of Object.entries(s.notes || {})) lines.push(`   ${k}: ${straight(v)}`);
    lines.push(`   then saw: ${s.view}`);
    if (s.errors?.length) lines.push(`   the page's errors: ${s.errors.join(' | ')}`);
  }
  lines.push('', '## end', '', `said: ${straight(session.said) || '(nothing: the session was not ended by the person)'}`);
  for (const [k, v] of Object.entries(session.notes || {})) lines.push(`${k}: ${straight(v)}`);
  return `${lines.join('\n')}\n`;
}

/** What is wrong with one session's observations. */
function observationProblems(session, list) {
  if (!Array.isArray(list) || !list.length) return ['holds no observations'];
  return list.flatMap((o, k) => {
    const at = `observation ${k + 1}`;
    const out = [];
    if (!KINDS.includes(o.kind)) out.push(`${at}: kind is one of ${KINDS.join(', ')}`);
    if (typeof o.what !== 'string' || !o.what.trim()) out.push(`${at}: has no "what"`);
    if (!Array.isArray(o.steps) || !o.steps.length) return [...out, `${at}: names no step`];
    const missing = o.steps.filter((n) => !saidAt(session, n));
    if (missing.length) return [...out, `${at}: the session has no step ${missing.join(', ')}`];
    if (o.quote !== undefined && !o.steps.some((n) => saidAt(session, n).some((t) => t.includes(straight(o.quote))))) out.push(`${at}: "${o.quote}" was not said at step ${o.steps.join(', ')}`);
    return out;
  });
}

/** What is wrong with a run's findings against its sessions ({ id:
 *  session }): shape, lengths, and every person, step and quote named. */
function findingsProblems(sessions, f, { max = DEFAULT_MAX } = {}) {
  if (!f || typeof f !== 'object') return ['findings.json is not a record'];
  const out = [];
  const long = (what, text, most) => {
    if (typeof text !== 'string' || !text.trim()) out.push(`${what} is missing`);
    else if (text.length > most) out.push(`${what} is ${text.length} characters, over ${most}`);
  };
  long('title', f.title, LIMITS.title);
  long('lede', f.lede, LIMITS.lede);
  if (!Array.isArray(f.takeaways) || f.takeaways.length !== TAKEAWAYS) out.push(`takeaways are ${TAKEAWAYS}, each a title and a text`);
  else f.takeaways.forEach((t, k) => { long(`takeaway ${k + 1}'s title`, t.title, LIMITS.takeawayTitle); long(`takeaway ${k + 1}'s text`, t.text, LIMITS.takeawayText); });
  const list = Array.isArray(f.findings) ? f.findings : [];
  if (!list.length) out.push('there are no findings');
  if (list.length > max) out.push(`${list.length} findings, over the ${max} asked for`);
  list.forEach((x, k) => {
    const at = `finding ${k + 1}`;
    long(`${at}'s title`, x.title, LIMITS.title);
    long(`${at}'s what`, x.what, LIMITS.what);
    if (!KINDS.includes(x.kind)) out.push(`${at}: kind is one of ${KINDS.join(', ')}`);
    const people = Array.isArray(x.people) ? x.people : [];
    if (!people.length) out.push(`${at}: names no people`);
    for (const id of people) if (!sessions[id]) out.push(`${at}: nobody on the run is "${id}"`);
    const evidence = Array.isArray(x.evidence) ? x.evidence : [];
    for (const id of people) if (sessions[id] && !evidence.some((e) => e.person === id)) out.push(`${at}: shows nothing of ${id}, who is named`);
    for (const e of evidence) {
      if (!people.includes(e.person)) out.push(`${at}: its evidence is of ${e.person}, who is not among its people`);
      else if (sessions[e.person]) {
        if (e.quote !== undefined && String(e.quote).length > LIMITS.quote) out.push(`${at}: a quote of ${e.person} is ${String(e.quote).length} characters, over ${LIMITS.quote}`);
        out.push(...evidenceProblems(sessions[e.person], e).map((w) => `${at}: ${e.person} ${w}`));
      }
    }
    if (evidence.filter((e) => e.shot).length > SHOTS_MAX) out.push(`${at}: shows more than ${SHOTS_MAX} screens`);
  });
  if (f.limits !== undefined && (!Array.isArray(f.limits) || f.limits.some((l) => typeof l !== 'string'))) out.push('limits is a list of sentences');
  else if (f.limits?.length) long('limits, together,', f.limits.join(' '), LIMITS.limits);
  return out;
}

/** A run read from its folder: its plan and each person's session, with
 *  what is not there yet named. */
function readRun(dir) {
  const panel = read(path.join(dir, 'panel.json'));
  const sessions = {};
  const wrong = [];
  for (const p of panel.people) {
    const file = path.join(dir, p.id, 'session.json');
    if (!fs.existsSync(file)) { wrong.push(`${p.id} has no session`); continue; }
    sessions[p.id] = read(file);
    if (!sessions[p.id].result) wrong.push(`${p.id}'s session is still open: end it or stop it`);
    else if (sessions[p.id].result !== 'stopped' && sessions[p.id].result !== 'idle') {
      const lacks = EXIT.filter((k) => !sessions[p.id].notes?.[k]);
      if (lacks.length) wrong.push(`${p.id} ended without saying: ${lacks.join(', ')}`);
    }
  }
  return { panel, sessions, wrong };
}

function main(args) {
  const maxAt = args.indexOf('--max');
  const max = maxAt >= 0 ? Number(args[maxAt + 1]) : DEFAULT_MAX;
  const [verb, run] = args.filter((a, k) => !a.startsWith('--') && args[k - 1] !== '--max');
  if (!run || !['digest', 'check'].includes(verb) || !Number.isInteger(max) || max < 1) throw new Error('usage: node panel-findings.js digest <run> | check <run> [--max N]');
  const dir = caseStudyPaths().panelDir(run);
  refuseTracked(dir);
  const { panel, sessions, wrong } = readRun(dir);
  if (verb === 'digest') {
    for (const p of panel.people.filter((x) => sessions[x.id])) {
      fs.writeFileSync(path.join(dir, p.id, 'digest.md'), digest(p.id, p, sessions[p.id]));
      const t = tally(sessions[p.id]);
      console.log(`${p.id}  ${t.result || 'open'}, ${t.used} of ${t.actions} actions, ${t.steps} steps${t.ease ? `, ease ${t.ease}/7` : ''}`);
    }
  } else {
    for (const id of Object.keys(sessions)) {
      const file = path.join(dir, id, 'observations.json');
      if (!fs.existsSync(file)) wrong.push(`${id} has no observations.json`);
      else wrong.push(...observationProblems(sessions[id], read(file)).map((w) => `${id}: ${w}`));
    }
    const file = path.join(dir, 'findings.json');
    if (fs.existsSync(file)) wrong.push(...findingsProblems(sessions, read(file), { max }));
    else console.log('no findings.json yet: the observations alone were checked');
  }
  for (const w of wrong) console.log(`✗ ${w}`);
  if (wrong.length) process.exitCode = 1;
  else if (verb === 'check') console.log('every person, step and quote named is in the records');
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`panel-findings: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { DEFAULT_MAX, EXIT, KINDS, LIMITS, SHOTS_MAX, TAKEAWAYS, digest, evidenceProblems, findingsProblems, observationProblems, readRun, saidAt, seenAt, straight, tally };
