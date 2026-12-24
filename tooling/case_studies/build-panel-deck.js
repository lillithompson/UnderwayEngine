#!/usr/bin/env node
'use strict';

// A UX panel's report as a slide deck (skills/run-ux-panel.md): the files
// of a Slides artifact, from the run's plan, its sessions and its checked
// findings. Two steps around the upload, as a review board's are
// (build-board.js):
//
//   node vendor/UnderwayEngine/tooling/case_studies/build-panel-deck.js <run> --prepare [--out <dir>]
//       the screens the findings show, copied to <dir>/upload/ and listed
//   node vendor/UnderwayEngine/tooling/case_studies/build-panel-deck.js <run> --fit [--out <dir>]
//       the slides drawn in Chrome, a picture each in <dir>/fit/, and refused
//       if a slide's words or pictures run past its margins; needs no upload
//   node vendor/UnderwayEngine/tooling/case_studies/build-panel-deck.js <run> [--out <dir>] [--deck <deck.json>]
//       the deck's files written to <dir>/deck/project/, from findings.json
//       and assets.json (each uploaded screen's url)
//
// <run> is the folder <caseStudies>/panels/<run>/ (paths.js). <dir> is by
// default <captureDir>/panels/<run>: a folder the publishing tools can
// attach files from. `--deck` is the deck.json the artifact holds, where
// its page has saved one: its starter slide becomes the cover and what it
// records of itself is kept. The deck is the Slides type's, in the one of
// its two shapes the artifact is in (inlineDeck): an index, a file a
// slide, and a stylesheet the slides share (project/deck.css), or, once
// the page has saved a starter slide, slides that carry their own styles.
// The findings are refused unless they pass
// panel-findings.js' check, so a slide never shows a quote nobody said.
//
// The deck: a cover; how the run worked; the people, four to a slide; the
// takeaways; how each person got on; a slide a finding, the worst first,
// with who met it, their words and the screens; what went well; and what
// a panel can and cannot say. How it looks is the project's
// scripts/case_studies/panel/theme.json, or THEME below.

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { esc } = require('./build-board.js');
const { CHROME, DEVICES } = require('./harness.js');
const { DEFAULT_MAX, findingsProblems, readRun, seenAt, straight, tally } = require('./panel-findings.js');
const { pad } = require('./panel.js');
const { caseStudyPaths, readJson: read, refuseTracked } = require('./paths.js');

const DECK_CSS = 'project/deck.css';
const THEME_FILE = path.join('scripts', 'case_studies', 'panel', 'theme.json');
/** A plain deck, for a project that has no theme of its own. */
const THEME = {
  app: '',
  colors: {
    paper: '#ffffff', card: '#f7f6f2', ink: '#1c1c22', soft: '#5b5d66', body: '#33353d', accent: '#2747b8',
    blocked: '#ffc2d9', slowed: '#ffd08f', annoyed: '#ffeb80', liked: '#d4f48c', plain: '#cfe6ff',
  },
  fonts: {
    title: { family: 'Georgia', stack: 'Georgia, serif', weight: 400 },
    text: { family: 'Arial', stack: 'Arial, sans-serif', weight: 400 },
    label: { family: 'Courier New', stack: "'Courier New', monospace", weight: 400 },
    note: { family: 'Georgia', stack: 'Georgia, serif', weight: 400, style: 'italic' },
  },
  corners: ['24px', '24px'],
  designSystem: null,
};
/** A slide: 1920 by 1080, its content inside these margins. */
const PAD = { top: 128, side: 128, bottom: 160 };
const SLIDE = { width: 1920, height: 1080 };
const SHOT_HEIGHT = 720;
/** The most width a finding's screens take, so its words keep their column. */
const SHOTS_WIDTH = 780;
const SHOT_GAP = 40;
/** Screens wider than this beside a finding leave its words a narrow
 *  column: they are set smaller, and one quote is shown. */
const ROOMY_SHOTS = 400;
const PEOPLE_PER_SLIDE = 4;
const ROWS_PER_SLIDE = 6;
/** Two quotes share a slide only when together they are this short. */
const TWO_QUOTES_MAX = 200;
/** What a person would tell a friend, on their row of the results: two
 *  lines of it. */
const FRIEND_MAX = 110;
/** A results row's bar and the label after it, together: a full bar leaves
 *  the label room for its longest words ("60 OF 60 · EASE 7/7"). */
const RESULT_WIDTH = 740;
const KIND_WORDS = { blocked: 'Blocked', slowed: 'Slowed', annoyed: 'Annoyed', liked: 'What went well' };

/** "Maya, June and Sam". */
const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const dayOf = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** `text` in a printer's quote marks and apostrophes, as a slide's words
 *  are set; what a person said is checked as they typed it, before this. */
const typeset = (text) => String(text)
  .replace(/"([^"]*)"/g, '\u201c$1\u201d')
  .replace(/(^|[\s(\u201c])'([^']*)'(?=$|[\s).,;:!?\u201d])/g, '$1\u2018$2\u2019')
  .replace(/'/g, '\u2019');

/** `text` cut at a word to `max` characters, the cut shown. */
const clip = (text, max) => (text.length <= max ? text : `${text.slice(0, text.lastIndexOf(' ', max - 1))}\u2026`);

/** A theme laid over the plain one, a level deep. */
function themeWith(own = {}) {
  return { ...THEME, ...own, colors: { ...THEME.colors, ...own.colors }, fonts: { ...THEME.fonts, ...own.fonts } };
}

/** The name a finding's screen is uploaded by. */
const shotName = (e) => `${e.person}-${e.step === 'end' ? 'end' : pad(e.step)}.png`;
/** When a person said a thing: "step 12", or as they stopped. */
const when = (step) => (step === 'end' ? 'as they stopped' : `step ${step}`);

/** The screens a run's findings show, each the one its person was looking
 *  at as they spoke (seenAt): [{ name, file, person, step, width }], a
 *  screen once however many findings show it. */
function shotsOf(dir, sessions, findings) {
  const seen = new Map();
  for (const f of findings.findings) {
    for (const e of f.evidence.filter((x) => x.shot)) {
      const session = sessions[e.person];
      const screen = DEVICES[session.device];
      const name = shotName(e);
      seen.set(name, { name, file: path.join(dir, e.person, seenAt(session, e.step)), person: e.person, step: e.step, width: Math.round((SHOT_HEIGHT * screen.width) / screen.height) });
    }
  }
  return [...seen.values()];
}

/** Whether the deck the artifact holds (`live`, its deck.json) is one of
 *  slides that carry their own styles: the Slides type's rule is that a
 *  deck with slides and no `format` stays so, and a new one has a shared
 *  stylesheet. */
const inlineDeck = (live = {}) => Boolean(live.order?.length) && !live.format;

/** What every slide shares, as CSS declarations: its page and its footer. */
function shared(theme) {
  const C = theme.colors;
  const { text, label } = theme.fonts;
  return {
    page: `background:${C.paper}; padding:${PAD.top}px ${PAD.side}px ${PAD.bottom}px; color:${C.ink}; font-family:${text.stack}; font-weight:${text.weight}`,
    foot: `position:absolute; left:${PAD.side}px; bottom:64px; width:${SLIDE.width - 2 * PAD.side}px; margin:0; font-family:${label.stack}; font-weight:${label.weight}; font-size:24px; line-height:1.2; letter-spacing:1px; color:${C.soft}`,
  };
}

/** The slides of a run, in order: [{ id, section, html }]. `assets` is
 *  each shot's name to its url; `coverId` the starter slide's id; `inline`
 *  has each slide carry what deck.css would (inlineDeck). */
function slidesOf({ panel, sessions, findings, shots, assets, theme, coverId = 'cover', inline = false }) {
  const own = shared(theme);
  const C = theme.colors;
  const font = (f) => `font-family:${f.stack}; font-weight:${f.weight}${f.style ? `; font-style:${f.style}` : ''}`;
  const F = { title: font(theme.fonts.title), text: font(theme.fonts.text), label: font(theme.fonts.label), note: font(theme.fonts.note) };
  const p = (style, text) => `<p style="margin:0; ${style}">${esc(typeset(text))}</p>`;
  const eyebrow = (t, color = C.soft) => p(`${F.label}; font-size:24px; line-height:1.3; letter-spacing:2px; color:${color}`, t.toUpperCase());
  const h2 = (t, size = 60) => `<h2 style="margin:0; ${F.title}; font-size:${size}px; line-height:1.1; color:${C.ink}">${esc(typeset(t))}</h2>`;
  const h3 = (t) => `<h3 style="margin:0; ${F.text}; font-weight:700; font-size:32px; line-height:1.25; color:${C.ink}">${esc(typeset(t))}</h3>`;
  const text = (t, size = 28) => p(`${F.text}; font-size:${size}px; line-height:1.4; color:${C.body}`, t);
  const small = (t, color = C.soft) => p(`${F.text}; font-size:24px; line-height:1.4; color:${color}`, t);
  const said = (t, size = 38, color = C.accent) => p(`${F.note}; font-size:${size}px; line-height:1.15; color:${color}`, `\u201c${t}\u201d`);
  const tag = (t, bg) => p(`${F.label}; font-size:24px; line-height:1.2; letter-spacing:1px; color:${C.ink}; background:${bg}; padding:8px 18px; border-radius:999px; white-space:nowrap`, t.toUpperCase());
  const row = (gap, ...kids) => `<div style="display:flex; gap:${gap}px; align-items:center">${kids.join('')}</div>`;
  const col = (gap, ...kids) => `<div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:${gap}px">${kids.join('\n')}</div>`;
  const card = (k, ...kids) => `<div style="flex:1; min-width:0; background:${C.card}; border:3px solid ${C.ink}; border-radius:${theme.corners[k % theme.corners.length]}; padding:36px; display:flex; flex-direction:column; gap:18px">${kids.join('\n')}</div>`;
  const cards = (...kids) => `<div style="display:flex; gap:32px; align-items:stretch">${kids.join('\n')}</div>`;
  const head = (eb, title) => `<div style="display:flex; flex-direction:column; gap:16px; margin-bottom:44px">${eyebrow(eb)}${h2(title)}</div>`;
  const shot = (s, alt) => `<div style="display:flex; flex-direction:column; gap:12px; width:${s.width}px">
<img src="${esc(assets[s.name])}" alt="${esc(alt)}" style="width:${s.width}px; height:${SHOT_HEIGHT}px; object-fit:cover; border:3px solid ${C.ink}; border-radius:28px">
${p(`${F.label}; font-size:24px; line-height:1.25; letter-spacing:1px; color:${C.soft}`, `${name(s.person)} \u00b7 ${when(s.step)}`.toUpperCase())}
</div>`;
  const beside = (words, shown) => `<div style="display:flex; gap:64px; align-items:flex-start">
${words}
${shown.length ? `<div style="display:flex; gap:${SHOT_GAP}px">${shown.join('\n')}</div>` : ''}
</div>`;
  const byId = Object.fromEntries(panel.people.map((x) => [x.id, x]));
  const name = (id) => byId[id].name;
  const people = panel.people.filter((x) => sessions[x.id]);
  const day = dayOf(Object.values(sessions).map((s) => s.started).sort()[0]);
  const foot = [theme.app, 'UX panel', day].filter(Boolean).join(' \u00b7 ');
  const section = (id, body, notes) => `<section id="${id}" ${inline ? `style="${own.page}"` : 'class="panel"'} data-transition="fade">
${body}
<p ${inline ? `style="${own.foot}"` : 'class="foot"'}>${esc(foot.toUpperCase())}</p>
<aside>${esc(typeset(notes))}</aside>
</section>
`;
  const tallies = Object.fromEntries(people.map((x) => [x.id, tally(sessions[x.id])]));
  const finished = people.filter((x) => tallies[x.id].result === 'done').length;
  /** What ending a session comes to: a run with no goal has nowhere to get. */
  const got = panel.goal ? 'got there' : 'finished their look';
  const groupName = (id) => panel.groups.find((g) => g.id === id)?.name || id;
  const screenWord = (d) => (d === 'phone' ? 'phone' : 'tablet');
  const seenBy = (s) => `What ${name(s.person)} was looking at, ${when(s.step)}.`;
  /** The shots of a finding that fit beside its words, and their width. */
  const shown = (f) => {
    const html = [];
    let wide = 0;
    for (const e of f.evidence.filter((x) => x.shot)) {
      const s = shots.find((x) => x.name === shotName(e));
      if (wide + s.width + (html.length ? SHOT_GAP : 0) > SHOTS_WIDTH) break;
      wide += s.width + (html.length ? SHOT_GAP : 0);
      html.push(shot(s, seenBy(s)));
    }
    return { html, wide };
  };
  const quotesOf = (f, roomy) => {
    const all = f.evidence.filter((e) => e.quote);
    return roomy && all.length > 1 && straight(all[0].quote).length + straight(all[1].quote).length <= TWO_QUOTES_MAX ? all.slice(0, 2) : all.slice(0, 1);
  };
  /** A finding's slide: its tags, what happened, the words and the screens. */
  const findingSlide = (f, tagsOf, last) => {
    const pics = shown(f);
    const roomy = pics.wide <= ROOMY_SHOTS;
    return beside(
      col(roomy ? 24 : 20,
        row(16, ...tagsOf, tag(`${f.people.length} of ${people.length} people`, C.plain)),
        h2(f.title, roomy ? 52 : 46),
        text(f.what, roomy ? 28 : 26),
        ...quotesOf(f, roomy).flatMap((e) => [said(straight(e.quote), roomy ? 38 : 34), small(`${name(e.person)}, ${byId[e.person].age}, ${when(e.step)}`)]),
        small(last),
      ),
      pics.html,
    );
  };
  const out = [];
  const add = (id, sec, body, notes) => out.push({ id, section: sec, html: section(id, body, notes) });
  const problems = findings.findings.filter((f) => f.kind !== 'liked');
  const liked = findings.findings.filter((f) => f.kind === 'liked');
  const first = shots[0];

  add(coverId, 'run', beside(
    col(32,
      eyebrow(`UX panel \u00b7 ${day}`),
      `<h1 style="margin:0; ${F.title}; font-size:96px; line-height:1.08; color:${C.ink}">${esc(typeset(findings.title))}</h1>`,
      p(`${F.text}; font-size:40px; line-height:1.3; color:${C.body}`, findings.lede),
      p(`${F.note}; font-size:48px; line-height:1.12; color:${C.accent}`, `${people.length} simulated people, ${finished} of them ${got}`),
    ),
    first ? [shot(first, seenBy(first))] : [],
  ), `${people.length} simulated people, each driving the app\u2019s web build on their own screen. Everything here is a hypothesis to check with real people.`);

  const steps = people.reduce((s, x) => s + tallies[x.id].steps, 0);
  add('method', 'run', `${head('How the run worked', 'Simulated people, driving the real app')}
${cards(
    card(0, h3('What they had'), text('A model played each person and used the app\u2019s web build on that person\u2019s screen, one touch at a time. It saw only a picture of the screen and the words on it. It had no code, no documents and no names for icons.')),
    card(1, h3('What was written down'), text('Before every touch each person said what they thought they were looking at and what they expected. A second reader went through each record, and every quote and step in this deck was checked against the records.')),
    card(2, h3('What it is not'), text('A panel of simulated people is not a measurement. Each finding is a hypothesis to check with real ones. A browser has no phone keyboard, share sheet, sound or haptics, so none of those was tested.')),
  )}
<div style="margin-top:40px">${small(panel.goal ? `Each was asked: \u201c${panel.goal}\u201d Nobody was told how. ${people.length} people, ${steps} steps in all.` : `Nobody was asked to do anything: each looked around as they would on a first open. ${people.length} people, ${steps} steps in all.`)}</div>`,
  'What each person is like is held by the session, not only asked for: how they read and how long they last are enforced.');

  for (let k = 0; k < people.length; k += PEOPLE_PER_SLIDE) {
    const some = people.slice(k, k + PEOPLE_PER_SLIDE);
    const n = Math.floor(k / PEOPLE_PER_SLIDE) + 1;
    add(`people-${n}`, 'run', `${head(`The panel${people.length > PEOPLE_PER_SLIDE ? `, ${n} of ${Math.ceil(people.length / PEOPLE_PER_SLIDE)}` : ''}`, panel.audience)}
${cards(...some.map((x, j) => {
    const t = tallies[x.id];
    return card(k + j,
      h3(`${x.name}, ${x.age}`),
      p(`${F.label}; font-size:24px; line-height:1.3; letter-spacing:1px; color:${C.soft}`, `${groupName(x.group)} \u00b7 ${screenWord(x.device)}${x.reads === 'skim' ? ' \u00b7 skims' : ''}`.toUpperCase()),
      text(x.about, 24),
      p(`${F.note}; font-size:34px; line-height:1.12; color:${C.accent}`, `${t.result === 'done' ? got : 'gave up'}, ${t.used} of ${t.actions} actions${t.ease ? `, ease ${t.ease}/7` : ''}`));
  }))}`, 'Each person is a record the session holds them to: their screen, whether they skim, and their patience in actions.');
  }

  add('takeaways', 'summary', `${head('Three things to take away', findings.title)}
${cards(...findings.takeaways.map((t, k) => card(k, p(`${F.title}; font-size:88px; line-height:1; color:${C.ink}`, String(k + 1)), h3(t.title), text(t.text))))}`,
  'The three things to remember if nothing else is read.');

  const most = Math.max(...people.map((x) => x.actions));
  for (let k = 0; k < people.length; k += ROWS_PER_SLIDE) {
    const some = people.slice(k, k + ROWS_PER_SLIDE);
    const n = Math.floor(k / ROWS_PER_SLIDE) + 1;
    add(`results-${n}`, 'summary', `${head('How each person got on', `${finished} of ${people.length} ${got}`)}
<div style="display:flex; flex-direction:column; gap:22px">
${some.map((x) => {
    const t = tallies[x.id];
    return `<div style="display:flex; align-items:center; gap:24px">
${p(`${F.text}; font-weight:700; font-size:28px; line-height:1.2; color:${C.ink}; width:200px`, x.name)}
<div style="width:${Math.round((t.used / most) * 420)}px; height:48px; background:${t.result === 'done' ? C.liked : C.blocked}; border:3px solid ${C.ink}; border-radius:14px"></div>
${p(`${F.label}; font-size:24px; letter-spacing:1px; color:${C.soft}; flex:none; min-width:${RESULT_WIDTH - Math.round((t.used / most) * 420)}px; white-space:nowrap`, `${t.used} of ${t.actions}${t.ease ? ` \u00b7 ease ${t.ease}/7` : ''}`.toUpperCase())}
${p(`${F.note}; font-size:32px; line-height:1.15; color:${C.accent}; flex:1; min-width:0`, `\u201c${clip(straight(sessions[x.id].notes?.friend || sessions[x.id].said || ''), FRIEND_MAX)}\u201d`)}
</div>`;
  }).join('\n')}
</div>
<div style="margin-top:28px">${small(`A bar is the actions a person used, of their patience: green ${got}, pink gave up. The handwriting is what each would tell a friend.`)}</div>`,
    'Looking is free; every touch, drag and typed word is an action.');
  }

  problems.forEach((f, k) => {
    const who = f.people.map(name);
    add(`finding-${k + 1}`, 'findings', findingSlide(f, [tag(`Finding ${k + 1}`, C.annoyed), tag(KIND_WORDS[f.kind], C[f.kind])], `Met by ${listed(who)}.`), `Met by ${listed(who)}. Every quote is from that person\u2019s record at the step named.`);
  });

  liked.forEach((f, k) => {
    const who = f.people.map(name);
    add(`worked-${k + 1}`, 'close', findingSlide(f, [tag(KIND_WORDS.liked, C.liked)], `Said by ${listed(who)}.`), 'What worked is worth as much care as what did not: a fix should not undo it.');
  });

  add('limits', 'close', `${head('What this run can and cannot say', 'A list of hypotheses, from simulated people')}
${cards(
    card(0, h3('Trust it for'), text('Where a first-time person\u2019s expectation and the screen part ways, and which words and icons do not explain themselves. Every finding points at a screen you can open.')),
    card(1, h3('Do not trust it for'), text('How many real people would meet each thing. A model is more patient and more articulate than the person it plays, and several of them are not independent the way strangers are.')),
    card(2, h3('What it leaves open'), text((findings.limits || []).join(' ') || 'What the phone\u2019s keyboard covers, how it feels in the hand, and anything the native app does that a browser does not.')),
  )}
<div style="margin-top:40px">${small('Nothing was filed as a bug. The sessions\u2019 records, frames and pictures are kept on the machine that ran them.')}</div>`,
  'A deck like this is the input to a decision, not the decision.');
  return out;
}

/** project/deck.css: what every slide shares, its page and its footer. */
function deckCss(theme) {
  const own = shared(theme);
  return `section.panel { ${own.page}; }\n.panel .foot { ${own.foot}; }\n`;
}

/** deck.json for `slides`, over the one the artifact holds (`live`): as
 *  the Slides type asks of a new deck, or, for a deck whose slides carry
 *  their own styles, with what it records of its shape left as it is. */
function deckIndex({ slides, title, theme, live = {}, now = new Date() }) {
  const SECTIONS = {
    run: 'What this run is and who took part.',
    summary: 'The takeaways and how each person got on.',
    findings: 'Each finding, with who met it, their words and the screens.',
    close: 'What went well, and what a panel cannot say.',
  };
  const sections = {};
  for (const [key, description] of Object.entries(SECTIONS)) {
    const start = slides.find((s) => s.section === key);
    if (start) sections[key] = { description, start: start.id };
  }
  const faces = {};
  for (const f of Object.values(theme.fonts)) if (f.href) faces[f.family.toLowerCase().replace(/[^a-z0-9]+/g, '-')] = { family: f.family, href: f.href };
  return {
    ...live,
    ...(inlineDeck(live) ? {} : { v: 5, createdOnFiles: live.createdOnFiles || { v: 1, at: now.toISOString() }, lists: 'css', format: { v: 1, shared: [DECK_CSS] } }),
    designSystems: theme.designSystem ? [{ ...theme.designSystem, copiedAt: now.toISOString() }] : [],
    faces,
    cover: slides[0].id,
    order: slides.map((s) => s.id),
    sections,
    title,
  };
}

/** A slide as a page of its own, to be measured: the theme's faces loaded,
 *  and each uploaded screen read from `local` (its url to a file). */
function fitPage(html, theme, local = {}) {
  const css = deckCss(theme);
  let out = html;
  for (const [url, file] of Object.entries(local)) out = out.split(`src="${esc(url)}"`).join(`src="${esc(pathToFileURL(file).href)}"`);
  const faces = Object.values(theme.fonts).filter((f) => f.href).map((f) => `<link rel="stylesheet" href="${esc(f.href)}">`).join('');
  return `<!doctype html><meta charset="utf-8">${faces}<style>*{box-sizing:border-box}body{margin:0}section{position:relative;width:${SLIDE.width}px;height:${SLIDE.height}px;overflow:hidden}aside{display:none}</style><style>${css}</style>${out}`;
}

/** IN THE PAGE: how far a slide's content reaches, its footer aside.
 *  Self-contained, as `evaluate` needs. */
function reach() {
  let right = 0;
  let bottom = 0;
  for (const e of document.querySelectorAll('section *')) {
    if (e.tagName === 'ASIDE' || getComputedStyle(e).position === 'absolute') continue;
    const r = e.getBoundingClientRect();
    right = Math.max(right, r.right);
    bottom = Math.max(bottom, r.bottom);
  }
  return { right: Math.round(right), bottom: Math.round(bottom) };
}

/** What of a slide's reach is past its margins, in words; '' when it fits. */
function overrun({ right, bottom }) {
  const over = [];
  if (bottom > SLIDE.height - PAD.bottom) over.push(`${bottom - (SLIDE.height - PAD.bottom)}px too tall`);
  if (right > SLIDE.width - PAD.side) over.push(`${right - (SLIDE.width - PAD.side)}px too wide`);
  return over.join(', ');
}

/** Draws every slide in Chrome and measures it: a picture each in
 *  `<outDir>/fit/`, and the slides that do not fit. */
async function fit(slides, theme, local, outDir) {
  const { chromium } = require('playwright-core');
  const dir = path.join(outDir, 'fit');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME });
  const over = [];
  try {
    const page = await browser.newPage({ viewport: SLIDE });
    for (const s of slides) {
      const file = path.join(dir, `${s.id}.html`);
      fs.writeFileSync(file, fitPage(s.html, theme, local));
      await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      const wrong = overrun(await page.evaluate(reach));
      await page.screenshot({ path: path.join(dir, `${s.id}.png`) });
      console.log(`${wrong ? '\u2717' : '\u2713'} ${s.id}${wrong ? `: ${wrong}` : ''}`);
      if (wrong) over.push(s.id);
    }
  } finally {
    await browser.close();
  }
  console.log(`a picture of each slide is in ${dir}`);
  if (over.length) throw new Error(`${over.length} slide(s) do not fit: ${over.join(', ')}. Shorten the finding's words, or show one screen fewer`);
}

function main(args) {
  const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
  const [run] = args.filter((a, k) => !a.startsWith('--') && !['--out', '--deck', '--max'].includes(args[k - 1]));
  if (!run) throw new Error('usage: node build-panel-deck.js <run> [--prepare|--fit] [--out <dir>] [--deck <deck.json>] [--max N]');
  const paths = caseStudyPaths();
  const dir = paths.panelDir(run);
  refuseTracked(dir);
  const outDir = path.resolve(value('--out') || path.join(paths.captureDir, 'panels', run));
  const { panel, sessions, wrong } = readRun(dir);
  const findings = read(path.join(dir, 'findings.json'));
  wrong.push(...findingsProblems(sessions, findings, { max: Number(value('--max')) || DEFAULT_MAX }));
  if (wrong.length) throw new Error(`the run is not ready for a deck:\n  ${wrong.join('\n  ')}`);
  const shots = shotsOf(dir, sessions, findings);
  if (args.includes('--prepare')) {
    const up = path.join(outDir, 'upload');
    fs.rmSync(up, { recursive: true, force: true });
    fs.mkdirSync(up, { recursive: true });
    for (const s of shots) fs.copyFileSync(s.file, path.join(up, s.name));
    console.log(`${shots.length} screens to upload, from ${up}:`);
    for (const s of shots) console.log(path.join(up, s.name));
    return;
  }
  const assetsFile = path.join(dir, 'assets.json');
  const assets = fs.existsSync(assetsFile) ? read(assetsFile) : {};
  // Measured before anything is uploaded, a screen has no url yet.
  if (args.includes('--fit')) for (const s of shots) assets[s.name] ??= `/_blob/${s.name}`;
  const missing = shots.filter((s) => !assets[s.name]).map((s) => s.name);
  if (missing.length) throw new Error(`assets.json has no url for ${missing.length} screen(s): ${missing.join(', ')}`);
  const themeFile = path.join(paths.root, THEME_FILE);
  const theme = themeWith(fs.existsSync(themeFile) ? read(themeFile) : {});
  const live = value('--deck') ? read(path.resolve(value('--deck'))) : {};
  const inline = inlineDeck(live);
  const slides = slidesOf({ panel, sessions, findings, shots, assets, theme, coverId: live.order?.[0] || 'cover', inline });
  if (args.includes('--fit')) {
    const local = Object.fromEntries(shots.map((s) => [assets[s.name], s.file]));
    return fit(slides, theme, local, outDir);
  }
  const project = path.join(outDir, 'deck', 'project');
  fs.rmSync(project, { recursive: true, force: true });
  fs.mkdirSync(path.join(project, 'slides'), { recursive: true });
  fs.writeFileSync(path.join(project, 'deck.json'), `${JSON.stringify(deckIndex({ slides, title: findings.title, theme, live }), null, 1)}\n`);
  if (!inline) fs.writeFileSync(path.join(outDir, 'deck', DECK_CSS), deckCss(theme));
  for (const s of slides) fs.writeFileSync(path.join(project, 'slides', `${s.id}.html`), s.html);
  console.log(`${slides.length} slides in ${project}, to publish in this order:`);
  console.log('project/deck.json');
  if (!inline) console.log(DECK_CSS);
  for (const s of slides) console.log(`project/slides/${s.id}.html`);
}

if (require.main === module) {
  Promise.resolve().then(() => main(process.argv.slice(2))).catch((e) => {
    console.error(`build-panel-deck: ${e.message}`);
    process.exit(1);
  });
}

module.exports = { FRIEND_MAX, KIND_WORDS, PAD, PEOPLE_PER_SLIDE, ROWS_PER_SLIDE, SHOTS_WIDTH, SHOT_HEIGHT, SLIDE, THEME, clip, deckCss, deckIndex, fitPage, inlineDeck, listed, overrun, shotsOf, slidesOf, themeWith, typeset };
