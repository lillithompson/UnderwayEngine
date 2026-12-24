import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The review board (tooling/case_studies/build-board.js, and the words the
// harness saves with every frame, screenWords): what a frame's words are,
// what a board.json must say, where everything goes on the canvas, and the
// files written. Nothing here opens a browser.

/* eslint-disable @typescript-eslint/no-var-requires */
const { clearFrames, screenWords } = require('../case_studies/harness.js');
const {
  artboardHtml, artboardSize, esc, layoutBoard, pageId, plain, readFrames, titleFromFile, validateBoard, writeCanvas, COVER,
} = require('../case_studies/build-board.js');
/* eslint-enable @typescript-eslint/no-var-requires */

type Rect = { left: number; top: number; width: number; height: number; right: number; bottom: number };

describe('screenWords: the words on a frame', () => {
  // It runs in the page; here a document of plain objects stands in.
  type El = {
    tagName: string; childNodes: Array<{ nodeType: number; textContent: string }>; innerText: string;
    parentElement: El | null; style: Record<string, string>; rect: Rect; label: string | null;
    value?: string; placeholder?: string; type?: string;
    getAttribute(k: string): string | null; getBoundingClientRect(): Rect; contains(o: El): boolean;
  };
  const body = { tagName: 'BODY' } as unknown as El;
  const box = (left: number, top: number, width = 100, height = 20): Rect => ({ left, top, width, height, right: left + width, bottom: top + height });
  const el = (tagName: string, text: string, rect: Rect, extra: Partial<El> = {}): El => {
    const e: El = {
      tagName, childNodes: text ? [{ nodeType: 3, textContent: text }] : [], innerText: text, parentElement: body,
      style: {}, rect, label: null,
      getAttribute(k) { return k === 'aria-label' ? this.label : null; },
      getBoundingClientRect() { return this.rect; },
      contains(o) { return o === this; },
      ...extra,
    };
    return e;
  };
  let covering: El | null;
  const page = (els: El[]) => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.innerWidth = 390;
    g.innerHeight = 844;
    g.document = {
      body,
      querySelectorAll: () => els,
      elementFromPoint: (x: number, y: number) => covering
        && x >= covering.rect.left && x <= covering.rect.right && y >= covering.rect.top && y <= covering.rect.bottom
        ? covering
        : els.find((e) => x >= e.rect.left && x <= e.rect.right && y >= e.rect.top && y <= e.rect.bottom) ?? null,
    };
    g.getComputedStyle = (e: El) => ({ display: 'block', visibility: 'visible', opacity: '1', pointerEvents: 'auto', textTransform: 'none', ...e.style });
  };
  beforeEach(() => { covering = null; });
  afterEach(() => {
    for (const k of ['document', 'getComputedStyle', 'innerWidth', 'innerHeight']) delete (globalThis as Record<string, unknown>)[k];
  });

  it('lists what is seen once each, in reading order, with the screen it was on', () => {
    page([
      el('BUTTON', 'Next', box(200, 700)),
      el('H1', 'Name it', box(20, 50)),
      el('SPAN', 'Back', box(20, 700)),
      el('P', 'Name it', box(20, 400)),
    ]);
    const words = screenWords();
    expect(words.screen).toEqual({ width: 390, height: 844 });
    expect(words.shown.map((w: { text: string }) => w.text)).toEqual(['Name it', 'Back', 'Next']);
    // Each with its box, which a panel's person aims at (panel.js).
    expect(words.shown[2]).toEqual({ text: 'Next', x: 200, y: 700, w: 100, h: 20 });
    expect(words.labels).toEqual([]);
  });

  it('leaves out what is off screen, hidden, see-through, or under a sheet', () => {
    const parent = el('DIV', '', box(0, 0, 390, 844), { style: { display: 'none' } });
    const sheet = el('DIV', 'Sheet title', box(0, 500, 390, 344));
    page([
      el('P', 'Below the fold', box(20, 900)),
      el('P', 'Hidden', box(20, 100), { style: { visibility: 'hidden' } }),
      el('P', 'Clear', box(20, 140), { style: { opacity: '0' } }),
      el('P', 'In a hidden parent', box(20, 180), { parentElement: parent }),
      el('P', 'Behind the sheet', box(20, 600)),
      sheet,
      el('P', 'Seen', box(20, 220)),
    ]);
    covering = sheet;
    expect(screenWords().shown.map((w: { text: string }) => w.text)).toEqual(['Seen', 'Sheet title']);
  });

  it('keeps a label that takes no pointer over its own button, not a hint under the foot bar', () => {
    const button = el('BUTTON', '', box(20, 300, 200, 44));
    const wrap = el('DIV', '', box(20, 300, 200, 44));
    const label = el('SPAN', 'Make your first Inkling', box(40, 310, 160, 24), { parentElement: wrap, style: { pointerEvents: 'none' } });
    wrap.contains = (o) => o === wrap || o === button || o === label;
    const foot = el('DIV', '', box(0, 740, 390, 104));
    const hint = el('SPAN', 'your Inklings live in here', box(20, 780, 200, 20), { style: { pointerEvents: 'none' } });
    page([button, label, hint]);
    covering = foot;
    expect(screenWords().shown.map((w: { text: string }) => w.text)).toEqual(['Make your first Inkling']);
  });

  it('lists words in the capitals their style draws them in', () => {
    page([el('SPAN', '1 of 5', box(300, 10), { style: { textTransform: 'uppercase' }, label: '1 of 5' }), el('SPAN', 'Holding', box(20, 100))]);
    const words = screenWords();
    expect(words.shown.map((w: { text: string }) => w.text)).toEqual(['1 OF 5', 'Holding']);
    expect(words.labels).toEqual([]);
  });

  it('keeps an icon button\'s name as read aloud only, a field\'s value or placeholder, and no password', () => {
    page([
      el('BUTTON', '\u{F0156}', box(340, 10, 44, 44), { label: 'Close' }),
      el('SPAN', '\uE5CD New', box(300, 10, 30, 20)),
      el('BUTTON', 'Done', box(20, 10), { label: 'Done' }),
      el('INPUT', '', box(20, 300), { value: '', placeholder: 'Give it a name' }),
      el('INPUT', '', box(20, 340), { value: 'Wheely' }),
      el('INPUT', '', box(20, 380), { value: 'secret', type: 'password' }),
    ]);
    const words = screenWords();
    expect(words.shown.map((w: { text: string }) => w.text)).toEqual(['Done', 'New', 'Give it a name', 'Wheely']);
    expect(words.labels.map((w: { text: string }) => w.text)).toEqual(['Close']);
  });

  it('clearFrames takes the words with the PNGs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'words-'));
    try {
      for (const f of ['01-a.png', '01-a.words.json', 'writeup.json']) writeFileSync(join(dir, f), '{}');
      clearFrames(dir);
      expect(readdirSync(dir)).toEqual(['writeup.json']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('build-board', () => {
  let dir: string;
  let flows: string;
  const words = (shown: string[], labels: string[] = [], screen = { width: 390, height: 844 }) => ({
    screen, shown: shown.map((text, k) => ({ text, x: 0, y: k * 20 })), labels: labels.map((text) => ({ text, x: 0, y: 0 })),
  });
  const film = (flow: string, frames: Record<string, ReturnType<typeof words>>, steps?: string[][]) => {
    mkdirSync(join(flows, flow), { recursive: true });
    for (const [png, w] of Object.entries(frames)) {
      writeFileSync(join(flows, flow, png), '');
      writeFileSync(join(flows, flow, png.replace(/\.png$/, '.words.json')), JSON.stringify(w));
    }
    if (steps) writeFileSync(join(flows, flow, 'writeup.json'), JSON.stringify({ steps }));
  };
  const spec = (over: Record<string, unknown> = {}): Record<string, any> => ({
    board: 'b', title: 'Inklings review board', lede: 'Captured from current main on 23 December 2026.',
    pages: [{ name: 'Inklings', flows: [{ flow: 'make', title: 'Make an Inkling' }] }],
    ...over,
  });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'board-'));
    flows = join(dir, 'flows');
    film('make', { '01-start.png': words(['Start from']), '02-name-it.png': words(['Name it', 'Create Inkling']) },
      [['', 'Start <b>from</b>', 'The first step &amp; its <span class="mono">templates</span>.'], ['', 'Name it', 'Typed.']]);
    film('desk', { '01-wide.png': words(['Studio'], [], { width: 1440, height: 900 }), '02-hover.png': words(['Studio']) });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('names what a board.json is missing', () => {
    expect(() => validateBoard({ ...spec(), lede: undefined })).toThrow(/no "lede"/);
    expect(() => validateBoard(spec({ pages: [] }))).toThrow(/"pages" is empty/);
    expect(() => validateBoard(spec({ pages: [{ name: 'A', flows: [] }] }))).toThrow(/page "A" has no flows/);
    expect(() => validateBoard(spec({ pages: [{ name: 'A', flows: [{ flow: 'x' }] }] }))).toThrow(/give "flow" and "title"/);
    expect(() => validateBoard(spec({ pages: [{ name: 'A', flows: [{ flow: 'x', title: 'X' }] }, { name: 'A', flows: [{ flow: 'x', title: 'X' }] }] }))).toThrow(/two pages are named "A"/);
    expect(() => validateBoard(spec({ flags: [{ flow: 'make' }] }))).toThrow(/flag 1/);
    expect(() => validateBoard(spec())).not.toThrow();
  });

  it('reads each frame\'s title and caption from its writeup, else from its name', () => {
    const [page] = readFrames(spec({ pages: [{ name: 'All', flows: [{ flow: 'make', title: 'M' }, { flow: 'desk', title: 'D' }] }] }), flows);
    expect(page.id).toBe('all');
    const [make, desk] = page.flows;
    expect(make.frames.map((f: { key: string }) => f.key)).toEqual(['make--01-start', 'make--02-name-it']);
    expect(make.frames[0]).toMatchObject({ number: '01', title: 'Start from', caption: 'The first step & its templates.' });
    expect(desk.frames[1]).toMatchObject({ title: 'Hover', caption: '' });
    expect(titleFromFile('07-roll-chosen.png')).toBe('Roll chosen');
    expect(plain('a <b>b</b> &lt;c&gt;')).toBe('a b <c>');
  });

  it('shows only the frames a flow names, and refuses what isn\'t there', () => {
    const one = readFrames(spec({ pages: [{ name: 'A', flows: [{ flow: 'make', title: 'M', frames: ['02-name-it.png'] }] }] }), flows);
    expect(one[0].flows[0].frames.map((f: { png: string }) => f.png)).toEqual(['02-name-it.png']);
    expect(() => readFrames(spec({ pages: [{ name: 'A', flows: [{ flow: 'nope', title: 'N' }] }] }), flows)).toThrow(/no flow "nope"/);
    expect(() => readFrames(spec({ pages: [{ name: 'A', flows: [{ flow: 'make', title: 'M', frames: ['09-x.png'] }] }] }), flows)).toThrow(/no frame 09-x.png/);
    expect(() => readFrames(spec({ flags: [{ flow: 'make', frame: '09-x.png', text: 'x' }] }), flows)).toThrow(/isn't on the board/);
    rmSync(join(flows, 'make', '01-start.words.json'));
    expect(() => readFrames(spec(), flows)).toThrow(/no words beside it: film the flow again/);
  });

  it('refuses two pages whose ids would be the same', () => {
    expect(pageId('New fractal!', 0)).toBe('new-fractal');
    expect(pageId('!!!', 2)).toBe('page-3');
    expect(() => readFrames(spec({ pages: [{ name: 'A b', flows: [{ flow: 'make', title: 'M' }] }, { name: 'A-b', flows: [{ flow: 'desk', title: 'D' }] }] }), flows)).toThrow(/same id/);
  });

  it('makes an artboard the screen at its own size beside its words, escaped, with no holes', () => {
    const frame = {
      key: 'make--01-start', number: '01', title: 'Start <from>', caption: 'A & B',
      words: words(['Tap {{here}}', '<b>Bold</b>'], ['Close']),
    };
    const size = artboardSize(frame);
    expect(size.w).toBe(24 * 3 + 390 + 280);
    expect(size.h).toBe(24 * 2 + 844);
    const html = artboardHtml(frame, '/_blob/abc', size);
    expect(html).toContain('<script src="./support.js"></script>');
    expect(html).toContain('src="/_blob/abc"');
    expect(html).toContain('width: 390px; height: 844px');
    expect(html).toContain('&lt;b&gt;Bold&lt;/b&gt;');
    expect(html).toContain('A &amp; B');
    expect(html).toContain('Read aloud, not shown');
    expect(html).not.toContain('{{here}}');
    expect(html).toContain('Tap {\u200b{here}\u200b}');
    expect(esc('{{a}}')).toBe('{\u200b{a}\u200b}');
    expect(html).toContain(`"$preview":{"width":${size.w},"height":${size.h}}`);
  });

  it('grows an artboard past its screen when the words are longer', () => {
    const many = Array.from({ length: 60 }, (_, k) => `A word on the screen, number ${k}`);
    const size = artboardSize({ caption: '', words: words(many) });
    expect(size.h).toBeGreaterThan(24 * 2 + 844);
  });

  it('lays a board out with no frame or note over another, and each title well over its row', () => {
    const wide = Object.fromEntries(Array.from({ length: 12 }, (_, k) => [`${String(k + 1).padStart(2, '0')}-s.png`, words(['x'])]));
    film('long', wide);
    const s = spec({
      pages: [
        { name: 'One', flows: [{ flow: 'make', title: 'Make' }, { flow: 'long', title: 'Long' }] },
        { name: 'Two', flows: [{ flow: 'desk', title: 'Desk' }] },
      ],
      flags: [{ flow: 'long', frame: '03-s.png', text: 'Flagged (report abc)' }],
    });
    const pages = readFrames(s, flows);
    type Box = { x: number; y: number; w: number; h: number; page: string };
    type Note = { x: number; y: number; w: number; text: string; page: string; kind?: string; fill?: string };
    const { boards, notes } = layoutBoard(pages, s.flags) as { boards: Record<string, Box>; notes: Record<string, Note> };
    expect(Object.keys(boards)[0]).toBe(COVER);
    expect(boards[COVER].page).toBe('one');
    const rects: Box[] = [
      ...Object.values(boards),
      ...Object.values(notes).filter((n) => !n.kind).map((n) => ({ ...n, h: (n.w * 4) / 3 })),
    ];
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) {
        const apart = a.page !== b.page || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }
    }
    const long = Object.entries(boards).filter(([k]) => k.startsWith('long--')).map(([, v]) => v);
    expect(new Set(long.map((b) => b.y)).size).toBeGreaterThan(1);
    for (const b of long) expect(b.x + b.w).toBeLessThanOrEqual(6400);
    const titles = Object.values(notes).filter((n) => n.kind === 'title1');
    expect(titles.map((t) => t.text)).toEqual(['Make', 'Long', 'Desk']);
    for (const t of titles) {
      const row = Object.values(boards).filter((b) => b.page === t.page && b.y > t.y);
      expect(Math.min(...row.map((b) => b.y)) - t.y).toBeGreaterThanOrEqual(223);
    }
    expect(Object.values(notes).find((n) => n.fill === 'orange')).toMatchObject({ text: 'Flagged (report abc)', page: 'one' });
  });

  it('writes the cover, an artboard a frame and the index, refusing a frame with no upload', () => {
    const boardDir = join(dir, 'boards', 'b');
    const pages = readFrames(spec(), flows);
    expect(() => writeCanvas(boardDir, spec(), pages, { 'make--01-start.jpg': '/_blob/1' })).toThrow(/no url for 1 frame/);
    const assets = { 'make--01-start.jpg': '/_blob/1', 'make--02-name-it.jpg': '/_blob/2' };
    const written = writeCanvas(boardDir, spec(), pages, assets, new Date('2026-12-23T10:00:00Z'));
    const project = join(boardDir, 'canvas', 'project');
    expect(written.map((f: string) => f.slice(project.length + 1))).toEqual([COVER, 'make--01-start.dc.html', 'make--02-name-it.dc.html', 'canvas.json']);
    const index = JSON.parse(readFileSync(join(project, 'canvas.json'), 'utf8'));
    expect(index).toMatchObject({
      v: 3, createdOnFiles: { v: 1, at: '2026-12-23T10:00:00.000Z' }, title: 'Inklings review board',
      launch: { view: 'canvas', page: 'inklings' }, pages: [{ id: 'inklings', name: 'Inklings' }], designSystems: [],
    });
    expect(index.order).toEqual(Object.keys(index.boards));
    expect(readFileSync(join(project, 'make--02-name-it.dc.html'), 'utf8')).toContain('/_blob/2');
    // A rebuild keeps the first build's date and drops an artboard the board no longer shows.
    writeFileSync(join(project, 'stale.dc.html'), '');
    writeCanvas(boardDir, spec(), pages, assets, new Date('2027-01-05T10:00:00Z'));
    expect(JSON.parse(readFileSync(join(project, 'canvas.json'), 'utf8')).createdOnFiles.at).toBe('2026-12-23T10:00:00.000Z');
    expect(existsSync(join(project, 'stale.dc.html'))).toBe(false);
  });
});
