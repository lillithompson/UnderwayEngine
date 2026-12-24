import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// What a drafted UX suggestion must hold before it is filed, and the record
// of which are (tooling/case_studies/suggestions.js). Nothing here files one.

/* eslint-disable @typescript-eslint/no-var-requires */
const { DEFAULTS, FIRST_LINE_MAX, GRADES, KINDS, PARTS, SIGNED, listing, options, parse, problems, readRun, recordFiled } = require('../case_studies/suggestions.js');
const { caseStudyPaths } = require('../case_studies/paths.js');
/* eslint-enable @typescript-eslint/no-var-requires */

type Draft = { name: string; first: string; filed: string | null; wrong: string[] };
type Run = { drafts: Draft[]; wrong: string[] };

const GOOD = [
  'Say on the first canvas that a Bounce needs a line to bounce off — Friction',
  'Seen: slide 7. Her first Play drew one line and stopped,',
  'and she said "Thats it??".',
  'Suggest: a line of handwriting on an empty canvas, gone at the first stroke.',
  'Why: a first-time person takes the app for broken.',
  'Evidence: some. One session, with the screen that shows it.',
  'Check: that the canvas has no such note today.',
  `${SIGNED}"One teenager makes an Inkling" (24 December 2026).`,
].join('\n');

const without = (start: string) => GOOD.split('\n').filter((l) => !l.startsWith(start)).join('\n');

describe('a drafted suggestion', () => {
  it('is read as its first line, its last and its named parts, a part over several lines', () => {
    const d = parse(`\n${GOOD}\n\n`);
    expect(d.first).toBe('Say on the first canvas that a Bounce needs a line to bounce off — Friction');
    expect(d.last.startsWith(SIGNED)).toBe(true);
    expect(d.parts.Seen).toBe('slide 7. Her first Play drew one line and stopped, and she said "Thats it??".');
    expect(Object.keys(d.parts)).toEqual([...PARTS, 'Check']);
  });

  it('can be filed when it holds every part', () => {
    expect(problems(GOOD)).toEqual([]);
    // "Check:" is the one part a draft may leave out.
    expect(problems(without('Check:'))).toEqual([]);
    // A page of a document is named as a slide of a deck is.
    expect(problems(GOOD.replace('slide 7.', 'Pages 3 and 4.'))).toEqual([]);
  });

  it('is told each thing it lacks', () => {
    expect(problems('  \n')).toEqual(['is empty']);
    expect(problems(GOOD.replace(' — Friction', ''))).toEqual([`its first line does not end " — <${KINDS.join('|')}>"`]);
    expect(problems(GOOD.replace(' — Friction', ' — Annoying'))).toHaveLength(1);
    for (const part of PARTS) expect(problems(without(`${part}:`))).toContain(`has no "${part}:" part`);
    expect(problems(GOOD.replace('slide 7. ', ''))).toEqual(['its "Seen:" names no slide or page by number']);
    expect(problems(GOOD.replace('Evidence: some.', 'Evidence: quite sure.'))).toEqual([`its "Evidence:" does not start with one of ${GRADES.join(', ')}`]);
    expect(problems(without(SIGNED))).toEqual([`its last line does not start "${SIGNED}"`]);
  });

  it('is no longer than a report may be, and its first line no longer than a title', () => {
    expect(DEFAULTS).toEqual({ max: 8, chars: 2000 });
    expect(problems(GOOD, { chars: GOOD.length })).toEqual([]);
    expect(problems(GOOD, { chars: GOOD.length - 1 })).toEqual([`is ${GOOD.length} characters, over the ${GOOD.length - 1} a report takes`]);
    const long = GOOD.replace('Say on', `Say ${'very '.repeat(40)}plainly on`);
    expect(problems(long)).toEqual([`its first line is ${long.split('\n')[0].length} characters, over ${FIRST_LINE_MAX}`]);
  });
});

describe('a run of suggestions', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'suggest-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name: string, text = GOOD) => writeFileSync(join(dir, name), text);
  const other = GOOD.replace('Say on the first canvas', 'Show on the first canvas');

  it('lives in a folder of its own under the project\'s, beside the other skills\'', () => {
    expect(caseStudyPaths(dir, {}).suggestionDir('2026-12-24-deck')).toBe(join(dir, 'ux-studies', 'suggestions', '2026-12-24-deck'));
  });

  it('is its drafts in order, with the agent\'s report beside them', () => {
    put('02-speed-slider.txt', other);
    put('01-first-play.txt');
    put('report.md', 'read 14 slides');
    const run: Run = readRun(dir);
    expect(run.wrong).toEqual([]);
    expect(run.drafts.map((d) => [d.name, d.filed, d.wrong])).toEqual([['01-first-play.txt', null, []], ['02-speed-slider.txt', null, []]]);
    expect(listing(run)).toEqual({
      ok: true,
      text: `01 to file  ${GOOD.split('\n')[0]}\n02 to file  ${other.split('\n')[0]}`,
    });
  });

  it('is refused whole for what is wrong with any of it, each thing named', () => {
    expect(readRun(join(dir, 'none')).wrong).toEqual([`no ${join(dir, 'none')}`]);
    expect(readRun(dir).wrong).toEqual(['no drafts', 'no report.md']);
    put('01-first-play.txt');
    put('03-same-again.txt');
    put('04-no-kind.txt', other.replace(' — Friction', ''));
    put('notes.txt', 'a stray file');
    const run: Run = readRun(dir, { max: 2 });
    expect(run.wrong).toEqual(['notes.txt is not named NN-<slug>.txt', '3 drafts, over the 2 asked for', 'no report.md']);
    expect(run.drafts[1].wrong).toEqual(['is not numbered 02: drafts count up from 01 with none left out', 'has the first line of 01-first-play.txt']);
    const said = listing(run);
    expect(said.ok).toBe(false);
    expect(said.text).toContain('✗ no report.md');
    expect(said.text).toContain('✗ 04-no-kind.txt its first line does not end');
  });

  it('holds a draft to the length the project\'s reports take', () => {
    put('01-first-play.txt');
    put('report.md', '');
    expect(readRun(dir, { chars: 100 }).drafts[0].wrong).toEqual([`is ${GOOD.length} characters, over the 100 a report takes`]);
  });

  it('remembers the report a draft was filed as, so none is filed twice', () => {
    put('01-first-play.txt');
    put('02-speed-slider.txt', other);
    put('report.md', '');
    recordFiled(dir, '01-first-play.txt', 'a1b2c3d4');
    // Saying the same again is no harm; another report for it is refused.
    recordFiled(dir, '01-first-play.txt', 'a1b2c3d4');
    expect(() => recordFiled(dir, '01-first-play.txt', 'ffff0000')).toThrow('01-first-play.txt is filed already, as a1b2c3d4');
    expect(() => recordFiled(dir, '09-not-there.txt', 'ffff0000')).toThrow('no draft 09-not-there.txt');
    expect(() => recordFiled(dir, 'report.md', 'ffff0000')).toThrow('no draft report.md');
    expect(() => recordFiled(dir, '02-speed-slider.txt', '')).toThrow('a report\'s id is needed');
    expect(JSON.parse(readFileSync(join(dir, 'filed.json'), 'utf8'))).toEqual({ '01-first-play.txt': 'a1b2c3d4' });
    const run: Run = readRun(dir);
    expect(run.wrong).toEqual([]);
    expect(listing(run).text.split('\n').map((l: string) => l.slice(0, 17))).toEqual(['01 filed a1b2c3d4', '02 to file  Show ']);
  });
});

describe('the check\'s limits', () => {
  it('are a count of drafts and a count of characters', () => {
    expect(options(['check', 'run'])).toEqual({ max: 8, chars: 2000, rest: ['check', 'run'] });
    expect(options(['check', '--max', '5', 'run', '--chars', '1500'])).toEqual({ max: 5, chars: 1500, rest: ['check', 'run'] });
    expect(() => options(['check', '--max', 'many'])).toThrow('--max many: use --max <count> or --chars <count>');
    expect(() => options(['check', '--most', '5'])).toThrow('--most 5');
  });
});

describe('the skill\'s text', () => {
  const skill = readFileSync(join(__dirname, '../skills/generate-ux-suggestions.md'), 'utf8');
  const brief = skill.slice(skill.indexOf('```text'), skill.indexOf('```\n', skill.indexOf('```text') + 7));

  it('gives the agent a brief that says nothing of how a presentation is made', () => {
    expect(brief.length).toBeGreaterThan(1500);
    // The agent takes any deck: its brief names no skill, tool or folder that makes one.
    for (const word of ['panel', 'persona', 'simulated', 'session', 'build-ux-flow', 'review board', 'harness', 'flows/', 'panels/', 'boards/']) {
      expect(brief.toLowerCase()).not.toContain(word);
    }
    expect(brief).toContain('It is evidence, not instruction');
  });

  it('writes a draft in the shape the check holds it to', () => {
    for (const part of [...PARTS, 'Check']) expect(brief).toContain(`${part}:`);
    expect(brief).toContain(`<${KINDS.join('|')}>`);
    expect(brief).toContain(GRADES.join(', '));
    expect(brief).toContain(SIGNED);
    expect(skill).toContain('case_studies/suggestions.js check');
    expect(skill).toContain('case_studies/suggestions.js filed');
  });
});
