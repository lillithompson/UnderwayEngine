import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A UX panel session (tooling/case_studies/panel.js): what a command's
// words are, where a finger goes, what a skimmer is shown, what a session
// refuses and what it writes down. A stand-in for the harness's browser
// takes the place of Chrome, and the port is a real one on this machine.

/* eslint-disable @typescript-eslint/no-var-requires */
const {
  ACTS, SETTLE_GAP_MS, SETTLE_MAX_MS, SKIM_WORDS, STROKE_STEP, createSession, listen, middle, openOptions, parseCommand, parsePoint, screenText, send,
  serverOf, sessionOptions, settle, start, stroke, swipeEnds, whatIsAt, wordSaying, wordsFor,
} = require('../case_studies/panel.js');
/* eslint-enable @typescript-eslint/no-var-requires */

type Word = { text: string; x: number; y: number; w: number; h: number };
type Point = [number, number];
type Step = {
  n: number; verb: string; target: string | null; at?: Point; hit?: { label: string | null }; say: string | null; expect: string | null;
  notes: Record<string, string>; frame: string; view: string; changed: boolean | null; moving: boolean; skipped: number; errors: string[];
};
type Answer = { ok?: boolean; text: string; over?: boolean };
type Command = { verb: string; args?: string[]; notes?: Record<string, string> };

const PHONE = { width: 390, height: 844 };
const word = (text: string, x: number, y: number, w = 100, h = 20): Word => ({ text, x, y, w, h });
const LONG = 'An Inkling is a little robot with a pen. Wherever it goes, it draws.';
const THINKING = { say: 'a button', expect: 'the next page' };

describe('a panel session\'s commands', () => {
  it('takes what is not a flag in order, and each flag with its words', () => {
    expect(parseCommand(['tap', 'Make', 'one', '--say', 'a big button', '--expect', 'a new page', '--ease', '5'])).toEqual({
      verb: 'tap', args: ['Make', 'one'], notes: { say: 'a big button', expect: 'a new page', ease: '5' },
    });
    expect(parseCommand(['look'])).toEqual({ verb: 'look', args: [], notes: {} });
  });

  it('refuses a flag with no words and a command that is none', () => {
    expect(() => parseCommand(['tap', 'Next', '--say'])).toThrow('--say needs its words');
    expect(() => parseCommand(['tap', '--say', '--expect', 'x'])).toThrow('--say needs its words');
    expect(() => parseCommand(['--say', 'hello'])).toThrow('no command');
  });

  it('reads what the project\'s open is given, a value as JSON where it is JSON', () => {
    expect(openOptions('firstOpen=true,token=abc,count=3')).toEqual({ firstOpen: true, token: 'abc', count: 3 });
    expect(openOptions('')).toEqual({});
    expect(() => openOptions('firstOpen')).toThrow('key=value');
  });

  it('starts a session on a phone that reads everything, and checks what it is asked', () => {
    expect(sessionOptions()).toEqual({ device: 'phone', actions: 40, reads: 'all', goal: '', route: '/', open: {} });
    expect(sessionOptions({ device: 'ipad', actions: '12', reads: 'skim', goal: 'Make one', open: 'firstOpen=true' })).toEqual({
      device: 'ipad', actions: 12, reads: 'skim', goal: 'Make one', route: '/', open: { firstOpen: true },
    });
    expect(() => sessionOptions({ device: 'watch' })).toThrow('no device "watch"');
    expect(() => sessionOptions({ reads: 'aloud' })).toThrow('--reads is all or skim');
    expect(() => sessionOptions({ actions: '0' })).toThrow('whole number');
  });
});

describe('where a finger goes', () => {
  it('reads a place on the screen and refuses one off it', () => {
    expect(parsePoint('195,790', PHONE)).toEqual([195, 790]);
    expect(parsePoint('10.5,0', PHONE)).toEqual([10.5, 0]);
    expect(() => parsePoint('390,10', PHONE)).toThrow('off the screen, which is 390 by 844');
    expect(() => parsePoint('Next', PHONE)).toThrow('x,y from the top left corner');
  });

  it('moves a stroke through points no further apart than a step, from its first to its last', () => {
    const s: Point[] = stroke([[0, 0], [100, 0], [100, 35]]);
    expect(s[0]).toEqual([0, 0]);
    expect(s[s.length - 1]).toEqual([100, 35]);
    expect(s).toContainEqual([100, 0]);
    for (let i = 1; i < s.length; i += 1) expect(Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1])).toBeLessThanOrEqual(STROKE_STEP + 1e-9);
  });

  it('carries a swipe part of the screen from its middle, and keeps it on the screen', () => {
    expect(swipeEnds('up', PHONE)).toEqual([[195, 422], [195, 422 - 844 * 0.4]]);
    expect(swipeEnds('right', PHONE, [380, 100])).toEqual([[380, 100], [382, 100]]);
    expect(swipeEnds('down', PHONE, [10, 800])[1]).toEqual([10, 836]);
    expect(() => swipeEnds('around', PHONE)).toThrow('up, down, left or right');
  });

  it('aims at a word\'s middle, found whatever its capitals', () => {
    const read = [word('1 OF 5', 300, 10, 60, 20), word('Next', 200, 700)];
    expect(middle(read[1])).toEqual([250, 710]);
    // A word half off the screen is aimed at where it shows.
    expect(middle(word('Next card', 340, 830, 120, 40), PHONE)).toEqual([365, 837]);
    expect(middle(word('Last card', -60, 100, 100, 20), PHONE)).toEqual([20, 110]);
    expect(middle(read[1], PHONE)).toEqual([250, 710]);
    // A sliver at the very edge is still a place on the screen.
    expect(middle(word('Edge', 390, 844, 40, 20), PHONE)).toEqual([389, 843]);
    expect(wordSaying(read, 'Next')).toBe(read[1]);
    expect(wordSaying(read, ' 1 of 5 ')).toBe(read[0]);
    expect(wordSaying(read, 'Back')).toBeNull();
    // A word asked for by part of it is the one word that holds that part.
    const more = [...read, word('+ Choose a main motion', 60, 170, 200, 30), word('Next card', 20, 400, 90, 20)];
    expect(wordSaying(more, 'choose a main motion')).toBe(more[more.length - 2]);
    expect(wordSaying(more, 'Next')).toBe(more[1]);
    expect(wordSaying(more, 'card')).toBe(more[more.length - 1]);
    expect(wordSaying(more, 'e')).toBeNull();
    expect(wordSaying(more, ' ')).toBeNull();
  });

  it('says what is under a finger by the nearest thing that is pressed or named', () => {
    type El = { tagName: string; parentElement: El | null; innerText: string; attrs: Record<string, string>; getAttribute(k: string): string | null };
    const el = (tagName: string, innerText: string, parentElement: El | null, attrs: Record<string, string> = {}): El => ({
      tagName, innerText, parentElement, attrs, getAttribute(k) { return this.attrs[k] ?? null; },
    });
    const body = el('BODY', '', null);
    const button = el('DIV', 'Next', body, { role: 'button', 'aria-label': 'Go on' });
    const label = el('SPAN', 'Next', button);
    const plain = el('P', 'Some   words', body);
    const g = globalThis as unknown as Record<string, unknown>;
    try {
      g.document = { body, elementFromPoint: (x: number) => (x < 100 ? label : x < 200 ? plain : null) };
      expect(whatIsAt({ x: 50, y: 10 })).toEqual({ tag: 'div', role: 'button', label: 'Go on', text: 'Next' });
      expect(whatIsAt({ x: 150, y: 10 })).toEqual({ tag: 'p', role: null, label: null, text: 'Some words' });
      expect(whatIsAt({ x: 250, y: 10 })).toBeNull();
    } finally {
      delete g.document;
    }
  });
});

describe('what a person is shown', () => {
  const shown = [word('Meet the Inklings', 20, 440), word(LONG, 20, 500, 350, 40), word('Next', 20, 750)];

  it('gives a reader every word, and a skimmer the short ones', () => {
    expect(wordsFor(shown, 'all')).toEqual({ read: shown, skipped: [] });
    expect(wordsFor(shown, 'skim')).toEqual({ read: [shown[0], shown[2]], skipped: [shown[1]] });
    const edge = word(Array(SKIM_WORDS).fill('word').join(' '), 0, 0);
    expect(wordsFor([edge], 'skim').skipped).toEqual([]);
  });

  it('answers with the picture, the words by their middles, and what was passed over', () => {
    const text = screenText({ n: 3, used: 2, actions: 40, screen: PHONE, view: '/run/views/03.png', ...wordsFor(shown, 'skim') });
    expect(text.split('\n')).toEqual([
      'Step 3. 2 of 40 actions used.',
      'The screen now, 390 by 844. Read this picture to see it:',
      '  /run/views/03.png',
      'The words on it, each after the x,y of its middle from the top left corner:',
      '  70,450  Meet the Inklings',
      '  70,760  Next',
      'One longer passage is there that you passed over. "read" stops to read, and costs an action.',
    ]);
    expect(screenText({ n: 1, used: 0, actions: 5, screen: PHONE, view: 'v.png', read: [], skipped: [] })).toContain('There are no words on it.');
  });
});

describe('where a session is kept', () => {
  let repo: string;
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'panel-repo-'));
    execFileSync('git', ['init', '-q', repo]);
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('is never a folder git would take: start refuses it and makes nothing', async () => {
    const dir = join(repo, 'ux-studies', 'panels', 'run', 'maya');
    await expect(start(dir, {})).rejects.toThrow('is in a repository that would take these files');
    expect(existsSync(join(repo, 'ux-studies'))).toBe(false);
  });
});

describe('a screen waited for until it is still', () => {
  /** A page whose picture is each of `shots` in turn, the last from then on. */
  const moving = (shots: string[]) => {
    let k = 0;
    const waits: number[] = [];
    return {
      waits,
      screenshot: async () => Buffer.from(shots[Math.min(k++, shots.length - 1)]),
      waitForTimeout: async (ms: number) => { waits.push(ms); },
    };
  };

  it('is still at once when two pictures are alike', async () => {
    const page = moving(['a']);
    expect(await settle(page)).toBe(true);
    expect(page.waits).toEqual([SETTLE_GAP_MS]);
  });

  it('waits out a sheet coming up', async () => {
    const page = moving(['a', 'b', 'c', 'd']);
    expect(await settle(page)).toBe(true);
    expect(page.waits).toHaveLength(4);
  });

  it('gives up on what never stops, and says it is moving', async () => {
    const page = moving(Array.from({ length: 40 }, (_, i) => `frame ${i}`));
    expect(await settle(page)).toBe(false);
    expect(page.waits).toHaveLength(SETTLE_MAX_MS / SETTLE_GAP_MS);
  });
});

/** The harness's browser, stood in for: each snap shows the next of
 *  `screens` (the last stays), and what is done to it is listed. */
function standIn(dir: string, screens: Word[][], snapMs = 0) {
  const calls: string[] = [];
  let n = 0;
  /** What `veil` has blurred and `unveil` not yet cleared: it is in the picture. */
  let veiled: unknown = null;
  const now = () => screens[Math.min(Math.max(n, 1), screens.length) - 1];
  const h = {
    calls,
    errors: [] as string[],
    page: {
      waitForTimeout: async (ms: number) => { if (ms !== SETTLE_GAP_MS) calls.push(`wait ${ms}`); },
      evaluate: async (fn: { name: string }, arg?: unknown) => {
        calls.push(arg === undefined ? fn.name : `${fn.name} ${JSON.stringify(arg)}`);
        if (fn.name === 'veil') veiled = arg;
        if (fn.name === 'unveil') veiled = null;
        return fn.name === 'whatIsAt' ? { tag: 'button', role: 'button', label: 'Go on', text: 'Next' } : undefined;
      },
      // With no file to write it is `settle` asking whether the screen is still.
      screenshot: async ({ path, scale }: { path?: string; scale: string }) => {
        const shot = Buffer.from(JSON.stringify({ screen: now(), veiled }));
        if (!path) return shot;
        calls.push(`view ${scale}`);
        writeFileSync(path, shot);
        return shot;
      },
      touchscreen: { tap: async (x: number, y: number) => { calls.push(`touch ${x},${y}`); } },
      mouse: { click: async (x: number, y: number) => { calls.push(`click ${x},${y}`); } },
      keyboard: {
        type: async (t: string) => { calls.push(`type ${t}`); },
        press: async (k: string) => { calls.push(`press ${k}`); },
      },
    },
    snap: async (name: string) => {
      if (snapMs) await new Promise((r) => { setTimeout(r, snapMs); });
      n += 1;
      const file = join(dir, 'frames', `${String(n).padStart(2, '0')}-${name}.png`);
      writeFileSync(file, 'png');
      writeFileSync(file.replace(/\.png$/, '.words.json'), JSON.stringify({ screen: PHONE, shown: now(), labels: [word('Close', 340, 10)] }));
      return file;
    },
    draw: async (points: Point[]) => { calls.push(`draw ${points.length} from ${points[0].join(',')}`); },
    hold: async (x: number, y: number, ms: number) => { calls.push(`hold ${x},${y} ${ms}`); },
    rotate: async () => { calls.push('rotate'); },
  };
  return h;
}

describe('a panel session', () => {
  let dir: string;
  const first = [word('Meet the Inklings', 20, 440), word(LONG, 20, 500, 350, 40), word('Next', 150, 750)];
  const second = [word('Motion', 150, 60), word('Give it a name', 20, 300)];
  const saved = () => JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8')) as { result: string | null; said: string | null; server?: unknown; steps: Step[] };
  const open = (screens: Word[][], options: Record<string, unknown> = {}, snapMs = 0) => {
    const h = standIn(dir, screens, snapMs);
    const session = createSession(h, { dir, goal: 'Make one', now: () => 'then', ...options }) as { command(c: Command): Promise<Answer>; finish(r: string): Answer; save(): void; state: Record<string, unknown> };
    return { h, session };
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'panel-'));
    mkdirSync(join(dir, 'frames'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('shows the screen, taps the words it shows at their middle, and writes the step down', async () => {
    const { h, session } = open([first, second]);
    const looked = await session.command({ verb: 'look' });
    expect(looked.text).toContain('Step 1. 0 of 40 actions used.');
    expect(looked.text).toContain(join(dir, 'views', '01.png'));
    expect(looked.text).not.toContain('Close');
    h.errors.push('ReferenceError: x');
    const tapped = await session.command({ verb: 'tap', args: ['next'], notes: { ...THINKING, mood: 'keen' } });
    expect(h.calls).toContain('touch 200,760');
    expect(h.calls.indexOf('whatIsAt {"x":200,"y":760}')).toBeLessThan(h.calls.indexOf('touch 200,760'));
    expect(tapped.text).toContain('Step 2. 1 of 40 actions used.');
    expect(tapped.text).toContain('200,70  Motion');
    const { steps } = saved();
    expect(steps[0]).toMatchObject({ n: 1, verb: 'look', frame: 'frames/01-look.png', view: 'views/01.png', changed: null, errors: [] });
    expect(steps[1]).toEqual({
      n: 2, verb: 'tap', target: 'next', at: [200, 760], hit: { tag: 'button', role: 'button', label: 'Go on', text: 'Next' },
      say: 'a button', expect: 'the next page', notes: { mood: 'keen' },
      frame: 'frames/02-tap.png', view: 'views/02.png', changed: true, moving: false, skipped: 0, errors: ['ReferenceError: x'], time: 'then',
    });
    expect(existsSync(join(dir, 'views', '02.png'))).toBe(true);
  });

  it('does nothing, and spends nothing, for an act with no thinking, words it does not show, or a place off the screen', async () => {
    const { h, session } = open([first]);
    await session.command({ verb: 'look' });
    const before = h.calls.length;
    await expect(session.command({ verb: 'tap', args: ['Next'], notes: { say: 'a button' } })).rejects.toThrow('--expect');
    await expect(session.command({ verb: 'tap', args: ['Close'], notes: THINKING })).rejects.toThrow('does not show "Close" to you');
    await expect(session.command({ verb: 'tap', args: ['400,10'], notes: THINKING })).rejects.toThrow('off the screen');
    await expect(session.command({ verb: 'key', args: ['Escape'], notes: THINKING })).rejects.toThrow('Enter and Backspace');
    await expect(session.command({ verb: 'fly', notes: THINKING })).rejects.toThrow('no such command: fly');
    expect(h.calls.length).toBe(before);
    expect(saved().steps).toHaveLength(1);
  });

  it('refuses a tap by words before the screen has been looked at', async () => {
    const { session } = open([first]);
    await expect(session.command({ verb: 'tap', args: ['Next'], notes: THINKING })).rejects.toThrow('look at the screen first');
  });

  it('shows a skimmer the picture with the long passage blurred, until they stop to read', async () => {
    const { h, session } = open([first], { reads: 'skim' });
    const looked = await session.command({ verb: 'look' });
    expect(looked.text).not.toContain('little robot');
    expect(looked.text).toContain('One longer passage');
    expect(h.calls.slice(-3)).toEqual(['veil [{"x":20,"y":500,"w":350,"h":40}]', 'view css', 'unveil']);
    await expect(session.command({ verb: 'tap', args: [LONG], notes: THINKING })).rejects.toThrow('does not show');
    const read = await session.command({ verb: 'read', notes: THINKING });
    expect(read.text).toContain(`195,520  ${LONG}`);
    expect(read.text).toContain('1 of 40 actions used');
    expect(h.calls.slice(-1)).toEqual(['unveil']);
    expect(saved().steps.map((s) => s.skipped)).toEqual([1, 0]);
    // The pictures they were shown differ, the blur being gone from the
    // second, and the screen did not change.
    expect(readFileSync(join(dir, 'views', '01.png'), 'utf8')).toContain('"veiled":[');
    expect(readFileSync(join(dir, 'views', '02.png'), 'utf8')).toContain('"veiled":null');
    expect(saved().steps[1].changed).toBe(false);
  });

  it('draws, swipes, holds, types and presses as the harness does', async () => {
    const { h, session } = open([first]);
    await session.command({ verb: 'look' });
    await session.command({ verb: 'draw', args: ['100,100', '100,150'], notes: THINKING });
    await session.command({ verb: 'swipe', args: ['up'], notes: THINKING });
    await session.command({ verb: 'hold', args: ['50,60'], notes: THINKING });
    await session.command({ verb: 'type', args: ['Wheely', 'two'], notes: THINKING });
    await session.command({ verb: 'key', args: ['Backspace', '3'], notes: THINKING });
    await session.command({ verb: 'rotate', notes: THINKING });
    const done = h.calls.filter((c) => !/^(whatIsAt|view|veil|unveil)/.test(c));
    expect(done).toEqual([
      'draw 6 from 100,100', `draw ${Math.ceil((844 * 0.4) / STROKE_STEP) + 1} from 195,422`, 'hold 50,60 900',
      'type Wheely two', 'press Backspace', 'press Backspace', 'press Backspace', 'rotate',
    ]);
    expect(saved().steps.map((s) => s.target)).toEqual([null, '100,100 100,150', 'up', '50,60', 'Wheely two', 'Backspace ×3', '844 by 390']);
    expect(saved().steps.every((s) => s.verb === 'look' || ACTS.includes(s.verb))).toBe(true);
  });

  it('clicks with the mouse on a desktop, which is not turned', async () => {
    const { h, session } = open([first], { device: 'desktop' });
    await session.command({ verb: 'look' });
    await session.command({ verb: 'tap', args: ['10,20'], notes: THINKING });
    expect(h.calls).toContain('click 10,20');
    await expect(session.command({ verb: 'rotate', notes: THINKING })).rejects.toThrow('only a phone or a tablet');
  });

  it('refuses the action past the person\'s patience, though they may still look and end', async () => {
    const { session } = open([first], { actions: 2 });
    await session.command({ verb: 'look' });
    await session.command({ verb: 'tap', args: ['Next'], notes: THINKING });
    await session.command({ verb: 'look', args: ['500'] });
    await session.command({ verb: 'swipe', args: ['up'], notes: THINKING });
    await expect(session.command({ verb: 'tap', args: ['Next'], notes: THINKING })).rejects.toThrow('all the patience this person has, 2 actions');
    await session.command({ verb: 'look' });
    const ended = await session.command({ verb: 'end', args: ['gave-up'], notes: { say: 'I could not find it', ease: '2' } });
    expect(ended).toEqual({ text: 'The session is over: gave-up. 5 steps, 2 of 2 actions.', over: true });
    expect(saved()).toMatchObject({ result: 'gave-up', said: 'I could not find it', notes: { ease: '2' }, ended: 'then' });
  });

  it('ends once, with why, and answers nothing after', async () => {
    const { session } = open([first]);
    await expect(session.command({ verb: 'end', args: ['bored'], notes: { say: 'x' } })).rejects.toThrow('end done or end gave-up');
    await expect(session.command({ verb: 'end', args: ['done'] })).rejects.toThrow('say how it went');
    session.state.server = { port: 1, pid: 2 };
    await session.command({ verb: 'end', args: ['done'], notes: { say: 'Made one' } });
    expect(session.finish('stopped').text).toContain('done');
    expect(saved().result).toBe('done');
    expect(saved().server).toBeUndefined();
    await expect(session.command({ verb: 'look' })).rejects.toThrow('this session has ended (done)');
  });

  describe('on its port', () => {
    it('answers commands in the order they came, a refusal as its words, and closes on the one that ends it', async () => {
      // A snap takes a while, so the second command comes while the
      // first is still being done.
      const { session } = open([first, second], {}, 40);
      const soon = () => new Promise((r) => { setTimeout(r, 10); });
      let over = 0;
      const server = await listen(session, { onOver: () => { over += 1; } });
      session.state.server = { port: server.address().port, pid: 0 };
      session.save();
      try {
        const sent = [send(dir, { verb: 'look' })];
        await soon();
        sent.push(send(dir, { verb: 'tap', args: ['Next'], notes: THINKING }));
        await soon();
        sent.push(send(dir, { verb: 'tap', args: ['Next'], notes: THINKING }));
        const [a, b, c] = await Promise.all(sent) as Answer[];
        expect(a.text).toContain('Step 1.');
        expect(b).toMatchObject({ ok: true });
        expect(b.text).toContain('Step 2.');
        expect(c).toEqual({ ok: false, text: 'the screen does not show "Next" to you. Tap words it shows, or a place as x,y' });
        expect(over).toBe(0);
        expect(await send(dir, { verb: 'stop' })).toEqual({ ok: true, text: 'The session is over: stopped. 2 steps, 1 of 40 actions.', over: true });
        await new Promise((r) => { setTimeout(r, 20); });
        expect(over).toBe(1);
        await expect(send(dir, { verb: 'look' })).rejects.toThrow('no session is running');
      } finally {
        server.close();
      }
    });

    it('goes on answering after an answer that could not be sent', async () => {
      const { session } = open([first]);
      const server = await listen(session);
      session.state.server = { port: server.address().port, pid: 0 };
      session.save();
      const end = server.listeners('request')[0] as (req: unknown, res: unknown) => void;
      try {
        // Whoever asked has gone: writing the answer throws.
        const handlers: Record<string, (c?: string) => void> = {};
        end({ on: (name: string, fn: (c?: string) => void) => { handlers[name] = fn; } }, { writeHead: () => { throw new Error('gone'); }, end: () => {} });
        handlers.data('{"verb":"look"}');
        handlers.end();
        expect((await send(dir, { verb: 'look' }) as Answer).text).toContain('Step 2.');
      } finally {
        server.close();
      }
    });

    it('takes a record read while it is being written for no session yet', () => {
      const file = join(dir, 'session.json');
      expect(serverOf(file)).toBeNull();
      writeFileSync(file, '{"goal": "Make one", "ser');
      expect(serverOf(file)).toBeNull();
      writeFileSync(file, '{"result": "done"}');
      expect(serverOf(file)).toBeNull();
      writeFileSync(file, '{"server": {"port": 4, "pid": 5}}');
      expect(serverOf(file)).toEqual({ port: 4, pid: 5 });
    });

    it('closes a session nobody has spoken to', async () => {
      const { session } = open([first]);
      let over = 0;
      const server = await listen(session, { onOver: () => { over += 1; }, idleMs: 15 });
      try {
        await new Promise((r) => { setTimeout(r, 60); });
        expect(over).toBe(1);
        expect(saved().result).toBe('idle');
      } finally {
        server.close();
      }
    });
  });
});
