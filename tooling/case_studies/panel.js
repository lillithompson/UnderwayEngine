'use strict';

/**
 * A UX panel session: one simulated person's eyes and hands on the app, a
 * command at a time. Where a flow (harness.js, `filmstrip`) is a script that
 * knows its way, a session is driven by an agent playing a person who does
 * not: it is shown the screen, says what it thinks and what it expects, and
 * acts, and every step is kept, the frame beside the words.
 *
 * A session is a process that holds one browser on the project's web build
 * (the project's scripts/case_studies/harness.js, so nothing reaches
 * production) and answers commands on a local port. Run from the project's
 * root, `<dir>` the session's folder:
 *
 *   node panel.js <dir> start [--device phone] [--actions 40] [--reads all|skim]
 *                             [--goal "…"] [--route /] [--open key=value,…]
 *   node panel.js <dir> look [ms]            the screen, after `ms` of watching
 *   node panel.js <dir> tap "<words>"        words the screen shows, or
 *   node panel.js <dir> tap x,y              a place on it
 *   node panel.js <dir> draw x,y x,y …       a finger through the points
 *   node panel.js <dir> swipe up|down|left|right [x,y]
 *   node panel.js <dir> hold x,y [ms]        a long press
 *   node panel.js <dir> type "<text>"        into the field that has the caret
 *   node panel.js <dir> key Enter|Backspace [times]
 *   node panel.js <dir> rotate               the device turned a quarter
 *   node panel.js <dir> read                 stop and read what was skimmed
 *   node panel.js <dir> end done|gave-up --say "…"
 *   node panel.js <dir> stop                 the moderator's: close it now
 *
 * Everything that acts needs `--say` (what the person thinks they are
 * looking at) and `--expect` (what they think will happen), and any other
 * `--word "…"` is kept with the step as a note of that name. The answer to
 * every command is the screen as the person has it: a picture to read, a
 * pixel to a CSS px so a place on it is a place to tap, and the words on
 * it. What the person is like is held here and not only in the agent's
 * brief: `--reads skim` blurs every passage longer than SKIM_WORDS in the
 * picture and leaves it out of the words, until a `read`; `--actions` is
 * their patience, and the session refuses the action past it. The names an
 * icon is read aloud by are never given: a person sees a picture.
 *
 * A step's screen is snapped once it is still (`settle`), so a sheet is
 * not caught half way up; what never stops, as a run does not, is snapped
 * moving and the step says so. What a browser cannot show is not here: the
 * phone's keyboard is not drawn over the page, and nothing of the native
 * shell is.
 *
 * `<dir>` ends with session.json (what was asked and every step: what was
 * done and where, what was under the finger, what was said, whether the
 * screen changed and whether it was still moving), frames/ (each step's
 * screen as a capture's frames are, with its words) and views/ (what the
 * person was shown). A session is made to be thrown away: its place is
 * the project's own ux-panels/ (paths.js, `panelDir`), which the
 * project's .gitignore lists, and `start` refuses a folder whose files
 * git would take.
 */

const { execFileSync, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { DEVICES, rotated } = require('./harness.js');
const { PANELS_DIR, projectRoot } = require('./paths.js');

/** What spends the person's patience: everything but looking. */
const ACTS = ['tap', 'draw', 'swipe', 'hold', 'type', 'key', 'rotate', 'read'];
/** The keys a phone's keyboard has that are not letters. */
const KEYS = ['Enter', 'Backspace'];
const READS = ['all', 'skim'];
const RESULTS = ['done', 'gave-up'];
/** A passage of more words than this is one a skimmer's eye passes over. */
const SKIM_WORDS = 7;
/** A finger's stroke is moved through points no further apart than this,
 *  CSS px, so the page sees a drag and not a jump. */
const STROKE_STEP = 10;
/** How far a swipe carries the finger, as a part of the screen's length
 *  that way. */
const SWIPE_PART = 0.4;
/** A session nobody has spoken to for this long closes itself, so no
 *  browser is left running behind an agent that stopped. */
const IDLE_MS = 30 * 60 * 1000;
/** A screen is still when two pictures of it this far apart are alike,
 *  and is waited for this long at most. */
const SETTLE_GAP_MS = 200;
const SETTLE_MAX_MS = 1600;
const DEFAULTS = { device: 'phone', actions: 40, reads: 'all', goal: '', route: '/', open: {} };

/**
 * A command's words: what is not a `--flag` in order, and each flag with
 * the words after it. `node panel.js <dir> tap "Next" --say "…"` is
 * parseCommand(['tap', 'Next', '--say', '…']).
 */
function parseCommand(argv) {
  const args = [];
  const notes = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i]);
    if (a.startsWith('--') && a.length > 2) {
      const value = argv[i + 1];
      if (value === undefined || String(value).startsWith('--')) throw new Error(`${a} needs its words after it`);
      notes[a.slice(2)] = String(value);
      i += 1;
    } else {
      args.push(a);
    }
  }
  const [verb, ...rest] = args;
  if (!verb) throw new Error('no command: look, tap, draw, swipe, hold, type, key, rotate, read or end');
  return { verb, args: rest, notes };
}

/** `--open firstOpen=true,token=abc`: what the project's `open` is given
 *  beside the device, a value read as JSON where it is JSON. */
function openOptions(text) {
  const out = {};
  for (const pair of String(text || '').split(',').filter(Boolean)) {
    const at = pair.indexOf('=');
    if (at < 1) throw new Error(`--open takes key=value, not "${pair}"`);
    const value = pair.slice(at + 1);
    try {
      out[pair.slice(0, at)] = JSON.parse(value);
    } catch {
      out[pair.slice(0, at)] = value;
    }
  }
  return out;
}

/** What `start` was asked for, checked, over the defaults. */
function sessionOptions(notes = {}) {
  const o = { ...DEFAULTS, ...notes };
  if (!DEVICES[o.device]) throw new Error(`no device "${o.device}"; use one of ${Object.keys(DEVICES).join(', ')}`);
  if (!READS.includes(o.reads)) throw new Error(`--reads is ${READS.join(' or ')}, not "${o.reads}"`);
  const actions = Number(o.actions);
  if (!Number.isInteger(actions) || actions < 1) throw new Error(`--actions is a whole number of actions, not "${o.actions}"`);
  return { device: o.device, actions, reads: o.reads, goal: String(o.goal), route: String(o.route), open: typeof o.open === 'string' ? openOptions(o.open) : o.open };
}

/** "195,790" as a place on `screen`, or an error that says where the
 *  screen ends. */
function parsePoint(text, screen) {
  const m = /^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(String(text ?? ''));
  if (!m) throw new Error(`a place is x,y from the top left corner, not "${text}"`);
  const x = Number(m[1]);
  const y = Number(m[2]);
  if (x >= screen.width || y >= screen.height) throw new Error(`${x},${y} is off the screen, which is ${screen.width} by ${screen.height}`);
  return [x, y];
}

/** `points` with enough between them that none is further than `step` from
 *  the one before: a finger's path, not its corners. */
function stroke(points, step = STROKE_STEP) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= n; k += 1) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

/** The two ends of a swipe: the finger carried `direction` from `from`
 *  (the screen's middle by default), SWIPE_PART of the screen's length
 *  that way, and kept on the screen. A swipe up is the finger going up,
 *  which brings up what is below. */
function swipeEnds(direction, screen, from = [screen.width / 2, screen.height / 2]) {
  const by = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[direction];
  if (!by) throw new Error(`a swipe goes up, down, left or right, not "${direction}"`);
  const far = (by[0] ? screen.width : screen.height) * SWIPE_PART;
  const keep = (v, max) => Math.min(Math.max(v, 8), max - 8);
  return [from, [keep(from[0] + by[0] * far, screen.width), keep(from[1] + by[1] * far, screen.height)]];
}

/** The words of a screen (harness.js, `screenWords().shown`) as this
 *  person takes them in: all of them, or for a skimmer the short ones
 *  `read` and the passages `skipped`. */
function wordsFor(shown, reads) {
  if (reads !== 'skim') return { read: shown, skipped: [] };
  const long = (w) => w.text.split(/\s+/).length > SKIM_WORDS;
  return { read: shown.filter((w) => !long(w)), skipped: shown.filter(long) };
}

/** The middle of a word on the screen, where a finger aimed at it lands:
 *  of as much of it as is on `screen`, since a word half off the edge (a
 *  card in a row that scrolls) is shown and can be pressed where it shows. */
function middle(w, screen) {
  const mid = (from, size, max) => {
    const a = screen ? Math.max(from, 0) : from;
    const b = screen ? Math.min(from + size, max) : from + size;
    // The last place on a screen is one short of its size (parsePoint).
    return screen ? Math.min(Math.round((a + b) / 2), max - 1) : Math.round((a + b) / 2);
  };
  return [mid(w.x, w.w ?? 0, screen?.width), mid(w.y, w.h ?? 0, screen?.height)];
}

/** The word of `read` that says `text`: exactly, else whatever the capitals. */
function wordSaying(read, text) {
  const t = String(text).trim();
  return read.find((w) => w.text === t) ?? read.find((w) => w.text.toLowerCase() === t.toLowerCase()) ?? null;
}

/**
 * IN THE PAGE: what a finger at (x, y) is on, for the session's record and
 * never for the person: the nearest thing around it that is pressed or
 * named, by its tag, its role, the name it is read aloud by and its words.
 * Self-contained, as `evaluate` needs.
 */
function whatIsAt({ x, y }) {
  const hit = document.elementFromPoint(x, y);
  if (!hit) return null;
  let e = hit;
  while (e && e !== document.body && !(e.tagName === 'BUTTON' || e.tagName === 'A' || e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'CANVAS' || e.getAttribute('role') || e.getAttribute('aria-label'))) e = e.parentElement;
  const of = e && e !== document.body ? e : hit;
  return {
    tag: of.tagName.toLowerCase(),
    role: of.getAttribute('role'),
    label: of.getAttribute('aria-label'),
    // An icon font's glyph is a picture, not a word (harness.js, screenWords).
    text: (of.innerText || of.value || '').replace(/[\u{E000}-\u{F8FF}\u{F0000}-\u{10FFFF}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80),
  };
}

/** IN THE PAGE: a blur laid over each of `rects`, for the picture a
 *  skimmer is shown. Nothing of the page's own is changed, and `unveil`
 *  takes it away. Self-contained, as `evaluate` needs. */
function veil(rects) {
  const host = document.createElement('div');
  host.id = 'uw-panel-veil';
  host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none';
  for (const r of rects) {
    const d = document.createElement('div');
    d.style.cssText = `position:fixed;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px)`;
    host.appendChild(d);
  }
  document.body.appendChild(host);
}

/** IN THE PAGE: `veil` taken away. */
function unveil() {
  const host = document.getElementById('uw-panel-veil');
  if (host) host.remove();
}

/** What a command is answered with: the screen as the person has it. */
function screenText({ n, used, actions, screen, view, read, skipped }) {
  const lines = [
    `Step ${n}. ${used} of ${actions} actions used.`,
    `The screen now, ${screen.width} by ${screen.height}. Read this picture to see it:`,
    `  ${view}`,
    read.length ? 'The words on it, each after the x,y of its middle from the top left corner:' : 'There are no words on it.',
    ...read.map((w) => `  ${middle(w, screen).join(',')}  ${w.text}`),
  ];
  if (skipped.length) lines.push(`${skipped.length === 1 ? 'One longer passage is' : `${skipped.length} longer passages are`} there that you passed over. "read" stops to read, and costs an action.`);
  return lines.join('\n');
}

const pad = (n) => String(n).padStart(2, '0');
const hashOf = (shot) => crypto.createHash('sha1').update(shot).digest('hex');

/** Wait for `page` to be still: true once two pictures `gapMs` apart are
 *  alike, false when `maxMs` have gone and it is moving yet. */
async function settle(page, { gapMs = SETTLE_GAP_MS, maxMs = SETTLE_MAX_MS } = {}) {
  let before = hashOf(await page.screenshot({ scale: 'css' }));
  for (let waited = 0; waited < maxMs; waited += gapMs) {
    await page.waitForTimeout(gapMs);
    const now = hashOf(await page.screenshot({ scale: 'css' }));
    if (now === before) return true;
    before = now;
  }
  return false;
}

/**
 * One person's session over `h`, a browser the project's harness opened
 * with its frames going to `<dir>/frames`. `command({ verb, args, notes })`
 * does one thing and answers with `{ text }`, or throws what the person is
 * to be told, having done nothing.
 */
function createSession(h, { dir, device = DEFAULTS.device, actions = DEFAULTS.actions, reads = DEFAULTS.reads, goal = '', now = () => new Date().toISOString() }) {
  const touch = DEVICES[device].touch;
  let screen = { width: DEVICES[device].width, height: DEVICES[device].height };
  const state = { goal, device, reads, actions, started: now(), ended: null, result: null, said: null, steps: [] };
  /** The last screen the person was shown: its words, and its picture's hash. */
  let last = null;
  let errorsSeen = 0;
  fs.mkdirSync(path.join(dir, 'views'), { recursive: true });

  const used = () => state.steps.filter((s) => ACTS.includes(s.verb)).length;
  const save = () => fs.writeFileSync(path.join(dir, 'session.json'), `${JSON.stringify(state, null, 2)}\n`);

  /** The screen snapped as a frame and as the person's view of it, and
   *  the step written down. */
  async function step(verb, did, notes, as = reads) {
    const n = state.steps.length + 1;
    const still = await settle(h.page);
    const frame = await h.snap(verb);
    const words = JSON.parse(fs.readFileSync(frame.replace(/\.png$/, '.words.json'), 'utf8'));
    const seen = wordsFor(words.shown, as);
    const view = path.join(dir, 'views', `${pad(n)}.png`);
    // Whether the picture changed is asked of the screen as it is, so a
    // skimmer's blur going on or coming off is no change. Their view is a
    // second picture, taken under the veil.
    const clear = await h.page.screenshot({ scale: 'css' });
    const hash = hashOf(clear);
    if (seen.skipped.length) {
      await h.page.evaluate(veil, seen.skipped.map(({ x, y, w, h: tall }) => ({ x, y, w, h: tall })));
      try {
        await h.page.screenshot({ path: view, scale: 'css' });
      } finally {
        await h.page.evaluate(unveil);
      }
    } else {
      fs.writeFileSync(view, clear);
    }
    const { say = null, expect = null, ...rest } = notes;
    state.steps.push({
      n, verb, ...did, say, expect, notes: rest,
      frame: path.relative(dir, frame).split(path.sep).join('/'),
      view: `views/${pad(n)}.png`,
      changed: last ? hash !== last.hash : null,
      moving: !still,
      skipped: seen.skipped.length,
      errors: h.errors.slice(errorsSeen),
      time: now(),
    });
    errorsSeen = h.errors.length;
    screen = words.screen;
    last = { read: seen.read, hash };
    save();
    return { text: screenText({ n, used: used(), actions, screen, view, read: seen.read, skipped: seen.skipped }) };
  }

  /** A finger put down at a place and taken up. */
  async function tapAt([x, y]) {
    if (touch) await h.page.touchscreen.tap(x, y);
    else await h.page.mouse.click(x, y);
  }

  /** Each act: its arguments checked, then done; what it was done to. */
  const act = {
    async tap(args) {
      if (!args.length) throw new Error('tap what? Words the screen shows, or a place as x,y');
      const target = args.join(' ');
      let at;
      if (/^[\d.]+,[\d.]+$/.test(target)) {
        at = parsePoint(target, screen);
      } else {
        if (!last) throw new Error('look at the screen first');
        const word = wordSaying(last.read, target);
        if (!word) throw new Error(`the screen does not show "${target}" to you. Tap words it shows, or a place as x,y`);
        at = middle(word, screen);
      }
      const hit = await h.page.evaluate(whatIsAt, { x: at[0], y: at[1] });
      await tapAt(at);
      return { target, at, hit };
    },
    async draw(args) {
      if (args.length < 2) throw new Error('draw through at least two places, each x,y');
      const points = args.map((a) => parsePoint(a, screen));
      const hit = await h.page.evaluate(whatIsAt, { x: points[0][0], y: points[0][1] });
      await h.draw(stroke(points));
      return { target: args.join(' '), at: points[0], hit };
    },
    async swipe([direction, from]) {
      const ends = swipeEnds(direction, screen, from ? parsePoint(from, screen) : undefined);
      const hit = await h.page.evaluate(whatIsAt, { x: ends[0][0], y: ends[0][1] });
      await h.draw(stroke(ends));
      return { target: direction, at: ends[0], hit };
    },
    async hold([place, ms = '900']) {
      const at = parsePoint(place, screen);
      const held = Number(ms);
      if (!(held > 0 && held <= 5000)) throw new Error(`a hold lasts up to 5000 ms, not "${ms}"`);
      const hit = await h.page.evaluate(whatIsAt, { x: at[0], y: at[1] });
      await h.hold(at[0], at[1], held);
      return { target: place, at, hit };
    },
    async type(args) {
      const text = args.join(' ');
      if (!text) throw new Error('type what?');
      await h.page.keyboard.type(text, { delay: 30 });
      return { target: text };
    },
    async key([name, times = '1']) {
      if (!KEYS.includes(name)) throw new Error(`the keys are ${KEYS.join(' and ')}, not "${name}"`);
      const n = Number(times);
      if (!Number.isInteger(n) || n < 1 || n > 60) throw new Error(`press it 1 to 60 times, not "${times}"`);
      for (let i = 0; i < n; i += 1) await h.page.keyboard.press(name);
      return { target: n > 1 ? `${name} ×${n}` : name };
    },
    async rotate() {
      if (!touch) throw new Error('only a phone or a tablet is turned');
      await h.rotate();
      screen = rotated(screen);
      return { target: `${screen.width} by ${screen.height}` };
    },
    async read() {
      return { target: null };
    },
  };

  async function command({ verb, args = [], notes = {} }) {
    if (state.result) throw new Error(`this session has ended (${state.result})`);
    if (verb === 'look') {
      const ms = args.length ? Number(args[0]) : 0;
      if (!(ms >= 0 && ms <= 30000)) throw new Error(`watch for up to 30000 ms, not "${args[0]}"`);
      if (ms) await h.page.waitForTimeout(ms);
      return step('look', { target: ms ? `${ms} ms` : null }, notes);
    }
    if (verb === 'end') {
      if (!RESULTS.includes(args[0])) throw new Error(`end ${RESULTS.join(' or end ')}, with --say "…" for why`);
      if (!notes.say) throw new Error('say how it went (--say) as you end');
      return finish(args[0], notes);
    }
    if (!ACTS.includes(verb)) throw new Error(`no such command: ${verb}`);
    if (!notes.say || !notes.expect) throw new Error('say what you think you are looking at (--say) and what you expect to happen (--expect) before you act');
    if (used() >= actions) throw new Error(`that was all the patience this person has, ${actions} actions. End the session: end gave-up, or end done`);
    const did = await act[verb](args);
    return step(verb, did, notes, verb === 'read' ? 'all' : reads);
  }

  /** The session over: as the person ended it, or `stopped` by the
   *  moderator, or `idle`. */
  function finish(result, notes = {}) {
    if (!state.result) {
      const { say = null, ...rest } = notes;
      Object.assign(state, { result, ended: now(), said: say, notes: rest });
      delete state.server;
      save();
    }
    return { text: `The session is over: ${state.result}. ${state.steps.length} steps, ${used()} of ${actions} actions.`, over: true };
  }

  return { command, finish, save, state };
}

/**
 * A session's port: POST a command as JSON, and it is answered `{ ok, text }`
 * in the order the commands came. `onOver` is called after the answer to
 * the command that ended the session. Only this machine can reach it.
 */
function listen(session, { port = 0, onOver = () => {}, idleMs = IDLE_MS } = {}) {
  let queue = Promise.resolve();
  let idle = null;
  let over = false;
  const done = () => {
    if (over) return;
    over = true;
    clearTimeout(idle);
    onOver();
  };
  const wake = () => {
    clearTimeout(idle);
    idle = setTimeout(() => { session.finish('idle'); done(); }, idleMs);
    if (idle.unref) idle.unref();
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      wake();
      queue = queue.then(async () => {
        let answer;
        try {
          const cmd = JSON.parse(body || '{}');
          const out = cmd.verb === 'stop' ? session.finish('stopped') : await session.command(cmd);
          answer = { ok: true, ...out };
        } catch (e) {
          answer = { ok: false, text: e.message };
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answer), () => { if (answer.over) done(); });
        // An answer that could not be sent (whoever asked has gone) must
        // not leave every later command unanswered.
      }).catch(() => {});
    });
  });
  wake();
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

/** Where the session whose record is `file` answers, or null: no record,
 *  a session that is over, or a record read while it was being written. */
function serverOf(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).server ?? null;
  } catch {
    return null;
  }
}

/** A command sent to the session in `dir`, and its answer. */
async function send(dir, cmd) {
  const server = serverOf(path.join(dir, 'session.json'));
  if (!server) throw new Error(`no session is running in ${dir}`);
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${server.port}/`, { method: 'POST', body: JSON.stringify(cmd) });
  } catch {
    throw new Error(`the session in ${dir} is not answering: it has ended or was closed`);
  }
  return res.json();
}

/** The session's own process: the project's browser opened on its route,
 *  and the port answered until the session is over. */
async function serve(dir, options) {
  // eslint-disable-next-line global-require, import/no-dynamic-require
  const { open, ORIGIN } = require(path.join(projectRoot(), 'scripts', 'case_studies', 'harness.js'));
  const h = await open({ ...options.open, outDir: path.join(dir, 'frames'), device: options.device });
  await h.page.goto(`${ORIGIN}${options.route}`, { waitUntil: 'load' });
  const session = createSession(h, { dir, ...options });
  const server = await listen(session, {
    onOver: async () => {
      session.save();
      server.close();
      await h.browser.close().catch(() => {});
      process.exit(0);
    },
  });
  // Where `send` finds it, for as long as it is open (`finish` takes it out).
  session.state.server = { port: server.address().port, pid: process.pid };
  session.save();
}

/** Whether git would take the files of `dir` (which need not be there
 *  yet): it is in a repository, and nothing there ignores it. */
function tracked(dir) {
  let at = dir;
  while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at);
  try {
    execFileSync('git', ['-C', at, 'check-ignore', '-q', path.join(dir, 'session.json')], { stdio: 'ignore' });
    return false;
  } catch (e) {
    // 1 is git's "not ignored"; anything else is no repository, or no git.
    return e.status === 1;
  }
}

/** `start`: the session's process set going on its own, and waited for
 *  until it answers. A folder that holds a session already is refused,
 *  and so is one whose files git would take: sessions are thrown away. */
async function start(dir, notes, { timeoutMs = 90000 } = {}) {
  const options = sessionOptions(notes);
  const file = path.join(dir, 'session.json');
  if (fs.existsSync(file)) throw new Error(`${dir} holds a session already: give this one a folder of its own`);
  if (tracked(dir)) throw new Error(`${dir} is in a repository that would take a session's files. Keep sessions in the project's ${PANELS_DIR}/, with "${PANELS_DIR}/" in its .gitignore`);
  fs.mkdirSync(dir, { recursive: true });
  const log = path.join(dir, 'server.log');
  const out = fs.openSync(log, 'a');
  const child = spawn(process.execPath, [__filename, dir, 'serve', JSON.stringify(options)], { detached: true, stdio: ['ignore', out, out], windowsHide: true });
  let exited = null;
  child.on('exit', (code) => { exited = code; });
  child.unref();
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (exited !== null) throw new Error(`the session did not start:\n${fs.readFileSync(log, 'utf8').slice(-1500)}`);
    if (serverOf(file)) return options;
    await new Promise((r) => { setTimeout(r, 250); });
  }
  throw new Error(`the session did not start in ${timeoutMs / 1000} s; see ${log}`);
}

async function main(argv) {
  const [dirArg, ...rest] = argv;
  if (!dirArg || !rest.length) throw new Error('usage: node panel.js <dir> <command> … (see the head of panel.js)');
  const dir = path.resolve(dirArg);
  if (rest[0] === 'serve') return serve(dir, JSON.parse(rest[1]));
  const cmd = parseCommand(rest);
  if (cmd.verb === 'start') {
    const o = await start(dir, cmd.notes);
    console.log(`A session is open in ${dir}: device ${o.device}, ${o.actions} actions, reads ${o.reads}. "look" shows the screen.`);
    return undefined;
  }
  const answer = await send(dir, cmd);
  console.log(answer.text);
  if (!answer.ok) process.exitCode = 1;
  return undefined;
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}

module.exports = { ACTS, DEFAULTS, KEYS, READS, RESULTS, SETTLE_GAP_MS, SETTLE_MAX_MS, SKIM_WORDS, STROKE_STEP, createSession, listen, middle, openOptions, parseCommand, parsePoint, screenText, send, serverOf, sessionOptions, settle, start, stroke, swipeEnds, tracked, unveil, veil, whatIsAt, wordSaying, wordsFor };
