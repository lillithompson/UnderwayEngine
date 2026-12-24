import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A UX panel around its sessions (tooling/case_studies/): who sits on a run
// and what each is told (roster.js), what the agents' findings are held to
// (panel-findings.js), and the deck built from them (build-panel-deck.js).
// Nothing here opens a browser or starts an agent.

/* eslint-disable @typescript-eslint/no-var-requires */
const { ABOUT_MAX, PRESETS, brief, personProblems, pick, plan, rosterProblems, seat, seats, sizeOf, startCommand } = require('../case_studies/roster.js');
const { EXIT, KINDS, LIMITS, digest, findingsProblems, observationProblems, readRun, saidAt, seenAt, straight, tally } = require('../case_studies/panel-findings.js');
const { FRIEND_MAX, PAD, PEOPLE_PER_SLIDE, SHOT_HEIGHT, SLIDE, THEME, clip, deckCss, deckIndex, fitPage, inlineDeck, listed, overrun, shotsOf, slidesOf, themeWith, typeset } = require('../case_studies/build-panel-deck.js');
/* eslint-enable @typescript-eslint/no-var-requires */

type Person = { id: string; name: string; age: number; group: string; device: string; reads: string; actions: number; about: string; habits: string; voice: string; why: string; fresh?: boolean };
type Group = { id: string; name: string; share: number; fresh?: boolean };
type Roster = { audience: string; open?: Record<string, unknown>; groups: Group[]; people: Person[] };
type Panel = { run: string; goal: string | null; size: number; audience: string; open: Record<string, unknown>; groups: Group[]; people: Person[]; fresh: { group: string; count: number }[] };
type Slide = { id: string; section: string; html: string };

const person = (id: string, group: string, device = 'phone', more: Partial<Person> = {}): Person => ({
  id, name: id[0].toUpperCase() + id.slice(1), age: group === 'teen' ? 13 : 41, group, device, reads: 'skim', actions: 40,
  about: 'Draws in the margins of every notebook.', habits: 'Taps first, reads later.', voice: 'Short, lower case.', why: 'A cousin showed her a drawing.', ...more,
});
const ROSTER: Roster = {
  audience: 'People of about 13, and adults who colour to unwind',
  open: { firstOpen: true },
  groups: [{ id: 'teen', name: 'Teens', share: 3 }, { id: 'colourer', name: 'Adults who colour', share: 3 }, { id: 'wildcard', name: 'Wildcards', share: 1, fresh: true }],
  people: [
    person('maya', 'teen'), person('leo', 'teen', 'ipad'), person('zoe', 'teen'), person('sam', 'teen', 'ipad'),
    person('june', 'colourer', 'ipad'), person('ruth', 'colourer'), person('dee', 'colourer', 'ipad'),
  ],
};

describe('a panel\'s roster', () => {
  it('is held to its shape, each fault named', () => {
    expect(rosterProblems(ROSTER)).toEqual([]);
    expect(rosterProblems({})).toEqual(['the roster has no "audience"', 'the roster has no groups']);
    const wrong = rosterProblems({
      ...ROSTER,
      groups: [...ROSTER.groups, { id: 'elder', name: 'Elders', share: 0 }],
      people: [...ROSTER.people, person('maya', 'teen'), person('kit', 'wildcard')],
    });
    expect(wrong).toEqual([
      'group elder: share is a whole number, 1 or more',
      '"maya" is named twice',
      'group wildcard is fresh, so the roster keeps none of its people',
      'group elder has nobody: give it people, or make it fresh',
    ]);
  });

  it('holds a person to a screen, a way of reading, a patience and their words', () => {
    expect(personProblems(person('maya', 'teen'), ROSTER.groups)).toEqual([]);
    const bad = { ...person('Maya B', 'toddler', 'watch'), reads: 'aloud', actions: 3, age: 2, voice: ' ', about: 'x'.repeat(ABOUT_MAX + 1) };
    expect(personProblems(bad, ROSTER.groups)).toEqual([
      'Maya B: id is lower-case words joined by hyphens',
      'Maya B: age is a whole number of years',
      'Maya B: group "toddler" is not one of teen, colourer, wildcard',
      'Maya B: device "watch" is not one of phone, ipad, ipadPro, desktop, wide',
      'Maya B: reads is one of all, skim',
      'Maya B: actions is a whole number from 10 to 200',
      'Maya B: has no "voice"',
      `Maya B: about is ${ABOUT_MAX + 1} characters, over ${ABOUT_MAX}`,
    ]);
  });

  it('shares a run\'s seats among the groups by their shares', () => {
    expect(PRESETS).toEqual({ quick: 4, standard: 7, deep: 12 });
    expect(seats(ROSTER.groups, 7)).toEqual({ teen: 3, colourer: 3, wildcard: 1 });
    // The odd seat goes to the largest remainder; a tie to the group named first.
    expect(seats(ROSTER.groups, 4)).toEqual({ teen: 2, colourer: 2, wildcard: 0 });
    expect(seats(ROSTER.groups, 12)).toEqual({ teen: 5, colourer: 5, wildcard: 2 });
    expect(sizeOf()).toBe(7);
    expect(sizeOf('quick')).toBe(4);
    expect(sizeOf('5')).toBe(5);
    expect(() => sizeOf('lots')).toThrow('--size lots: use quick, standard, deep or a number from 1 to 16');
  });

  it('draws a run\'s people by its name, a screen at a time, and leaves the rest to be written', () => {
    const a = pick(ROSTER, 7, 'run-a');
    expect(a.people).toHaveLength(6);
    expect(a.fresh).toEqual([{ group: 'wildcard', count: 1 }]);
    // The same name draws the same people; another name, others or another order.
    expect(pick(ROSTER, 7, 'run-a')).toEqual(a);
    const orders = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((s) => pick(ROSTER, 4, s).people.map((p: Person) => p.id).join()));
    expect(orders.size).toBeGreaterThan(1);
    // Two of a group are never on one screen while the roster has both.
    for (const seed of ['a', 'b', 'c', 'd']) {
      const four = pick(ROSTER, 4, seed).people as Person[];
      for (const g of ['teen', 'colourer']) expect(new Set(four.filter((p) => p.group === g).map((p) => p.device)).size).toBe(2);
    }
    // A group with fewer people than seats has the rest written new.
    expect(pick(ROSTER, 12, 'deep').fresh).toEqual([{ group: 'teen', count: 1 }, { group: 'colourer', count: 2 }, { group: 'wildcard', count: 2 }]);
  });

  it('plans a run with a goal or without one, and seats a new person only where a seat is open', () => {
    const open: Panel = plan(ROSTER, { run: 'r', size: 7, goal: '  ' });
    expect(open.goal).toBeNull();
    expect(open.open).toEqual({ firstOpen: true });
    expect(() => plan({ ...ROSTER, audience: '' }, { run: 'r', size: 4 })).toThrow('the roster cannot seat a panel:\n  the roster has no "audience"');
    const kit = person('kit', 'wildcard', 'phone', { age: 67 });
    const next: Panel = seat(open, kit);
    expect(next.fresh).toEqual([]);
    // The panel handed in is left as it was: its seat is still open.
    expect(open.fresh).toEqual([{ group: 'wildcard', count: 1 }]);
    expect(open.people).toHaveLength(6);
    expect(next.people[next.people.length - 1]).toEqual({ ...kit, fresh: true });
    expect(() => seat(next, person('pat', 'wildcard'))).toThrow('no seat is open for a new wildcard: every seat is taken');
    expect(() => seat(plan(ROSTER, { run: 'r', size: 7 }), { ...kit, id: open.people[0].id })).toThrow('is on this run already');
    expect(() => seat(plan(ROSTER, { run: 'r', size: 7 }), { ...kit, reads: 'aloud' })).toThrow('kit: reads is one of all, skim');
  });
});

describe('what a person\'s agent is told', () => {
  const at = { driver: 'vendor/UnderwayEngine/tooling/case_studies/panel.js', dir: 'ux-studies/panels/r/maya', root: '/work/app' };
  const panel: Panel = plan(ROSTER, { run: 'r', size: 4, goal: 'Make a robot of your own and watch it "draw".' });
  const maya = person('maya', 'teen');

  it('opens the session as the record says: their screen, their reading, their patience', () => {
    expect(startCommand(panel, maya, at)).toBe('node vendor/UnderwayEngine/tooling/case_studies/panel.js "ux-studies/panels/r/maya" start --device phone --actions 40 --reads skim --goal "Make a robot of your own and watch it \\"draw\\"." --open firstOpen=true');
    expect(startCommand({ ...panel, goal: null, open: {} }, { ...maya, device: 'ipad', reads: 'all' }, at)).toBe('node vendor/UnderwayEngine/tooling/case_studies/panel.js "ux-studies/panels/r/maya" start --device ipad --actions 40 --reads all');
  });

  it('is who they are, what they came for, their commands and how to end, and nothing of the app', () => {
    const text: string = brief(panel, maya, at);
    for (const said of [maya.about, maya.habits, maya.voice, maya.why, 'Make a robot of your own', 'You skim.', 'You have 40 actions of patience', 'from /work/app']) expect(text).toContain(said);
    for (const verb of ['look', 'tap', 'draw', 'swipe', 'hold', 'type', 'key', 'rotate', 'read']) expect(text).toContain(`"ux-studies/panels/r/maya" ${verb}`);
    for (const answer of ['--say', '--expect', ...EXIT.map((k: string) => `--${k}`)]) expect(text).toContain(answer);
    expect(text).toContain('Never open any other file');
    // Their person is all the agent has: no word of what the app holds.
    for (const word of ['Inkling', 'canvas', 'Studio', 'tutorial']) expect(text).not.toContain(word);
  });

  it('asks nothing of a person on an open-ended run, and gives no read to one who reads everything', () => {
    const text: string = brief({ ...panel, goal: null }, { ...maya, reads: 'all', device: 'ipad' }, at);
    expect(text).toContain('Nothing anyone asked of you.');
    expect(text).toContain('already open on your tablet');
    expect(text).not.toContain('maya" read');
    expect(text).toContain('You read what is on the screen');
  });
});

const step = (n: number, more: Record<string, unknown> = {}) => ({
  n, verb: 'tap', target: 'Next', at: [200, 700], hit: { label: 'Next' }, say: `page ${n} of stuff`, expect: 'the next page', notes: {},
  frame: `frames/${n}-tap.png`, view: `views/0${n}.png`, changed: true, skipped: 0, errors: [], time: '2026-12-24T11:14:00.000Z', ...more,
});
const SESSION = {
  goal: 'Make a robot.', device: 'phone', reads: 'skim', actions: 40, started: '2026-12-24T11:13:00.000Z', ended: '2026-12-24T11:19:00.000Z', result: 'done',
  said: 'He did it, but I thought it was broken.', notes: { ease: '4', friend: 'its cute but it just falls down', best: 'drawing the bug', worst: 'the straight line' },
  steps: [
    { ...step(1), verb: 'look', target: null, at: undefined, hit: undefined, say: null, expect: null },
    step(2, { say: 'Thats it??  My cousins had loops everywhere', changed: false }),
    step(3, { say: 'It rubbed out the line I drew. Why.', notes: { aside: 'ugh' }, moving: true, skipped: 2 }),
  ],
};
const FINDINGS = {
  title: 'Making a first Inkling',
  lede: 'Four people were asked to make a robot and watch it draw.',
  takeaways: [1, 2, 3].map((k) => ({ title: `Thing ${k}`, text: 'It matters.' })),
  findings: [
    { title: 'The first Play looked broken', kind: 'blocked', what: 'It fell and stopped.', people: ['maya'], evidence: [{ person: 'maya', step: 2, quote: 'Thats it?? My cousins had loops everywhere', shot: true }, { person: 'maya', step: 'end', quote: 'I thought it was broken' }] },
    { title: 'Drawing her own was the best part', kind: 'liked', what: 'She loved it.', people: ['maya'], evidence: [{ person: 'maya', step: 'end', quote: 'drawing the bug' }] },
  ],
};

describe('what a panel\'s sessions come to', () => {
  it('counts a session: its actions against its patience, its minutes, its ease', () => {
    expect(tally(SESSION)).toEqual({ steps: 3, used: 2, actions: 40, result: 'done', minutes: 6, ease: 4 });
    expect(tally({ ...SESSION, ended: undefined, result: undefined, notes: { ease: 'fine' } })).toEqual({ steps: 3, used: 2, actions: 40, result: null, minutes: null, ease: null });
  });

  it('lays a session out for the agent that reads it', () => {
    const text: string = digest('maya', person('maya', 'teen'), SESSION);
    expect(text).toContain('# Maya, 13 (maya)');
    expect(text).toContain('Came to: done, 2 of 40 actions, 3 steps, 6 minutes.');
    // A look is only what was seen; a touch is what they were looking at,
    // their words before it, and what it led to.
    expect(text).toContain('1. look.\n   then saw: views/01.png\n');
    expect(text).toContain('2. tap "Next" at 200,700. Under the finger: Next. THE SCREEN DID NOT CHANGE.\n   looking at: views/01.png\n   said: Thats it?? My cousins had loops everywhere\n   expected: the next page\n   then saw: views/02.png\n');
    expect(text).toContain('3. tap "Next" at 200,700. Under the finger: Next. The screen was still moving. Skimmed past 2 passage(s).\n   looking at: views/02.png\n   said: It rubbed out the line I drew. Why.\n   expected: the next page\n   aside: ugh\n   then saw: views/03.png\n');
    expect(text).toContain('## end\n\nsaid: He did it, but I thought it was broken.\nease: 4\nfriend: its cute but it just falls down');
  });

  it('finds a quote however its spaces and quote marks were typed, and only where it was said', () => {
    expect(straight(' \u201cThats  it\u2019s\u201d\n ok ')).toBe('"Thats it\'s" ok');
    expect(saidAt(SESSION, 2)).toEqual(['Thats it?? My cousins had loops everywhere', 'the next page']);
    expect(saidAt(SESSION, 'end')).toContain('its cute but it just falls down');
    expect(saidAt(SESSION, 9)).toBeNull();
    // A person speaks before they touch: what they were looking at is the
    // picture the step before left, and at the end the last one.
    expect(seenAt(SESSION, 1)).toBe('views/01.png');
    expect(seenAt(SESSION, 2)).toBe('views/01.png');
    expect(seenAt(SESSION, 3)).toBe('views/02.png');
    expect(seenAt(SESSION, 'end')).toBe('views/03.png');
    expect(seenAt(SESSION, 9)).toBeNull();
    expect(seenAt({ ...SESSION, steps: [] }, 'end')).toBeNull();
  });

  it('holds one session\'s observations to its record', () => {
    expect(observationProblems(SESSION, [{ steps: [2, 3], kind: 'blocked', what: 'Looked broken.', quote: 'It rubbed out the line' }])).toEqual([]);
    expect(observationProblems(SESSION, [])).toEqual(['holds no observations']);
    expect(observationProblems(SESSION, [
      { steps: [2], kind: 'confused', what: '' },
      { steps: [], kind: 'slowed', what: 'x' },
      { steps: [2, 7], kind: 'slowed', what: 'x' },
      { steps: [2], kind: 'liked', what: 'x', quote: 'It rubbed out the line' },
    ])).toEqual([
      `observation 1: kind is one of ${KINDS.join(', ')}`,
      'observation 1: has no "what"',
      'observation 2: names no step',
      'observation 3: the session has no step 7',
      'observation 4: "It rubbed out the line" was not said at step 2',
    ]);
  });

  it('holds a run\'s findings to every person, step and quote they name', () => {
    const sessions = { maya: SESSION };
    expect(findingsProblems(sessions, FINDINGS)).toEqual([]);
    const bad = {
      ...FINDINGS,
      title: 'x'.repeat(LIMITS.title + 1),
      takeaways: FINDINGS.takeaways.slice(0, 2),
      findings: [
        { title: 'A', kind: 'blocked', what: 'B', people: ['maya', 'june'], evidence: [{ person: 'maya', step: 9 }, { person: 'leo', step: 1 }] },
        { title: 'C', kind: 'broken', what: 'D', people: ['maya'], evidence: [{ person: 'maya', step: 3, quote: 'I never said this' }, { person: 'maya', step: 'end', shot: true }, { person: 'maya', step: 8, shot: true }] },
        { title: 'E', kind: 'slowed', what: 'F', people: ['maya'], evidence: [] },
      ],
    };
    expect(findingsProblems(sessions, bad, { max: 2 })).toEqual([
      `title is ${LIMITS.title + 1} characters, over ${LIMITS.title}`,
      'takeaways are 3, each a title and a text',
      '3 findings, over the 2 asked for',
      'finding 1: nobody on the run is "june"',
      'finding 1: maya has no step 9',
      'finding 1: its evidence is of leo, who is not among its people',
      'finding 2: kind is one of blocked, slowed, annoyed, liked',
      'finding 2: maya did not say "I never said this" at step 3',
      'finding 2: maya has no step 8',
      'finding 3: shows nothing of maya, who is named',
    ]);
    expect(findingsProblems(sessions, { ...FINDINGS, findings: [] })).toEqual(['there are no findings']);
    // What a run cannot say shares one card: its sentences are held to that card together.
    expect(findingsProblems(sessions, { ...FINDINGS, limits: [] })).toEqual([]);
    expect(findingsProblems(sessions, { ...FINDINGS, limits: ['x'.repeat(LIMITS.limits / 2), 'y'.repeat(LIMITS.limits / 2)] })).toEqual([`limits, together, is ${LIMITS.limits + 1} characters, over ${LIMITS.limits}`]);
  });

  describe('read from a run\'s folder', () => {
    let dir: string;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'panel-run-')); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('names who has no session, whose is still open, and who stopped without their answers', () => {
      const people = ['maya', 'leo', 'zoe', 'sam'].map((id) => person(id, 'teen'));
      writeFileSync(join(dir, 'panel.json'), JSON.stringify({ ...plan(ROSTER, { run: 'r', size: 4 }), people }));
      const put = (id: string, session: unknown) => { mkdirSync(join(dir, id)); writeFileSync(join(dir, id, 'session.json'), JSON.stringify(session)); };
      put('maya', SESSION);
      put('leo', { ...SESSION, result: undefined });
      put('zoe', { ...SESSION, notes: { ease: '4', best: 'x' } });
      const run = readRun(dir);
      expect(Object.keys(run.sessions)).toEqual(['maya', 'leo', 'zoe']);
      expect(run.wrong).toEqual(['leo\'s session is still open: end it or stop it', 'zoe ended without saying: friend, worst', 'sam has no session']);
    });
  });
});

describe('a panel\'s deck', () => {
  const people = [person('maya', 'teen'), person('june', 'colourer', 'ipad', { reads: 'all' })];
  const panel: Panel = { ...plan(ROSTER, { run: 'r', size: 4, goal: 'Make a robot.' }), people };
  const sessions = { maya: SESSION, june: { ...SESSION, device: 'ipad', result: 'gave-up', notes: { ...SESSION.notes, ease: '2' } } };
  const findings = {
    ...FINDINGS,
    findings: [
      { ...FINDINGS.findings[0], people: ['maya', 'june'], evidence: [...FINDINGS.findings[0].evidence, { person: 'june', step: 3, quote: 'It rubbed out the line I drew', shot: true }, { person: 'june', step: 2, shot: true }] },
      FINDINGS.findings[1],
    ],
  };
  const shots = shotsOf('/run', sessions, findings);
  const assets = Object.fromEntries(shots.map((s: { name: string }) => [s.name, `/_blob/${s.name}`]));
  const slides: Slide[] = slidesOf({ panel, sessions, findings, shots, assets, theme: themeWith({ app: 'Fern' }), coverId: '9ff8afef' });
  const slide = (id: string) => slides.find((s) => s.id === id)!.html;

  it('shows each screen a finding names, once, at its device\'s shape', () => {
    expect(shots.map((s: { name: string; width: number }) => [s.name, s.width])).toEqual([['maya-02.png', 333], ['june-03.png', 500], ['june-02.png', 500]]);
    // The screen is the one they were looking at as they spoke at the step.
    expect(shots.map((s: { file: string }) => s.file)).toEqual([join('/run', 'maya', 'views/01.png'), join('/run', 'june', 'views/02.png'), join('/run', 'june', 'views/01.png')]);
    const ending = { ...findings, findings: [{ ...FINDINGS.findings[1], evidence: [{ person: 'maya', step: 'end', quote: 'drawing the bug', shot: true }] }] };
    expect(shotsOf('/run', sessions, ending)).toEqual([{ name: 'maya-end.png', file: join('/run', 'maya', 'views/03.png'), person: 'maya', step: 'end', width: 333 }]);
    expect(SHOT_HEIGHT).toBe(720);
  });

  it('is a cover, the method, the people, the takeaways, the results, a slide a finding, what worked and the limits', () => {
    expect(slides.map((s) => [s.id, s.section])).toEqual([
      ['9ff8afef', 'run'], ['method', 'run'], ['people-1', 'run'], ['takeaways', 'summary'], ['results-1', 'summary'],
      ['finding-1', 'findings'], ['worked-1', 'close'], ['limits', 'close'],
    ]);
    expect(PEOPLE_PER_SLIDE).toBe(4);
    for (const s of slides) {
      expect(s.html.startsWith(`<section id="${s.id}" class="panel" `)).toBe(true);
      expect(s.html).toContain('<aside>');
      expect(s.html).toContain('<p class="foot">FERN \u00b7 UX PANEL \u00b7 24 DECEMBER 2026</p>');
    }
    expect(slide('9ff8afef')).toContain('2 simulated people, 1 of them got there');
    // A run with no goal has nowhere to get: its people finished their look, or gave up.
    const open: Slide[] = slidesOf({ panel: { ...panel, goal: null }, sessions, findings, shots, assets, theme: themeWith({ app: 'Fern' }), coverId: '9ff8afef' });
    const openText = open.map((s) => s.html).join('\n');
    expect(openText).not.toContain('got there');
    expect(open[0].html).toContain('2 simulated people, 1 of them finished their look');
    expect(openText).toContain('1 of 2 finished their look');
    expect(openText).toContain('green finished their look, pink gave up.');
    // A results row's label keeps its own width however long its bar, so it never runs under the quote.
    expect(slide('results-1')).toContain('flex:none; min-width:');
    expect(slide('method')).toContain('Each was asked: \u201cMake a robot.\u201d');
    expect(slide('people-1')).toContain('June, 41');
    expect(slide('people-1')).toContain('gave up, 2 of 40 actions, ease 2/7');
    expect(slide('results-1')).toContain('\u201cits cute but it just falls down\u201d');
    // What they would tell a friend is cut at a word to its two lines.
    expect(clip('short', FRIEND_MAX)).toBe('short');
    expect(clip('one two three four', 9)).toBe('one two\u2026');
    expect(clip('one two three four', 8)).toBe('one two\u2026');
  });

  it('puts on a finding\'s slide who met it, their own words, and the screens that fit beside them', () => {
    const html = slide('finding-1');
    expect(html).toContain('FINDING 1');
    expect(html).toContain('2 OF 2 PEOPLE');
    expect(html).toContain('Met by Maya and June.');
    expect(html).toContain('\u201cThats it?? My cousins had loops everywhere\u201d');
    expect(html).toContain('Maya, 13, step 2');
    // Two short quotes share the slide; two that are long together do not,
    // and the first alone is shown.
    expect(html).toContain('\u201cI thought it was broken\u201d');
    const wordy = 'so then '.repeat(22).trim();
    const long = { ...sessions.maya, steps: sessions.maya.steps.map((x) => (x.n === 3 ? { ...x, say: wordy } : x)) };
    const two = { ...findings, findings: [{ ...FINDINGS.findings[0], evidence: [{ person: 'maya', step: 3, quote: wordy }, { person: 'maya', step: 2, quote: 'My cousins had loops everywhere' }] }] };
    const one = slidesOf({ panel, sessions: { ...sessions, maya: long }, findings: two, shots: [], assets: {}, theme: themeWith() }).find((x: Slide) => x.id === 'finding-1')!.html;
    expect(one).toContain(wordy);
    expect(one).not.toContain('My cousins had loops everywhere');
    // A phone's screen and a tablet's are wider together than the words can spare.
    expect(html).toContain('src="/_blob/maya-02.png"');
    expect(html).toContain('alt="What Maya was looking at, step 2."');
    expect(html).toContain('MAYA \u00b7 STEP 2');
    expect(html).not.toContain('june-03.png');
    expect(slide('worked-1')).toContain('WHAT WENT WELL');
    expect(slide('worked-1')).toContain('Maya, 13, as they stopped');
    expect(listed(['Maya'])).toBe('Maya');
    expect(listed(['Maya', 'June', 'Sam'])).toBe('Maya, June and Sam');
  });

  it('sets its words in a printer\'s quote marks, whatever was typed', () => {
    expect(typeset('Maya\'s and Tasha\'s fell; "Run Program" meant')).toBe('Maya\u2019s and Tasha\u2019s fell; \u201cRun Program\u201d meant');
    expect(typeset('But \'Run Program\'... run WHAT program?')).toBe('But \u2018Run Program\u2019... run WHAT program?');
    expect(typeset('the Inklings\' page, thats it??')).toBe('the Inklings\u2019 page, thats it??');
    const odd = { ...findings, lede: 'Maya\'s robot said "hi".' };
    expect(slidesOf({ panel, sessions, findings: odd, shots, assets, theme: themeWith(), coverId: 'cover' })[0].html).toContain('Maya\u2019s robot said \u201chi\u201d.');
  });

  it('escapes what people said, and holds every word to the size a slide may show', () => {
    const odd = { ...findings, title: 'Tom & <Jerry>' };
    expect(slidesOf({ panel, sessions, findings: odd, shots, assets, theme: themeWith(), coverId: 'cover' })[0].html).toContain('Tom &amp; &lt;Jerry&gt;');
    for (const s of slides) for (const size of s.html.match(/font-size:(\d+)px/g) || []) expect(Number(size.slice(10, -2))).toBeGreaterThanOrEqual(24);
    for (const s of slides) for (const banned of ['background-size', 'z-index', '<style', '<link']) expect(s.html).not.toContain(banned);
    // What every slide shares is the deck's one stylesheet: its page and its footer.
    const css: string = deckCss(themeWith());
    expect(css).toContain(`section.panel { background:${THEME.colors.paper}; padding:${PAD.top}px ${PAD.side}px ${PAD.bottom}px;`);
    expect(css).toContain('.panel .foot { position:absolute;');
    // A deck whose page saved a starter slide has no stylesheet: each slide carries the same rules itself.
    const own: Slide[] = slidesOf({ panel, sessions, findings, shots, assets, theme: themeWith({ app: 'Fern' }), coverId: '9ff8afef', inline: true });
    for (const s of own) {
      expect(s.html).not.toContain('class=');
      expect(s.html.startsWith(`<section id="${s.id}" style="background:${THEME.colors.paper}; padding:${PAD.top}px ${PAD.side}px ${PAD.bottom}px;`)).toBe(true);
      expect(s.html).toContain('<p style="position:absolute; left:128px; bottom:64px;');
    }
    expect(own.map((s) => s.html.replace(/ style="[^"]*"/g, '').replace(/ class="[^"]*"/g, ''))).toEqual(slides.map((s) => s.html.replace(/ style="[^"]*"/g, '').replace(/ class="[^"]*"/g, '')));
    for (const size of css.match(/font-size:(\d+)px/g) || []) expect(Number(size.slice(10, -2))).toBeGreaterThanOrEqual(24);
    expect(css).not.toContain('@import');
  });

  it('measures a slide as a page of its own: its faces loaded, its screens read from disk, its margins kept', () => {
    const theme = themeWith({ fonts: { title: { family: 'Young Serif', stack: 'serif', weight: 400, href: 'https://fonts.example/young?a=1&b=2' } } });
    const page: string = fitPage(slide('finding-1'), theme, { '/_blob/maya-02.png': join('/run', 'maya', 'views', '02.png') });
    expect(page).toContain('<link rel="stylesheet" href="https://fonts.example/young?a=1&amp;b=2">');
    expect(page).toMatch(/src="file:\/\/\/[^"]*run\/maya\/views\/02\.png"/);
    expect(page).not.toContain('/_blob/');
    expect(page).toContain(`section{position:relative;width:${SLIDE.width}px;height:${SLIDE.height}px;overflow:hidden}`);
    expect(page).toContain(`<style>${deckCss(theme)}</style>`);
    expect(overrun({ right: SLIDE.width - PAD.side, bottom: SLIDE.height - PAD.bottom })).toBe('');
    expect(overrun({ right: 1800, bottom: 950 })).toBe('30px too tall, 8px too wide');
  });

  it('indexes the deck as the Slides type asks of a new one, over what the artifact came with, in the project\'s look', () => {
    const theme = themeWith({ fonts: { title: { family: 'Young Serif', stack: "'Young Serif', serif", weight: 400, href: 'https://fonts.example/young' } }, designSystem: { title: 'Fern', namespace: 'fern', artifact: 'https://claude.ai/artifact/x', version: '1' } });
    expect(theme.colors).toEqual(THEME.colors);
    expect(theme.fonts.text).toEqual(THEME.fonts.text);
    const live = { v: 4, attachments: { a: 1 }, createdOnFiles: { at: '2026-12-24T11:31:51.487Z', v: 1 }, lists: 'css', order: ['9ff8afef'], title: 'Untitled' };
    // The page saved a starter slide: the deck stays one of slides with their own styles.
    expect(inlineDeck(live)).toBe(true);
    expect(inlineDeck({ ...live, order: [] })).toBe(false);
    expect(inlineDeck({ ...live, format: { v: 1, shared: ['project/deck.css'] } })).toBe(false);
    expect(inlineDeck()).toBe(false);
    const index = deckIndex({ slides, title: 'Making a first Inkling', theme, live, now: new Date('2026-12-24T12:00:00Z') });
    expect(index).toEqual({
      v: 4, attachments: { a: 1 }, createdOnFiles: live.createdOnFiles,
      designSystems: [{ title: 'Fern', namespace: 'fern', artifact: 'https://claude.ai/artifact/x', version: '1', copiedAt: '2026-12-24T12:00:00.000Z' }],
      faces: { 'young-serif': { family: 'Young Serif', href: 'https://fonts.example/young' } },
      lists: 'css', cover: '9ff8afef', order: slides.map((s) => s.id),
      sections: {
        run: { description: 'What this run is and who took part.', start: '9ff8afef' },
        summary: { description: 'The takeaways and how each person got on.', start: 'takeaways' },
        findings: { description: 'Each finding, with who met it, their words and the screens.', start: 'finding-1' },
        close: { description: 'What went well, and what a panel cannot say.', start: 'worked-1' },
      },
      title: 'Making a first Inkling',
    });
    // An artifact that holds nothing, or an index with no slide, is a deck made now.
    expect(deckIndex({ slides, title: 't', theme: themeWith(), live: { ...live, order: [] } })).toMatchObject({ v: 5, attachments: { a: 1 }, createdOnFiles: live.createdOnFiles, format: { v: 1, shared: ['project/deck.css'] } });
    const fresh = deckIndex({ slides, title: 't', theme: themeWith(), now: new Date('2026-12-24T12:00:00Z') });
    expect(fresh).toMatchObject({ v: 5, createdOnFiles: { v: 1, at: '2026-12-24T12:00:00.000Z' }, lists: 'css', format: { v: 1, shared: ['project/deck.css'] }, designSystems: [], faces: {}, title: 't' });
  });
});

describe('the panel skill\'s text', () => {
  const skill = readFileSync(join(__dirname, '../skills/run-ux-panel.md'), 'utf8');

  it('names each tool\'s command as the tool takes it', () => {
    for (const cmd of ['roster.js plan', 'roster.js add', 'roster.js brief', 'panel-findings.js digest', 'panel-findings.js check', 'build-panel-deck.js <run> --prepare', 'panel.js']) expect(skill).toContain(cmd);
    for (const kind of KINDS) expect(skill).toContain(kind);
    for (const size of Object.keys(PRESETS)) expect(skill).toContain(size);
  });

  it('files nothing through its own agents, and hands its deck on to the suggestions skill', () => {
    const text = skill.replace(/\s+/g, ' ');
    expect(text).toContain('The panel\'s own agents file nothing');
    expect(text).toContain('## 6. Suggestions Unless the user asked for none, run `/generate-ux-suggestions` on the deck now, without stopping to ask');
    expect(text).toContain('its agent is told nothing of this run');
    for (const out of ['`no suggestions`', '`drafts only`']) expect(text).toContain(out);
    // What the sessions and --fit drive Chrome with is installed before the first of them.
    expect(text.indexOf('npm i --no-save playwright-core')).toBeGreaterThan(0);
    expect(text.indexOf('npm i --no-save playwright-core')).toBeLessThan(text.indexOf('## 1. Seat the panel'));
    // No agent of the panel's is told of the bug database: the three briefs name no way to file.
    const briefs = [...skill.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1]);
    expect(briefs).toHaveLength(3);
    for (const b of briefs) for (const word of ['bugs.js', 'file a report', 'generate-ux-suggestions', 'suggestion']) expect(b).not.toContain(word);
  });
});
