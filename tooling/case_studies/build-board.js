#!/usr/bin/env node
'use strict';

// Builds a review board: the frames of one or more filmed flows laid out on
// a Design canvas (an artifact made from the account's Design type), an
// artboard a frame. Each artboard is the screenshot at the size the screen
// was, beside the words that were on it (the harness's screenWords, saved
// with every frame), so the owner pins a comment on a screen, highlights a
// word, or retypes one as they would have it. Run it from inside the
// project, in two steps around the upload (skills/create-review-board.md):
//
//   node vendor/UnderwayEngine/tooling/case_studies/build-board.js <board> --prepare [--out <dir>]
//       each frame made a JPEG to upload, in <dir>/upload/, listed
//   node vendor/UnderwayEngine/tooling/case_studies/build-board.js <board> [--out <dir>]
//       the canvas's files written to <dir>/canvas/project/, from
//       board.json and assets.json (each JPEG's uploaded url)
//
// <board> is the folder <caseStudies>/boards/<board>/ (paths.js), which
// keeps board.json and assets.json. What is made from them goes to <dir>,
// by default <captureDir>/boards/<board>: a folder the publishing tools
// can attach files from, as the project's own folder may not be. Its
// board.json:
//   board    the folder's name, e.g. "fractals"
//   title    the canvas's title, e.g. "Fractals review board"
//   lede     one or two sentences for the cover: what is on the board, and
//            "Captured from current main on <D Month YYYY>."
//   pages    [{ name, flows: [{ flow, title, frames? }] }], in order: a page
//            of the canvas each. `flow` is a folder under <caseStudies>/flows/;
//            `frames` the PNGs of it to show, every one when left out
//   flags    optional [{ flow, frame, text }]: a note under that frame,
//            Claude's finding with its report's id
//   artifact the canvas's URL, once it has one
//   created  when the canvas was made (an ISO time): its index's
//            createdOnFiles, kept across rebuilds
//   previous optional [URL, …]: earlier canvases of this board, kept for
//            their comments, newest last
// A frame's title and caption are its flow's writeup.json step where the
// flow has one (`steps`, a frame each), else its filename's words.
// assets.json: { "<flow>--<frame>.jpg": "/_blob/<id>", … }, the url
// upload_asset answered for each file --prepare listed.
const fs = require('node:fs');
const path = require('node:path');
const { toJpegs } = require('./jpegs.js');
const { caseStudyPaths, refuseTracked } = require('./paths.js');

/** Space on the canvas (the Design type's rules: 80 px between frames in a
 *  row, 120 between rows, a title at least 223 px over its row). */
const GAP_X = 80;
const GAP_Y = 120;
const TITLE_SPACE = 260;
const FLOW_GAP = 240;
const ROW_WIDTH = 6400;
/** An artboard: the screen, then the words' column, inside a margin. */
const PAD = 24;
const WORDS_WIDTH = 280;
/** A flag's note under its frame, and the room a row keeps for one. */
const NOTE_WIDTH = 300;
const NOTE_ROOM = 460;
/** A canvas holds 512 files: the artboards, the cover and the index. */
const MAX_FRAMES = 500;
/** An uploaded frame is twice its CSS size, so it stays sharp zoomed in. */
const UPLOAD_SCALE = 2;
const COVER = 'Main.dc.html';
const COVER_SIZE = { width: 880, height: 640 };

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** A frame's key, unique on the board: its flow and its PNG's stem. */
const frameKey = (flow, png) => `${flow}--${png.replace(/\.png$/, '')}`;

/** A canvas page's id: `[A-Za-z0-9_-]{1,40}`, from its name. */
function pageId(name, k) {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);
  return id || `page-${k + 1}`;
}

/** Text in an artboard's markup: escaped, and no `{{` for the canvas to
 *  read as a hole. */
function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    .replace(/\{\{/g, '{\u200b{').replace(/\}\}/g, '}\u200b}');
}

/** A writeup's inline HTML as plain words. */
function plain(html) {
  return String(html).replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

/** "07-roll-chosen.png" → "Roll chosen". */
function titleFromFile(png) {
  const words = png.replace(/\.png$/, '').replace(/^\d+-/, '').replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Throws on a board.json this script can't build. */
function validateBoard(spec) {
  for (const k of ['board', 'title', 'lede', 'pages']) {
    if (spec[k] == null) throw new Error(`board.json has no "${k}"`);
  }
  if (!Array.isArray(spec.pages) || !spec.pages.length) throw new Error('board.json\'s "pages" is empty');
  const names = new Set();
  spec.pages.forEach((p, i) => {
    if (!p.name) throw new Error(`page ${i + 1} has no "name"`);
    if (names.has(p.name)) throw new Error(`two pages are named "${p.name}"`);
    names.add(p.name);
    if (!Array.isArray(p.flows) || !p.flows.length) throw new Error(`page "${p.name}" has no flows`);
    p.flows.forEach((f, j) => {
      if (!f.flow || !f.title) throw new Error(`page "${p.name}", flow ${j + 1}: give "flow" and "title"`);
    });
  });
  for (const [i, f] of (spec.flags || []).entries()) {
    if (!f.flow || !f.frame || !f.text) throw new Error(`flag ${i + 1}: give "flow", "frame" and "text"`);
  }
}

/**
 * The board's frames, read from the flows' folders: per page, per flow,
 * each frame with its key, title, caption, words and size. Throws on a
 * flow or frame that isn't there, a frame filmed without its words, a flag
 * on no frame, or more frames than a canvas holds.
 */
function readFrames(spec, flowsDir) {
  const pages = spec.pages.map((p, k) => ({
    id: pageId(p.name, k),
    name: p.name,
    flows: p.flows.map((f) => {
      const dir = path.join(flowsDir, f.flow);
      if (!fs.existsSync(dir)) throw new Error(`no flow "${f.flow}": film it first (${dir})`);
      const all = fs.readdirSync(dir).filter((n) => n.endsWith('.png')).sort();
      const pngs = f.frames || all;
      const writeup = path.join(dir, 'writeup.json');
      const steps = fs.existsSync(writeup) ? read(writeup).steps : null;
      const frames = pngs.map((png) => {
        const at = all.indexOf(png);
        if (at < 0) throw new Error(`flow "${f.flow}" has no frame ${png}`);
        const wordsFile = path.join(dir, png.replace(/\.png$/, '.words.json'));
        if (!fs.existsSync(wordsFile)) throw new Error(`${f.flow}/${png} has no words beside it: film the flow again with the current harness`);
        const words = read(wordsFile);
        const step = steps && steps.length === all.length ? steps[at] : null;
        return {
          key: frameKey(f.flow, png),
          flow: f.flow,
          png,
          file: path.join(dir, png),
          number: png.match(/^\d+/)?.[0] ?? String(at + 1),
          title: step ? plain(step[1]) : titleFromFile(png),
          caption: step ? plain(step[2]) : '',
          words,
        };
      });
      return { flow: f.flow, title: f.title, frames };
    }),
  }));
  const ids = pages.map((p) => p.id);
  if (new Set(ids).size !== ids.length) throw new Error(`two pages' names make the same id (${ids.join(', ')}): name them apart`);
  const keys = new Set(pages.flatMap((p) => p.flows.flatMap((f) => f.frames.map((fr) => fr.key))));
  if (keys.size > MAX_FRAMES) throw new Error(`${keys.size} frames is more than a canvas holds (${MAX_FRAMES}); make two boards`);
  for (const flag of spec.flags || []) {
    if (!keys.has(frameKey(flag.flow, flag.frame))) throw new Error(`a flag is on ${flag.flow}/${flag.frame}, which isn't on the board`);
  }
  return pages;
}

/** Lines a text takes in a column `width` wide at `size` px: an estimate,
 *  generous, as an over-tall artboard beats a clipped one. */
function lines(text, width, size) {
  return Math.max(1, Math.ceil((String(text).length * size * 0.56) / width));
}

/** An artboard's size: the screen beside its words, whichever is taller. */
function artboardSize(frame) {
  const { width, height } = frame.words.screen;
  let words = 0;
  if (frame.caption) words += lines(frame.caption, WORDS_WIDTH, 13) * 18 + 14;
  for (const list of [frame.words.shown, frame.words.labels]) {
    if (list.length) words += 18 + 14 + list.reduce((sum, w) => sum + lines(w.text, WORDS_WIDTH, 15) * 20 + 6, 0) + 14;
  }
  return {
    w: Math.round(PAD * 2 + width + PAD + WORDS_WIDTH),
    h: Math.round(PAD * 2 + Math.max(height, words)),
  };
}

/** One artboard's whole .dc.html: the screenshot at `src`, and its words. */
function artboardHtml(frame, src, size) {
  const { width, height } = frame.words.screen;
  const list = (heading, items) => (items.length
    ? `<h2 style="margin: 0; font-size: 13px; line-height: 18px; font-weight: 700; color: #55585f">${esc(heading)}</h2>
<ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px">
${items.map((w) => `<li style="margin: 0; font-size: 15px; line-height: 20px; overflow-wrap: anywhere">${esc(w.text)}</li>`).join('\n')}
</ul>`
    : '');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(`${frame.number} ${frame.title}`)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
a{color:#2f5bd3}a:hover{color:#1d3c91}
</style>
</helmet>
<div style="width: ${size.w}px; height: ${size.h}px; box-sizing: border-box; padding: ${PAD}px; display: flex; gap: ${PAD}px; align-items: flex-start; background: #f4f4f2; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; color: #1b1c1f">
<img src="${esc(src)}" alt="${esc(`Screen ${frame.number}: ${frame.title}`)}" style="width: ${width}px; height: ${height}px; flex: none; display: block; border-radius: 6px; box-shadow: 0 0 0 1px #d6d6d2">
<div style="width: ${WORDS_WIDTH}px; flex: none; display: flex; flex-direction: column; gap: 14px">
${frame.caption ? `<p style="margin: 0; font-size: 13px; line-height: 18px; color: #55585f">${esc(frame.caption)}</p>\n` : ''}${list('On screen', frame.words.shown)}
${list('Read aloud, not shown', frame.words.labels)}
</div>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${size.w},"height":${size.h}}}'>
class Component extends DCLogic {
renderVals() { return {}; }
}
</script>
</body>
</html>
`;
}

/** The cover: the board's title, its lede, what is on each page, and how to
 *  review it. */
function coverHtml(spec, pages) {
  const rows = pages.map((p) => `<li style="margin: 0; font-size: 16px; line-height: 24px"><b>${esc(p.name)}</b>: ${p.flows.map((f) => `${esc(f.title)} (${f.frames.length})`).join(', ')}</li>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(spec.title)}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
a{color:#2f5bd3}a:hover{color:#1d3c91}
</style>
</helmet>
<div style="width: ${COVER_SIZE.width}px; height: ${COVER_SIZE.height}px; box-sizing: border-box; padding: 56px; display: flex; flex-direction: column; gap: 20px; background: #1b1c1f; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; color: #f4f4f2">
<h1 style="margin: 0; font-size: 44px; line-height: 1.05; font-weight: 700">${esc(spec.title)}</h1>
<p style="margin: 0; font-size: 17px; line-height: 26px; color: #c9cac6">${esc(spec.lede)}</p>
<ul style="margin: 0; padding: 0 0 0 20px; display: flex; flex-direction: column; gap: 6px">
${rows}
</ul>
<p style="margin: 0; font-size: 15px; line-height: 22px; color: #c9cac6">Pin a comment anywhere on a screen. Beside each one are the words on it: highlight a word to comment on it, or double-click it and type it as you would have it. The orange notes are what Claude flagged, with their bug reports.</p>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${COVER_SIZE.width},"height":${COVER_SIZE.height}}}'>
class Component extends DCLogic {
renderVals() { return {}; }
}
</script>
</body>
</html>
`;
}

/**
 * Where everything goes on the canvas: on each page its flows one under
 * another, each under a title, its frames in rows of at most ROW_WIDTH, a
 * flag's note under its frame; the cover first on the first page. Returns
 * `boards` (file → { x, y, w, h, title, page }) in order, and `notes`.
 */
function layoutBoard(pages, flags = []) {
  const flagged = new Map(flags.map((f) => [frameKey(f.flow, f.frame), f.text]));
  const boards = {};
  const notes = {};
  pages.forEach((page, k) => {
    let y = 0;
    if (k === 0) {
      boards[COVER] = { x: 0, y, w: COVER_SIZE.width, h: COVER_SIZE.height, title: 'About this board', page: page.id };
      y += COVER_SIZE.height + FLOW_GAP;
    }
    page.flows.forEach((flow, j) => {
      const titleAt = y;
      y += TITLE_SPACE;
      let x = 0;
      let rowHeight = 0;
      let rowNote = false;
      let widest = 0;
      for (const frame of flow.frames) {
        const size = artboardSize(frame);
        if (x > 0 && x + size.w > ROW_WIDTH) {
          y += rowHeight + (rowNote ? NOTE_ROOM : 0) + GAP_Y;
          x = 0;
          rowHeight = 0;
          rowNote = false;
        }
        boards[`${frame.key}.dc.html`] = { x, y, ...size, title: `${frame.number} · ${frame.title}`, page: page.id };
        const flag = flagged.get(frame.key);
        if (flag) {
          notes[`flag-${Object.keys(notes).length + 1}`] = { x, y: y + size.h + 40, w: NOTE_WIDTH, text: flag, fill: 'orange', page: page.id };
          rowNote = true;
        }
        x += size.w + GAP_X;
        widest = Math.max(widest, x - GAP_X);
        rowHeight = Math.max(rowHeight, size.h);
      }
      notes[`title-${k + 1}-${j + 1}`] = { x: 0, y: titleAt, text: flow.title, kind: 'title1', maxW: Math.max(widest, 1200), page: page.id };
      y += rowHeight + (rowNote ? NOTE_ROOM : 0) + FLOW_GAP;
    });
  });
  return { boards, notes };
}

/** The canvas's index, project/canvas.json. `createdAt` is when the
 *  canvas was made, kept across rebuilds. */
function canvasIndex(spec, pages, layout, createdAt) {
  return {
    v: 3,
    createdOnFiles: { v: 1, at: createdAt },
    title: spec.title,
    launch: { view: 'canvas', page: pages[0].id },
    pages: pages.map((p) => ({ id: p.id, name: p.name })),
    boards: layout.boards,
    order: Object.keys(layout.boards),
    notes: layout.notes,
    designSystems: [],
  };
}

/** Every frame made a JPEG twice its CSS size, in <outDir>/upload/, named
 *  by its key; returns their paths. */
async function prepare(outDir, pages) {
  const frames = pages.flatMap((p) => p.flows.flatMap((f) => f.frames));
  const out = path.join(outDir, 'upload');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const jpegs = await toJpegs(frames.map((f) => f.file), frames.map((f) => f.words.screen.width * UPLOAD_SCALE), 0.85);
  return frames.map((f, k) => {
    const file = path.join(out, `${f.key}.jpg`);
    fs.writeFileSync(file, Buffer.from(jpegs[k].split(',')[1], 'base64'));
    return file;
  });
}

/** The canvas's files, written to <outDir>/canvas/project/: an artboard a
 *  frame, the cover and the index. Returns the paths written. The index's
 *  date is board.json's `created`, else the last build's, else `now`. */
function writeCanvas(outDir, spec, pages, assets, now = new Date()) {
  const frames = pages.flatMap((p) => p.flows.flatMap((f) => f.frames));
  const missing = frames.filter((f) => !assets[`${f.key}.jpg`]).map((f) => `${f.key}.jpg`);
  if (missing.length) throw new Error(`assets.json has no url for ${missing.length} frame(s): ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}`);
  const project = path.join(outDir, 'canvas', 'project');
  const indexFile = path.join(project, 'canvas.json');
  const createdAt = spec.created
    || (fs.existsSync(indexFile) && read(indexFile).createdOnFiles?.at)
    || now.toISOString();
  fs.rmSync(project, { recursive: true, force: true });
  fs.mkdirSync(project, { recursive: true });
  const layout = layoutBoard(pages, spec.flags);
  const written = [];
  const write = (name, text) => {
    const file = path.join(project, name);
    fs.writeFileSync(file, text);
    written.push(file);
  };
  write(COVER, coverHtml(spec, pages));
  for (const f of frames) {
    const box = layout.boards[`${f.key}.dc.html`];
    write(`${f.key}.dc.html`, artboardHtml(f, assets[`${f.key}.jpg`], box));
  }
  write('canvas.json', `${JSON.stringify(canvasIndex(spec, pages, layout, createdAt), null, 1)}\n`);
  return written;
}

async function main(args) {
  const wantPrepare = args.includes('--prepare');
  const outAt = args.indexOf('--out');
  const [board] = args.filter((a, k) => !a.startsWith('--') && args[k - 1] !== '--out');
  if (!board || (outAt >= 0 && !args[outAt + 1])) throw new Error('usage: node build-board.js <board> [--prepare] [--out <dir>]');
  const paths = caseStudyPaths();
  const boardDir = paths.boardDir(board);
  refuseTracked(boardDir);
  const outDir = path.resolve(outAt >= 0 ? args[outAt + 1] : path.join(paths.captureDir, 'boards', board));
  const specFile = path.join(boardDir, 'board.json');
  if (!fs.existsSync(specFile)) throw new Error(`no ${specFile}`);
  const spec = read(specFile);
  validateBoard(spec);
  const pages = readFrames(spec, paths.flowDir());
  if (wantPrepare) {
    const files = await prepare(outDir, pages);
    const mb = files.reduce((s, f) => s + fs.statSync(f).size, 0) / 1024 / 1024;
    console.log(`${files.length} frames to upload (${mb.toFixed(1)} MB), 25 to a call:`);
    for (const f of files) console.log(f);
    return;
  }
  const assetsFile = path.join(boardDir, 'assets.json');
  if (!fs.existsSync(assetsFile)) throw new Error(`no ${assetsFile}: run --prepare, upload the JPEGs and write their urls there`);
  const written = writeCanvas(outDir, spec, pages, read(assetsFile));
  console.log(`${written.length} files to publish, each as project/<its name>, canvas.json last:`);
  for (const f of written) console.log(f);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`build-board: ${e.message}`);
    process.exit(1);
  });
}

module.exports = { artboardHtml, artboardSize, canvasIndex, coverHtml, esc, frameKey, layoutBoard, pageId, plain, readFrames, titleFromFile, validateBoard, writeCanvas, COVER };
