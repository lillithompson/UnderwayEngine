# tooling/ — the shipping process every Underway project shares

One implementation of the review gate, the ship pass, the doc-path check,
the pre-push hook, the CI backstop, the ship skill and the shared CLAUDE.md
rules (and the UX flow capture, beside them), consumed by every project through the engine submodule it already
vendors, with the few plain-node helpers a project's scripts and the
engine's own tests must share rather than each keep a copy of
(`engine-module.js`, `sourceFiles.js`). A project keeps only stubs that point here and one small
`underway.config.json` with its own values. The copies Sol and DrawBot
carried under `scripts/` had drifted by hundreds of lines; CozyJournal had
none. That is what this replaces.

| File | What it is |
|---|---|
| `review.js` | The independent review gate (G2 in `gates.md`): `pending`, `commit`, `check --pre-push`, `accept` |
| `ship.js` | The review pass: checks, review, review note, push |
| `check-doc-paths.js` | Every path a doc names must exist (G3) |
| `config.js` | Reads the project's `underway.config.json`; the defaults |
| `reviewer.md` | The shared reviewer brief; the project's checks are spliced in under "Project rules" |
| `gates.md` | What the gates are and why |
| `skills/ship.md` | The `/uw-ship` skill's text; the project's `.claude/skills/uw-ship/SKILL.md` points here |
| `skills/build-ux-flow.md` | The `/build-ux-flow` skill's text; the project's `.claude/skills/build-ux-flow/SKILL.md` points here |
| `skills/create-review-board.md` | The `/create-review-board` skill's text, the app's screens on a Design canvas for the owner to comment on; the project's `.claude/skills/create-review-board/SKILL.md` points here |
| `skills/run-ux-panel.md` | The `/run-ux-panel` skill's text: simulated people from the project's roster each use the web build for the first time, fresh agents read what happened to each, the checked findings are built into a slide deck with the people on it, and the run goes on to `/generate-ux-suggestions` on that deck, which is what files; the project's `.claude/skills/run-ux-panel/SKILL.md` points here |
| `skills/generate-ux-suggestions.md` | The `/generate-ux-suggestions` skill's text: a fresh agent reads one presentation about the app's user experience, however it was made, and drafts what the app should change, and the session checks the drafts and files each as a report; the project's `.claude/skills/generate-ux-suggestions/SKILL.md` points here |
| `case_studies/` | What those skills film and build with: `harness.js` (`createHarness`, headless Chrome over a web build: a phone or an iPad, touched and turnable (`rotate`), or a laptop's or an ultrawide monitor's window, moused, and resizable mid-flow — `DEVICES`; the installed Google Chrome on a Mac, Windows or Linux, or `CAPTURE_CHROME` — `chromePath`), `sheet.js` (contact sheet), `build-writeup.js` and `writeup.template.html` (the published page), `compare-pdf.js` (a flow filmed on several screens at once, side by side in a PDF, a page a state), `jpegs.js` (frames made JPEGs through Chrome, for both and for a board's uploads), `build-board.js` (a review board's canvas files, from the frames and the words the harness saves beside each, `screenWords`), `panel.js` (a UX panel session: one simulated person's eyes and hands on the web build, a command at a time — look, tap, draw, swipe, hold, type, rotate — each step kept as a frame beside what was said and expected; what the person is like is held by the session, a skimmer's long passages blurred until a `read` and their patience a count of actions; the head of the file is its manual), `roster.js` (who sits on a panel: the project's roster held to its shape, a run's seats shared among its groups and drawn by the run's name, the people written new for one run, and the brief each person's agent is given), `panel-findings.js` (each session's record laid out for the agent that reads it, and the check that every person, step and quote the agents' observations and findings name is in a record, word for word), `build-panel-deck.js` (the panel's slide deck, from its checked findings: the people, the takeaways, a slide a finding with who met it, their words and the screen each was looking at; `--fit` draws every slide in Chrome and refuses one that runs past its margins), `suggestions.js` (what a drafted UX suggestion must hold before it is filed, and which of a run's drafts are filed already), `paths.js` (where the output goes: one folder of the project's own, a folder to a skill, `refuseTracked`, which every tool that writes there asks first, and `readJson`, the tools' one reader of a JSON file) |
| `engine-module.js` | `engineModule(name)`: an engine module (`packages/engine/src/<name>.ts`) compiled to CommonJS and run, for plain-node scripts that should read with the app's code rather than a copy of it — the case studies' frame sizes (`imageHeaderSize.ts`' `pngHeaderSize`), and a project's own scripts. Needs the project's `typescript` dev dependency; serves only imports of engine siblings (`./name`) |
| `sourceFiles.js` | `sourceFiles(dir, { tests, match })`: the one recursive walk of a tree for its source files, for the tests that read a codebase as text (the engine's scans of the packages, the `.tile` fixture loaders, an app's source pins) and the scripts that must walk the same files those tests do. Plain node, so a script no test run loads reaches it (DrawBots' icon font generator, through its `metro.config.js`); the engine's tests take it through `packages/engine/src/__tests__/sourceFiles.test-utils.ts` and an app gives it a typed face of its own. What a walk leaves out (`node_modules` always, the test side unless asked) is written here, once |
| `CLAUDE.shared.md` | The rules every project's `CLAUDE.md` imports |
| `pre-push` | The hook `init.js` writes to a project's `.githooks/pre-push`: the gate's path once, a sentence when the engine submodule is not checked out, else the gate |
| `workflows/submodule-pointer-check.yml` | The CI backstop for an unpushed submodule pointer |
| `init.js` | Writes a project's stubs, config and package scripts, idempotently |
| `check-clone.js` | The per-clone git settings and the LF checkout every fresh clone forgets |
| `underway.config.example.json` | A starting config |

## Wiring a project

```sh
node vendor/UnderwayEngine/tooling/init.js --name myapp
```

It writes (and keeps in step, run it again any time):

- `underway.config.json` — only if absent; edit it (below);
- `.githooks/pre-push` — the hook (executable);
- `.claude/skills/uw-ship/SKILL.md` — a stub that follows `skills/ship.md`;
- `.claude/skills/build-ux-flow/SKILL.md` — a stub that follows
  `skills/build-ux-flow.md`;
- `.claude/skills/create-review-board/SKILL.md` — a stub that follows
  `skills/create-review-board.md`;
- `.claude/skills/generate-ux-suggestions/SKILL.md` — a stub that follows
  `skills/generate-ux-suggestions.md`;
- `.claude/skills/run-ux-panel/SKILL.md` — a stub that follows
  `skills/run-ux-panel.md`;
- `.github/workflows/submodule-pointer-check.yml`;
- `package.json` scripts: `review`, `review:pending`, `review:check`,
  `ship`, `check:doc-paths`, `check:clone`, and the
  `git config core.hooksPath .githooks` line in `postinstall`.

Then, by hand, once:

- `CLAUDE.md`: delete the sections `CLAUDE.shared.md` now holds (Github,
  Submodule, the server goes first, Testing, Independent review and
  shipping, Avoid duplicate code) and put `@vendor/UnderwayEngine/tooling/CLAUDE.shared.md`
  at the top. Keep the project's own rules — its kernel, its budgets, the
  paths they name.
- `docs/review/project-rules.md` (or wherever `reviewerAddendum` points):
  the review checks that are the project's own, numbered as items under the
  brief's check 2. Delete the project's old `docs/review/reviewer.md`,
  `docs/gates.md`, `scripts/review.js`, `scripts/ship.js`,
  `scripts/check-doc-paths.js` and their tests: `tooling/__tests__/` holds
  the suite now.
- `jest.config.js`: drop `scripts/` from the roots if nothing else is
  tested there.

- `scripts/lib/sourceFiles.js` and a typed face beside the tests, when the
  project's pins read it as text: the file under `scripts/` is the path a
  plain-node script knows the walk by (`require('../../vendor/UnderwayEngine/tooling/sourceFiles.js')`)
  and holds no walk of its own, and the face is the tests' import of it.
- `scripts/case_studies/`, when the project is going to film flows: a
  `harness.js` calling `createHarness` with its own routes, and a `README.md`
  that holds the values `skills/build-ux-flow.md` lists under "The project's
  values", and the **Review boards** section `skills/create-review-board.md`
  reads, and the **UX suggestions** section `skills/generate-ux-suggestions.md`
  reads. A project that runs panels adds the **UX panel sessions** section
  `skills/run-ux-panel.md` reads and `scripts/case_studies/panel/`: its
  `roster.json` (the header of `case_studies/roster.js` has the fields) and,
  for a deck in its own look, `theme.json` (`THEME` in
  `case_studies/build-panel-deck.js` is the shape). The project's
  `.gitignore` lists `ux-studies/` (the config's `caseStudies`), where what
  is filmed goes.

A project that copies the submodule guards into its README should point at
`npm run check:clone` instead.

## `underway.config.json`

Every field is optional; the defaults are in `config.js`.

| Field | Default | Meaning |
|---|---|---|
| `name` | `project` | The project's word, used in prose and messages |
| `reviewRecords` | `<name>-reviews` | The review records' directory under `.git/` |
| `submodule` | `vendor/UnderwayEngine` | Where the engine is vendored |
| `alwaysReview` | `[]` | Regex strings ADDED to the shared always-review list (`sharedAlwaysReview` in `config.js`: `web/store/`, the backend schema, the editor shell and session, the submodule pointer, `CLAUDE.md`, `.claude/`, `.github/`, `.githooks/`, `docs/review/`, the config itself, `jest.config.js`, `package.json`, the copy-source list and the reviewer addendum when configured). A project adds its kernel and its design document. |
| `copySources` | none | A JSON file naming repositories this one copied from: `[{ "name", "repo" (a sibling checkout), "commit" }]` (`gates.md` "Copies") |
| `reviewerAddendum` | none | A markdown file of the project's own review checks, spliced into `reviewer.md` under "Project rules" |
| `backendSchema` | `backend/src/validation.ts` | The wire schema a deployed backend shares with the app |
| `caseStudies` | `ux-studies` | The project's own folder for what the UX skills make, a folder to a skill: `/build-ux-flow`'s frames and writeups (`flows/`), `/create-review-board`'s boards (`boards/`), a UX panel's sessions (`panels/`) and `/generate-ux-suggestions`' drafts (`suggestions/`), relative to the repository root. It is working output, made again at will and never checked in: the project's `.gitignore` lists the folder, and the tools refuse one whose files git would take, the project's or another repository's (`case_studies/paths.js`, `refuseTracked`) |
| `docPaths.docs` | `["README.md", "CLAUDE.md"]` | The docs `check-doc-paths` reads: the codebase map and the design documents belong here |
| `docPaths.generated` | adds to `ios`, `dist`, `web-bundle`, `node_modules`, `.expo`, `expo-env.d.ts`, `ux-studies` | Names correct to write and absent from a clean checkout |
| `docPaths.prose` | `[]` | Regex strings for the project's words that look like paths and are not: its IndexedDB key prefix (`^myapp:`), its node-name tags (`^(seed\|plant):`) |
| `docPaths.extensions` | adds to the source extensions a bare name may carry | A project's own file types |

Sol's, for example:

```json
{
  "name": "sol",
  "alwaysReview": ["^web/sol/kernel/", "^web/sol/doc/", "^web/sol/scene/", "^web/sol/reveal/", "^docs/sol_architecture\\.md$"],
  "copySources": "scripts/copySources.json",
  "reviewerAddendum": "docs/review/project-rules.md",
  "docPaths": {
    "docs": ["README.md", "CLAUDE.md", "Sol.md", "docs/perf/release-TEMPLATE.md", "docs/sol_architecture.md"],
    "prose": ["^sol:", "^(seed|seedmark|plant|branch|stamp):"]
  }
}
```

## How a change to the process reaches the projects

A change here is an engine commit; each project takes it as a submodule
pointer bump, which its review always sees. The reviewer's brief is read
from the vendored copy at the pinned commit, so a change to the brief is
judged by the brief before it — the same pinning the per-project copy had
with `origin/main`. The tests (`tooling/__tests__/`) run with the engine's
`npm test`; they build scratch repositories with their own
`underway.config.json`, so nothing in them depends on any one project.
