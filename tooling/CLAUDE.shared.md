# Shared rules for every Underway project

These are the rules Sol, DrawBot, CozyJournal and every project after them
hold in common. A project's own `CLAUDE.md` imports this file with one
line — `@vendor/UnderwayEngine/tooling/CLAUDE.shared.md` — and adds its own
rules after it: its kernel's purity, its per-frame budget, the paths its
rules are about. Nothing here names a project file; the project's
`underway.config.json` (`vendor/UnderwayEngine/tooling/README.md`) is where
the shipping process learns the project's own paths and words.

## How agents work: plan once, then run to the end

Agents in these projects work autonomously. A task is planned once and then
carried through to a pushed, reviewed result without coming back to the
owner, except for the few things listed under "When to stop and ask" below.

**Plan once.** Before you change anything, read enough to understand the
task and write one plan: what will change, in which files, in what order,
how it will be tested, and which parts are independent. Then do all of it.
Do not stop between steps to ask whether to go on, to confirm a choice that
has a sensible default, or to show partial work for approval. Where the
task leaves a choice open, pick the option the code and these rules favour,
note it in your report, and keep going. Only re-plan when something you
find makes the plan wrong, and then re-plan once and carry on.

**Plan for parallelism.** Every plan cuts the work into packages that can
run at the same time, and runs them at the same time:

- **Split by file ownership.** Each package owns a disjoint set of files
  and edits nothing else. Files several packages need (shared configs,
  indexes, schemas, docs maps, the submodule pointer) belong to the
  integrator, which is you, the orchestrating session. Packages hand the
  integrator described edits, and the integrator applies them once the
  packages are done.
- **Contracts first.** Where packages meet (a type, a function signature,
  a data shape), fix the interface in the plan, or write it yourself,
  before you launch the packages that depend on it, so no package waits
  on another.
- **Launch the independent packages together**, as sub-agents started in
  one message, and do only the work that truly depends on their results
  in sequence after them.
- **Keep work inline when it is small.** A change of a few tool calls, or
  one whose files every step touches, is faster done by you than briefed.
  Parallelism is for work that is independent, not for splitting one edit
  into pieces.

**Spin up clean sub-agents where a fresh context is better:**

- for each independent package of the plan;
- for wide, read-heavy exploration (sweeping many files to answer one
  question), so you keep the conclusion, not the file dumps;
- for an independent check of your own work, such as a second opinion on
  a tricky change, a duplication sweep or a test-gap audit. Give it the
  code and the question, not your conclusion, so it is not anchored on it.

A sub-agent knows only its brief. Brief it as a peer: the goal, the files
it owns and may not go beyond, the contracts it must honour, what has
already been ruled out, the commands that must pass (`npm test`, `npm run
typecheck`, and any the project adds), the branch and worktree it works in,
and what its report must say. Tell it to commit its own files by name on
its branch and **never to push**; only the orchestrating session ships.
Read every report, merge the branches, apply the integrator's edits, run
the full checks yourself, and fix what the packages left red before you
ship.

**Parallel agents work in their own branches and worktrees.** Whenever
two or more agents change files at the same time on the same machine,
each one that writes gets its own local branch in its own `git worktree`,
so no agent's half-finished work, index or test run touches another's.
(A read-only sub-agent, one that only explores or reviews, needs neither.)

1. **Create one per package**, from the current `main`, outside the
   repository's directory: `git worktree add
   ../<repo>.worktrees/<package> -b wip/<package> main`. Where the harness
   offers worktree isolation for a sub-agent (Claude Code's Agent tool,
   `isolation: "worktree"`), use that instead; it does the same thing.
2. **Set the worktree up before work starts**: `git submodule update
   --init` and `npm install` inside it. A fresh worktree has neither the
   engine checked out nor `node_modules`.
3. **The engine is not edited in a worktree.** A change to the submodule
   is made in the main checkout, on the submodule's `main`, by the
   orchestrating session (see "Submodule" below), never by two agents at
   once. A package that needs one describes it in its report.
4. **Merge back in the main checkout, one branch at a time**: rebase the
   branch onto `main` (`git -C <worktree> rebase main`), then `git merge
   --ff-only wip/<package>` on `main`, so the history stays a line of
   commits the review reads as one range. Disjoint file ownership keeps
   conflicts rare; the orchestrating session resolves any that come up.
5. **Clean up everything when the work is done.** Every worktree and
   branch the task made is removed before the task ends, whether the task
   ships, stops for the owner or is abandoned:
   - a merged branch: `git worktree remove <path>`, then `git branch -d
     wip/<package>`;
   - a branch that will not be merged (a package dropped or superseded):
     record its tip SHA in your report so it can be recovered, then `git
     worktree remove --force <path>` and `git branch -D wip/<package>`;
   - worktrees the harness made count too: remove any it left behind;
   - then `git worktree prune`, and check that `git worktree list` shows
     no worktree the task made and `git branch --list 'wip/*'` shows no
     `wip/` branch. Do the same in the submodule (`git -C
     vendor/UnderwayEngine worktree list` and `branch`). Branches and
     worktrees that are not the task's are not yours: leave them.

   These branches are local only and never pushed. A worktree or `wip/`
   branch still standing when a task ends is a bug in that task, and the
   report says what was removed.

Ship runs on `main` in the main checkout, after every branch is merged and
cleaned up.
A single agent working alone, with no other agent writing at the same
time, works on `main` in the main checkout as usual.

**When to stop and ask.** Only when going on would be wrong or could not be
undone, and the answer is genuinely the owner's:

- an action that is destructive or outside the task: deleting or rewriting
  work that is not yours, force-pushing, rewriting pushed history;
- anything that touches production or costs money outside the review pass:
  a backend deploy (see "The server goes first"), a release, an external
  account;
- a requirement that is truly ambiguous, where the readings lead to
  materially different results and nothing in the code, the docs or these
  rules settles it;
- the ship pass's own stops (below and in the skill): uncommitted work that
  is not yours, a range holding someone else's commits, a failed push, the
  review round cap.

Everything else is decided, recorded in the report, and done.

## Github

Do not add Co-Authored-By or any author attribution lines to commit
messages. Work on the current branch (normally `main`) in this checkout.
Never create a branch, a `git worktree`, or a copy or clone of the
repository unless the user asks for one, with one exception: parallel
agents on the same machine each work in their own local branch and
worktree, made and cleaned up as "Parallel agents work in their own
branches and worktrees" above says.

**Every finished change is committed, and pushed only through the review
pass**: commit it on the current branch (one change per commit, staging
only the files it touched — never `git add -A`, never someone else's
uncommitted work). Never `git push` by hand. When the whole task is
committed and green, the orchestrating session runs the review pass itself,
the `/uw-ship` skill, which reviews and pushes it — see "Independent review
and shipping" below. Sub-agents commit and stop; they never ship.

## Submodule: vendor/UnderwayEngine

`vendor/UnderwayEngine` is a **git submodule** — a separate repo
(`github.com/lillithompson/UnderwayEngine`) pinned to one commit SHA by this
parent repo. The recurring breakage where "other computers can't merge" is
**always** the same root cause: the parent gets bumped to a submodule commit
that was **never pushed** to the submodule's remote. Another machine then
runs `git submodule update`, tries to fetch that SHA, it isn't on origin,
and the checkout fails hard.

**The one rule: a commit inside the submodule must be pushed to its remote
BEFORE the parent pointer is pushed. Never let a pushed parent reference a
submodule commit that isn't on `origin`.** (Nobody pushes either by hand;
the review pass pushes the submodule first — see below.)

**Stay on `main` in the submodule; never commit from a detached HEAD.** A
fresh clone or `git submodule update` leaves the submodule in *detached
HEAD*, and committing there puts the commit on no branch — impossible to
`git push` by name and trivial to lose. Before committing in the submodule,
run `git -C vendor/UnderwayEngine checkout main` and confirm `git -C
vendor/UnderwayEngine rev-parse --abbrev-ref HEAD` prints `main` (not
`HEAD`). Do the work on `main`; do **not** create local-only feature
branches in the submodule. If a branch is genuinely needed, `git push -u`
it immediately so it tracks a remote and can't be forgotten, and update
`.gitmodules`' `branch =` to match.

Correct order, every time you touch the submodule:

1. **Commit inside the submodule first.** `cd vendor/UnderwayEngine && git
   add <files> && git commit -m "..."`. The parent will show `modified:
   vendor/UnderwayEngine (untracked/modified content)` until this is done —
   that message means the submodule working tree is dirty; commit it
   there, do not `git add` it from the parent.
2. **Then commit the parent pointer.** `cd` back, `git add
   vendor/UnderwayEngine`, commit. Do not push either repository: the
   review pass (`/uw-ship`) pushes both, the submodule first (`git push
   --recurse-submodules=on-demand` pushes the submodule commits the pointer
   needs, and aborts the parent push if it can't). `ship` refuses a
   pointer whose submodule commit is not on the submodule's `main`, so a
   detached-HEAD commit is caught before anything moves.
3. **Verify after the review pass pushes**: inside the submodule, `git
   branch -r --contains HEAD` must list `origin/main`. If it lists nothing,
   the parent references an unpushed commit — stop and push the submodule.

Three per-clone git settings make this hard to get wrong, and they are not
committed, so every clone (and every `git worktree`, which is a fresh clone
for this purpose) has to set them: `push.recurseSubmodules on-demand`,
`submodule.recurse true`, `core.hooksPath .githooks`. `npm install` sets
the hooks path; `npm run check:clone` reports which are missing and prints
the commands. Never bump the parent pointer with `--no-recurse-submodules`
or by hand-editing the gitlink — that bypasses the safety check that
prevents this exact bug.

Because that config is per-clone and easy to skip, a committed CI backstop
(`.github/workflows/submodule-pointer-check.yml`) runs for everyone: it
fails the build if a pushed parent commit records a submodule SHA that
isn't reachable on the submodule's remote. A red run there means someone
pushed a parent bump without pushing the submodule — fix it by pushing the
submodule commit (see the job log for the exact command), not by editing
the workflow.

Line endings are LF in every clone (`.gitattributes`, `* text=auto
eol=lf`, in the project and in the engine): the test suites pin source
text with `"\n"`, and Git for Windows' default `core.autocrlf=true` checks
a repository out CRLF. A clone that was checked out CRLF before the
attributes landed is not rewritten by pulling them; `npm run check:clone`
says so and prints the one-time rewrite.

## Shared enums with the backend: the server goes first

A project that has a backend shares a wire format with something deployed
separately. Its request schemas (the file `underway.config.json` names as
`backendSchema`, `backend/src/validation.ts` by default) are `.strict()` zod
objects over zod enums, so a field or a value the deployed backend has
never heard of does not degrade — it refuses the **whole request** it
appears in, with `400 invalid_request`, and on screen that reads as a
generic "could not do that right now".

**The one rule: a new enum value must be LIVE on the backend before any
client build that can send it.** Add the value to the backend schema,
deploy the backend, verify it is live, and only then build or release the
app. A retirement goes the other way round and is safe in that order: take
the value out of the app, ship, then deploy the backend — a server that
still accepts a word nobody says any more breaks nothing. `npm run ship`
refuses a range that changes the schema until `--backend-live` says it is
deployed.

When a request fails with a generic notice, read the Lambda's refusal log
first — it names the field and the zod code, which is the whole diagnosis.

## Testing

Add tests for any substantive functionality.

When you make a change, run the test suite (`npm test`) and fix any
failures before finishing.

Where a test can go: `jest.config.js` roots the run at the project's web
and components trees (and `scripts/`, where the project tests its own
scripts) — `app/` and `backend/` are not in it (the backend has its own
suite, `npm run test:backend`). There is **no renderer**: `react-native`
resolves to a type-and-stub shim, so nothing can
mount a `View`. Logic that needs testing therefore belongs in a plain `.ts`
module (a screen's logic in a model module beside it), and facts about a
screen's structure are pinned by tests that read the source text.

## Independent review and shipping

Every unpushed commit is reviewed by a fresh agent with none of the
author's context before it can be pushed
(`vendor/UnderwayEngine/tooling/gates.md`). It blocks on duplication,
stale or missing doc updates and missing tests as well as bugs and the
project's own rules, so the sections around this one are what it checks.

**Agents ship their own work, through the review pass and nothing else.**
Every agent session runs an AUTONOMOUS PASS by default: no grant is needed.
When the task is done (every package committed, the integrator's edits
applied, `npm test` and `npm run typecheck` green), the orchestrating
session runs `/uw-ship` itself with `npm run ship -- --autonomous <sha>`
and takes the review's feedback without stopping, round by round, to a
push. Never `git push` by hand, and never from a sub-agent: one session
ships, once, at the end. The pre-push gate holds agents to this (it refuses
an unreviewed push from an agent's shell); the owner pushing by hand is
never stopped by it. Autonomy moves who presses the button, not what the
button checks:

- **Scope.** `<sha>` is the commit HEAD was on when your task began: note
  it before your first commit. Ship refuses the pass if the range holds
  anything older. The whole `origin/main..HEAD` range is what gets pushed,
  and an agent's commits carry the owner's name, so the boundary is the
  only checkable reading of "the work I did". A queue with someone else's
  commit in it goes to the owner: report it and stop.
- **The reviewer still decides.** Every round is a real review. `review.js
  accept` stays the owner's, from a terminal, and no autonomous pass may
  run it.
- **Three rounds, refused by the script** (`ROUND_CAP`), not by prose. A
  fourth round means the range needs a person: report every open finding
  word for word and stop.
- **A disputed finding is OVERRIDDEN on the record, never worked around.**
  Where the agent judges a blocking finding wrong it may run `review.js
  override <base>..<tip> <reason>` — which refuses unless a review actually
  ran and refused, so it can never be a way past a review that did not
  happen. It records the reason and every finding disputed, ship puts the
  same on the pushed commit's message (`Review: OVERRIDDEN by agent`), and
  the agent's report says so. An override is visible in `git log` forever;
  use it for a finding that is wrong, not a finding that is awkward.
- Everything else about the pass is unchanged: the same checks, the same
  refusals, `--no-verify` still never, `tooling/` still not edited to get a
  commit through.

**The review pass is the `/uw-ship` skill** (the project's
`.claude/skills/uw-ship/SKILL.md`, which follows
`vendor/UnderwayEngine/tooling/skills/ship.md`), run by the agent at the
end of its task, or by the owner whenever they ask.
It runs `npm run ship` (`vendor/UnderwayEngine/tooling/ship.js`): `npm
test`, `npm run typecheck`, `npm run check:doc-paths` (and `npm run
test:backend` when `backend/` changed), then ONE review of the whole
`origin/main..HEAD` range as a combined diff, then `git push
--recurse-submodules=on-demand`. The review's feedback is taken there:
blocking findings are fixed in new commits on top (message starting
`Review fixes:`, one line per finding), and the next round is briefed with
the earlier findings, at most three rounds. Before the push it appends a
review note to HEAD's message — the verdict, the suggestions not taken,
and the path of the full review in the record directory the config names.
Its exit codes and what to do about each are in the skill and in the
script.

Always:

- Never run `review.js accept`, never push with `--no-verify`, and never
  edit `vendor/UnderwayEngine/tooling/`, `docs/review/`,
  `underway.config.json` or `.githooks/` to get a commit through. Clearing
  a review is the owner's call. None of this is relaxed by an autonomous
  pass: `accept` is the owner's alone, and the agent's own disagreement
  has its own recorded path (`override`, above).
- If you think a finding is wrong, do not work around it: `review.js
  override` is your disagreement made auditable — the reason goes on the
  record and on the pushed commit, and your report says so. The finding is
  disputed in the open or it is fixed.

## Avoid duplicate and redundant code

These codebases have had a persistent problem with multiple copies of
similar functions drifting out of sync — within a project, and between the
projects, which share one engine and one editor. Before writing new logic,
and again before declaring a task complete, audit for duplication.

### Before writing new logic

1. **Grep first, write second.** Before adding a function, search the
   codebase for the behaviour you're about to implement — the project's
   trees and the engine's (`vendor/UnderwayEngine/packages/*/src/`, which
   already holds segment maths, hit tests, palette data, colour conversion
   and the shared editor chrome). Use the function name you'd write, key
   parameter names, and a few distinct keywords from the algorithm.
2. **Check sibling files.** If you're adding to `foo.ts`, list its
   directory and look for `foo*.ts`, `*Foo*.ts`, and anything semantically
   adjacent in the neighbouring trees. The naming conventions repeat across
   a project's layers.
3. **If you find a near-match, reuse or extend it.** Prefer adding a
   parameter, lifting shared logic into a helper, or extending the existing
   function over writing a parallel one. A new copy is almost never the
   right answer. Something every Underway app would want belongs in the
   engine, not in one app.

Before declaring done, sweep for duplication you may have introduced:

1. **Grep for any new function name** you added. If it appears in only one
   file, good. If it appears suggestively in multiple, verify they're not
   parallel implementations.
2. **Grep for the new logic's distinctive tokens** (a magic constant, a
   specific algorithm step). Multiple hits in different files often
   indicate an opportunity to consolidate.
3. **If you copy-pasted to start, finish by extracting the shared piece.**
   A copy-paste during exploration is fine; shipping the copy is not.

When you find existing duplication while working on something else, flag
it to the user — don't silently consolidate unrelated code as part of an
unrelated change, but do call it out so it can be cleaned up deliberately.
