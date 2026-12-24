# Create a review board

This is the shared text of every project's `/create-review-board` skill; the
project's `.claude/skills/create-review-board/SKILL.md` is a stub that names
what to put on the board and points here. Run it only when the user asks.

A review board is the app's screens, as they are on current `main`, laid
out on a Design canvas (an artifact made from the account's Design type,
the kind a design pass makes) for the owner to review for consistency.
Each screen is an artboard: the screenshot at the size the screen was, and
beside it the words that were on it, as live text. On the canvas the owner
pins a comment anywhere on a screen, highlights a word to comment on it, or
double-clicks one and types it as they would have it. A board is a page per
area or group the request names, a row of frames per flow, under the
flow's title.

Three deliverables, every time:

1. **The frames**: the flows the request names, filmed again from current
   `main` by their committed `scripts/case_studies/flow-<flow>.js`, a new
   one written for any screen no flow films yet.
2. **The canvas**: built by `build-board.js` from
   `<boards>/<board>/board.json` into a scratch folder, and published from
   there.
3. **Claude's own read, logged**: the consistency problems the frames'
   words and pictures show, each logged where the project keeps its
   findings and pinned on the board as a note under its frame.

`<boards>` is `boards/` under the project's `caseStudies` folder, beside
`flows/` (`underway.config.json`; the folder is the project's own, and its
`.gitignore` lists it). `<tooling>` is
`vendor/UnderwayEngine/tooling`. `<flow skill>` is
`<tooling>/skills/build-ux-flow.md`: this skill films the way it does and
logs findings the way it does, and says here only what differs. Run every
command from the project's root.

The same rules hold as for a capture (`<flow skill>`, the paragraph after
its deliverables): nothing written to production but the findings, by the
project's own command; each new flow committed on `main`, staging only the
files it touched, never pushed by hand; no branch.

## The project's values

`scripts/case_studies/README.md` holds them, as for `<flow skill>` (its
"The project's values"). For a board it also has a **Review boards**
section: the boards made so far and the words its screens are held to (the
names an area goes by, the words never shown). If the README or
`scripts/case_studies/harness.js` is missing, stop and say the project is
not wired yet (`<tooling>/README.md`, "Wiring a project").

## 0. Before starting

Do `<flow skill>` §0. Also:

- Read the README's **Flows** and **Not yet filmed**, and list the
  `flow-*.js` scripts. Map the request onto them: which flows the board
  shows, and what it asks for that none films.
- If the request is too vague to say what goes on the board (which area,
  which device), ask once with AskUserQuestion. Otherwise decide and say
  what you decided in the report.

## 1. Plan the board

- **Slug**: kebab-case, from what is on it (`fractals`, `all-areas`,
  `new-inkling-devices`). If `<boards>/<slug>/board.json` already exists,
  this is a re-capture: see §6 first.
- **Pages**: one per area or group the request names, in the app's own
  order; one page for a board of one flow.
- **Flows**: every existing flow that films what the request names, and a
  new flow for each screen or step it asks for that none films. A board
  of "all the screens" is every area's making flow and its main screens
  (the home, the Sketchbook, each area's page and its sheets), on a phone
  unless the request names other devices. A flow of the request filmed on
  a phone, an iPad and a desktop is one flow per device or one that
  compares them (`<flow skill>` §2); put each device's row on the same page.
- **Frames**: every frame of a flow, unless one shows nothing a reviewer
  would comment on (a setup frame, two of the same screen); leave those out
  by naming the rest in `frames`. A canvas holds 500 frames; past about 150
  the board is slow to open, so split a bigger request into boards by page.

## 2. Film the frames

Build the web app as the README says, then run each flow on the board:

```
node scripts/case_studies/flow-<flow>.js
```

Every flow is filmed again, so the board shows current `main`. A flow that
stops because the app changed under it (a step it waits for is gone or
renamed) is brought up to date first: its steps, the shared helpers it
uses and its README entry, committed with the board. One the app itself
breaks (a crash, a refusal) is a stop, as `<flow skill>` §2 says. The harness
writes each frame's words beside it (`NN-<what>.words.json`, the harness's
`screenWords`); `build-board.js` refuses a frame without them, so a frame
filmed before the words were kept is filmed again too.

A new flow is written, filmed and looked at exactly as `<flow skill>` §2
says, and added to the README's **Flows** (`<flow skill>` §6). Its
`writeup.json` is optional here: where a flow has one, its steps give each
frame's title and caption on the board; where it has none, a frame is
titled from its filename, so name frames for what they show.

**Look at every frame** (`node <tooling>/case_studies/sheet.js`, as in
`<flow skill>` §2) before it goes on a board. Read some `.words.json` files
too: they must list what the frame shows. Words drawn on a `<canvas>` (an
editor's stage) are in the picture and not in the list; say so in the lede
when it matters.

## 3. Claude's own read

Go through the frames and their words as a reviewer of consistency would,
across the whole board, not one flow at a time:

- the same action named two ways ("Done" and "OK", "Delete" and "Remove");
- the same thing named two ways, or in two cases ("Sketchbook" and
  "sketchbook", a title in Title Case beside one in Sentence case);
- a word the README's **Review boards** says is never shown, or an area,
  a page or a thing called by another name than its own;
- a control that sits, looks or reads differently in two places that do
  the same thing (a Back on the left in one sheet and the right in another,
  two sizes of the same button);
- text cut off, run together or overlapping, and a label read aloud that
  says something other than what is on screen.

A finding is seen in a frame (or its words), never inferred from code, and
cites the frames. Tag, look for an existing report and write it as
`<flow skill>` §3 says. Log each still-open finding as `<flow skill>` §5
says, with the board in place of the flow: `Seen on the <slug> review board
(<D Month YYYY>), by /create-review-board.` Then give it a flag in
`board.json`, on the first frame it is seen in:

```json
{ "flow": "<flow>", "frame": "07-name-it.png", "text": "\"Done\" here, \"OK\" on the Trail step (frames 12 and 31) — report 35b55419" }
```

A flag is one or two sentences and its report's id; already-open reports
it cites are flagged the same way. Keep the flags few: what a person
would want pointed out, not every nit, since the owner is the reviewer.

## 4. Build the canvas

1. **Write `<boards>/<slug>/board.json`.** The field list is in the header
   of `<tooling>/case_studies/build-board.js`. `title` is "<What> review
   board"; `lede` says what is on it, on which devices, and ends "Captured
   from current main on <D Month YYYY>." Each flow's `title` is what a
   person does in it ("Make a Roll Inkling"), not its slug.
2. **Prepare the uploads**:
   `node <tooling>/case_studies/build-board.js <slug> --prepare --out <dir>`.
   It checks `board.json` against the frames, makes each frame a JPEG
   twice its screen's size in `<dir>/upload/`, and lists them. `<dir>` is
   where everything made from `board.json` goes, `<dir>/boards/<slug>` in
   this session's scratchpad: the upload and publish tools attach only
   files the session may read, which the case studies' folder may not be.
   Give every later call the same `--out`.
3. **Make the canvas.** A new board: read the Design type's instructions
   (the `guide` tool with intent `design` names the type; `describe_type`
   reads them), then `create_from_type` with that type's slug and the
   board's `title`, and put its URL in `board.json` as `artifact` and the
   time as `created` (an ISO time; the canvas's index keeps it). Follow
   the type's instructions for the shapes of its files, uploading,
   publishing and re-reading; this skill decides only what goes on it. The board is the app's own screens and is not
   designed: it installs no design system and asks no design questions,
   its few words of chrome are plain, and the report says so.
4. **Upload the frames** with `upload_asset`, at most 25 files a call, each
   named as `--prepare` named it. Write `<boards>/<slug>/assets.json`, each
   file's name to the `url` the call answered (`/_blob/<id>`), as it was
   given.
5. **Build**: `node <tooling>/case_studies/build-board.js <slug> --out <dir>`.
   It writes `<dir>/canvas/project/`: `Main.dc.html` (the cover:
   the title, the lede, what is on each page, how to comment), an artboard
   a frame named `<flow>--<frame>.dc.html`, and `canvas.json`, with the
   frames in rows under their flow's title and each flag an orange note
   under its frame.
6. **Publish** with `publish_files`: the canvas's slug and version as
   `base_version`, mode `patch`, one entry per file written, its `as`
   `project/<its name>` and its `path` the file; `canvas.json` in the last
   call when the files take more than one (256 to a call).
7. **Check it**: `list_files` on the canvas lists every artboard; open one
   artboard's file with `read_file` and see its `<img src>` is one of
   `assets.json`'s urls. Where this session can open the canvas in a
   browser, look at it once, a page at a time: each frame shows its
   screen, and no frame or note covers another.

## 5. Finish

- Add the board to the README's **Review boards** (its slug, what is on
  it, its frame count and its link) and any new flow to **Flows**.
- Run `npm test` and `npm run typecheck`. If you touched
  `vendor/UnderwayEngine`, also run jest inside it, and commit there first
  (`CLAUDE.shared.md`, "Submodule").
- Commit (one commit per board, new flows with it); do not push. The
  frames, `board.json` and the canvas's files are in a folder git ignores:
  say where they are; nothing of them is committed.
- Report to the user:
  - the canvas's link, and that comments go on it (pin one, or highlight
    a word), and a word retyped on it is a suggestion
  - the pages, flows and frame count
  - each finding with its report's id and the frame it is flagged on
  - new flows and harness changes
  - what you decided that the request left open

## 6. A board again

A re-capture (the same slug) films every flow again and rebuilds. Before
anything is published, read the canvas's comments (`read_all_comments`).

- **No comments, and no one has edited it**: republish to the same
  canvas. `build-board.js` keeps the canvas's first date; remove with
  `publish_files`' `remove` every `project/` file `list_files` shows that
  the new build did not write (a frame no longer on the board), and upload
  the new frames (new assets; the old ones stay until the owner deletes
  them).
- **Comments, or hand edits**: the canvas is the record of that review, so
  it is left as it is. Make a new canvas for the new board, with "<D Month
  YYYY>" at the end of its title; keep the old URL in `board.json` as
  `previous` (a list, newest last) and give the new one as `artifact`, with
  its own `created`. In
  the report, list the old canvas's open comments, each with its frame,
  and say which the new frames seem to have answered, as a reader would
  see it: answering or resolving a comment is the owner's.

Acting on what the owner wrote is not part of this skill: when they ask,
read the comments with `read_all_comments` and handle each as they say.
