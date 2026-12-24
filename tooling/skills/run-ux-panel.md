# Run a UX panel

The shared text of the `/run-ux-panel` skill: the project's
`.claude/skills/run-ux-panel/SKILL.md` is a stub that points here. A panel
of simulated people, each an agent playing one person from the project's
roster, uses the app's web build for the first time, a session apiece.
Other agents read what happened to each, and the run ends in a slide deck.
A run ends with:

1. **The sessions**: `<panels>/<run>/<person>/`, each person's record
   (`session.json`), every step's frame and the picture they were shown.
2. **The findings**: `<panels>/<run>/findings.json`, checked against the
   records: every person, step and quote in it is in a session, word for
   word.
3. **The deck**: a Slides artifact built from the findings, with the
   people on it, for the owner to read.
4. **The suggestions**: what the app should change, drafted from the deck
   by `/generate-ux-suggestions` and filed as that skill files them, a
   report apiece.

A quick panel of four takes about half an hour and more than a million
tokens, and a larger one grows with its people. Say so before a deep run.

`<panels>` is `panels/` under the project's `caseStudies` folder
(`underway.config.json`): a folder of the project's own that its
`.gitignore` lists. `<tooling>` is `vendor/UnderwayEngine/tooling`. Run
every command from the project's root.

What holds the whole run:

- **A person is a record, and the session holds them to it.** Their
  screen, whether they skim and how many actions they last are the
  session's own options (`<tooling>/case_studies/panel.js`), set from the
  roster, not only said in a brief.
- **Every agent is fresh and knows only its brief.** A person's agent
  knows who it is, what it came for and its commands, and nothing of the
  app. The agent that reads a session was not in it. The agent that writes
  the findings read no code. None is a fork of this session, and you add
  nothing to a brief: not what you know of the app, not what you expect
  the panel to find.
- **You do not coach.** While a person's agent works you send it nothing.
  A person who is lost is the finding.
- **The panel's own agents file nothing.** No person, reader or writer
  sends anything to where the project logs findings, and none writes a
  doc. What a run files is its last step's: `/generate-ux-suggestions`,
  run on the finished deck (§6), whose own fresh agent is given the deck
  and nothing of how it was made.
- **Nothing reaches production.** The sessions run on the capture harness
  (`<tooling>/skills/build-ux-flow.md`), which refuses every host the
  project has not routed.

This skill changes no tracked file, so it ends with nothing to commit.

## The project's values

`scripts/case_studies/README.md` holds what differs between projects, under
**UX panel sessions**, with the flow skill's **Web build** and **Not
filmable**. If the section or `scripts/case_studies/panel/roster.json` is
missing, stop and say the project is not wired for a panel yet. It says:

- **The roster**: who the app is for, the groups a panel is drawn from and
  which of them are written new for each run
  (`scripts/case_studies/panel/roster.json`; its fields are in the header
  of `<tooling>/case_studies/roster.js`).
- **New people**: what a person written for one run should be like, a
  group at a time.
- **Not testable**: what a browser cannot show, which the deck must not
  claim.
- **The deck's look**: `scripts/case_studies/panel/theme.json`, and the
  design system to install in the deck, if the project has one.

## 0. Before starting

- **What was asked.** A goal in a person's own terms ("make a robot of
  your own and watch it draw"), or an open-ended run, where nobody is
  asked anything. If the user gave neither, ask which and stop. The size
  is `quick` (4 people), `standard` (7, when none is given) or `deep`
  (12), or a number. The most findings is 8 unless the user gave one.
  Say the goal as the user did: do not add how.
- **The web build is fresh.** Export it with the README's **Web build**
  command. A panel that uses last week's build reports last week's app.
- **The harness can run.** `npm i --no-save playwright-core`, once in a
  clone: the sessions and the deck's `--fit` both drive Chrome with it
  (`<tooling>/skills/build-ux-flow.md`, §2).
- **The run's name.** `<run>` is `<YYYY-MM-DD>-<slug>`, the slug from the
  goal (`2026-12-24-make-a-robot`) or `open-look`. If the folder is
  there, add `-2`.
- **Suggestions.** The run goes on from its deck to suggestions (§6)
  without asking, unless the user said otherwise: `no suggestions` ends
  it at the deck, and `drafts only` is passed on to that skill. Unless
  one of those was said, check now that findings can be filed, as
  `<tooling>/skills/generate-ux-suggestions.md` §0 does: a run should not
  reach its end to find the project's credentials missing.

## 1. Seat the panel

1. `node <tooling>/case_studies/roster.js plan <run> --size <size>
   [--goal "<goal>"]`. It draws the run's people from the roster, a group
   at a time by the roster's shares, and prints them, with a line for each
   seat that has nobody: `to write: 1 new wildcard`.
2. **Write the new people.** For each such seat write one person's record
   to a file in your scratchpad, as the README's **New people** says for
   that group, with every field a roster person has. Make them unlike
   anyone seated and unlike each other: another age, another reason to be
   here, another way with a screen. A person the user asked for by
   description takes one of these seats. Then
   `node <tooling>/case_studies/roster.js add <run> <file>` for each.
3. `node <tooling>/case_studies/roster.js brief <run>`. It writes every
   person's brief to `<panels>/<run>/briefs/<id>.txt` and prints, for
   each, the command that opens their session.

## 2. Run the sessions

For each person, at most four at once:

1. **Open their session** with the command `brief` printed. It answers
   `A session is open`. A session that will not open is the build or the
   harness: fix that, never the person.
2. **Start their agent**: a fresh general-purpose sub-agent, not a fork,
   no worktree, with this prompt and nothing more:

   ```text
   Your whole brief is in the file <the brief's absolute path>. Read it first, in full, and do exactly what it says.
   ```

3. **When it returns**, read `<panels>/<run>/<id>/session.json`: `result`
   is `done` or `gave-up`. An agent that stopped without ending is sent
   one message, to end its session as its brief says; if it does not,
   close it with `node <tooling>/case_studies/panel.js <dir> stop` and
   say so in the report. Never open a second session for the same person
   to get a better one.

## 3. Read each session

1. `node <tooling>/case_studies/panel-findings.js digest <run>`. It writes
   each session out as `<panels>/<run>/<id>/digest.md`, a step a line, and
   names anyone whose session is missing, open, or ended without its
   answers.
2. **Start a reader for each session**, all at once: a fresh
   general-purpose sub-agent, not a fork, with this brief, its two blanks
   filled (`<digest>` the digest's absolute path, `<folder>` the
   session's):

   ```text
   You are a UX researcher reading the record of one person's first time
   with an app. You were not in the room. Write down what happened to
   them, each thing tied to the steps that show it. You are not fixing the
   app and you suggest nothing.

   THE RECORD: <digest>
   A step is what they did, what was really under their finger and
   whether the screen changed; then the picture they were looking at,
   what they said and expected BEFORE they touched it, and the picture
   of what they then saw. The pictures are in <folder>. Open the pictures
   around anything you write down, and look at them.

   Read nothing else: not the app's code or documents, not another
   person's record, nothing else in the repository.

   Write <folder>observations.json: a JSON list, the most telling first:

     { "steps": [3, 4], "kind": "slowed", "what": "…", "quote": "…" }

   steps  the steps that show it, by number; "end" is what they said as
          they stopped.
   kind   blocked: they could not go on, or took the app for broken.
          slowed: they got there by guessing, going back, or not
          understanding. annoyed: it worked and they did not like it.
          liked: it pleased them.
   what   one or two sentences: what they expected and what the screen
          did. Call things what the screen calls them. Where the record
          says what was under their finger and they took it for something
          else, say both.
   quote  their own words from one of those steps, copied exactly, when
          the words tell it. Leave it out otherwise.

   Look for: an expectation that turned out wrong; a step after which the
   screen did not change; a word they did not know; a thing done twice; a
   passage skimmed past and then missed; a wait; and what they said they
   enjoyed. One thing to an observation, between 5 and 15 of them. Write
   what happened, not what should change.

   Your last message says how many you wrote. Nothing else is wanted.
   ```

3. `node <tooling>/case_studies/panel-findings.js check <run>`. It holds
   every observation's steps and quote to the session. Send what it names
   back to the same reader, once.

## 4. Write the findings

1. **Start one writer**: a fresh general-purpose sub-agent, not a fork,
   with this brief, its blanks filled (`<run folder>` absolute, `<N>` the
   most findings):

   ```text
   You are writing up a UX panel. Several people each used an app for the
   first time, and a researcher noted what happened to each. Bring the
   notes together into findings a product owner can act on. You say what
   happened and to whom. You suggest no fixes.

   READ, in <run folder>:
     panel.json                 who was on the panel and what was asked
     <id>/observations.json     what the researcher noted of each person
     <id>/digest.md             each person's record, a step a line
     <id>/views/                the pictures each person was shown
   Read nothing else: not the app's code or documents, nothing else in the
   repository.

   Write <run folder>findings.json:

     {
       "title": "what the panel was about, as a deck's title",
       "lede": "one or two sentences: who did what",
       "takeaways": [{ "title": "…", "text": "…" }, 3 of them],
       "findings": [{
         "title": "what happened, as a sentence a person would say",
         "kind": "blocked | slowed | annoyed | liked",
         "what": "what they expected, what the screen did, and how it went",
         "people": ["<id>", …],
         "evidence": [{ "person": "<id>", "step": 12, "quote": "…", "shot": true }]
       }],
       "limits": ["optional: a sentence on what this run cannot say"]
     }

   - A finding is ONE thing that happened, to one person or to several.
     The same thing met by three people is one finding with three people.
   - Order them by how many people met it and how badly: blocked before
     slowed before annoyed. What people liked goes last, as findings of
     kind liked; if anyone liked anything, keep at least one.
   - At most <N> findings in all. Leave out what one person met once and
     shrugged at.
   - Every person a finding names has evidence of their own: the step, and
     their words there when the words tell it. A quote is copied exactly
     from that person's record at that step ("end" for what they said as
     they stopped), 150 characters at most. Never tidy a quote.
   - "shot": true on at most two pieces of evidence a finding. It shows
     the picture that person was looking at as they said it: the step's
     "looking at" in their record, and at "end" the last one they saw.
     Open that picture and look before you choose it.
   - Lengths: a title 64 characters at most, "what" 360, the lede 220, a
     takeaway's title 60 and its text 230, the limits 320 together.
   - The three takeaways are what to remember if nothing else is read.
   - Call things what the screen calls them, in plain words. No fixes.

   Your last message says how many findings you wrote. Nothing else is
   wanted.
   ```

2. `node <tooling>/case_studies/panel-findings.js check <run> --max <N>`.
   It refuses a person, a step or a quote that is not in the records, and
   a text too long for its slide. Send what it names back to the same
   writer, once; a finding still wrong after that is taken out, and your
   report says which.
3. **Look yourself.** Open each finding's pictures (each `shot` step's
   "looking at" in the digest): the screen shows what the finding says. Read the
   takeaways against the findings: each follows from one. A finding that
   claims what the README's **Not testable** lists is taken out.

## 5. Build the deck

`<dir>` below is a folder in this session's scratchpad, the same in every
call: the publishing tools attach only files the session may read.

1. `node <tooling>/case_studies/build-panel-deck.js <run> --fit --out
   <dir>`. It draws every slide in Chrome, keeps a picture of each in
   `<dir>/fit/`, and refuses a slide whose words or pictures run past its
   margins. A slide that does not fit is a finding too long for it:
   shorten its `what` or take a `shot` off it in `findings.json`
   yourself, check the run again (§4.2), and draw them again. Then open
   three of the pictures and look: the cover, a finding with screens, the
   results.
2. `node <tooling>/case_studies/build-panel-deck.js <run> --prepare --out
   <dir>`. It copies the screens the findings show to `<dir>/upload/` and
   lists them.
3. **Make the deck.** Read the Slides type's instructions (the `guide`
   tool with intent `slides` names the type; `describe_type` reads them),
   then `create_from_type` with that type's slug and the findings'
   `title`. Follow the type's instructions for uploading, publishing and
   installing a design system; this skill decides only what is on the
   slides.
4. **Upload the screens** with `upload_asset`, each named as `--prepare`
   named it, and write `<panels>/<run>/assets.json`: each file's name to
   the `url` the call answered (`/_blob/<id>`).
5. **Read what the deck holds now** (`list_files`). Its page, once open,
   saves a `project/deck.json` and a starter slide: where there is one,
   read it and save it as `<dir>/live-deck.json`. Then
   `node <tooling>/case_studies/build-panel-deck.js <run> --out <dir>
   [--deck <dir>/live-deck.json]`. It writes `<dir>/deck/project/` in the
   shape the type asks of that deck, the starter slide's id kept as the
   cover's, and lists the files in the order to publish.
6. **Publish** with `publish_files`: the deck's slug, its live version as
   `base_version`, mode `patch`; the first three files listed in one
   call, the other slides after. A publish refused because the page saved
   meanwhile names the live version: do step 5 again and publish on that.
   Then install the design system the README names, if it names one, as
   the type's instructions say.

## 6. Suggestions

Unless the user asked for none, run `/generate-ux-suggestions` on the deck
now, without stopping to ask: follow
`<tooling>/skills/generate-ux-suggestions.md` from its §0, the
presentation being the deck's link, the most suggestions that skill's own
unless the user gave a number, and drafts only if the user said so.

That skill's rules hold here in full, and one matters more here than
anywhere: its agent is told nothing of this run. Its brief is that
skill's §2 with the blanks its §1 lists and nothing added: the deck's
link, and no word of the roster, the people's briefs, the sessions, the
readers or `findings.json`. When you check its drafts (that skill's §3)
you hold each to what its slides say, not to what you saw in a session.
A suggestion is filed untriaged, and marking one ready stays the
owner's.

## 7. Report

- the deck's link;
- who sat: each person in a line, and which were written new;
- the three takeaways, and each finding in a line with how many met it;
- anything left out in §4, a session that was stopped, and what could not
  be tested;
- the suggestions, as that skill's §5 reports them: each one's first
  line, its evidence's grade and its report's id; or that the run ended
  at the deck, or at drafts, because the user asked;
- where the sessions are, and that nothing was committed.
