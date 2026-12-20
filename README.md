# UnderwayEngine

The shared engine behind Underway's creative apps — extracted from [Facet/Tileodile](../Facet) (at commit `cfad1cd`), cleaned, and hardened as a standalone, tested library. Design rationale lives in UnderwayNotes (`notes/tech/`): stack architecture, engine options survey, extraction plan.

## Layout

| Package | Contents |
|---|---|
| `packages/engine` | The 2D creative core: grid/cell layers, composition scene ops, vector segments (lines/arcs, join/union/mask), color math, hit-testing, undo, versioned binary persistence, SVG/PNG export (a picture drawn into a canvas through one pooled, serialized load-decode-and-release pipeline, `src/imagePool.ts`, which an app's own measurements of a picture use too), WebGL compositor (`src/gl/`), tutorial engine, remote-content pipeline (`dynamicSamples/`) |
| `packages/shell` | The Expo/WKWebView survival kit: postMessage bridge + protocol, content-process termination recovery, resume-liveness watchdog, the app state and iOS's memory warning passed on to the page (`facet:appstate`, `facet:memorywarning`), local static server hook, share-sheet export and photo-library save (from bytes, or from a file the app keeps, copied without being read), and the one atomic write of base64 to a file (`src/bridge/base64File.ts`) |
| `packages/editor-ui` | Project-agnostic React Native editor chrome — top bar, scene outline, object properties (the Edit sheet's pages), undo/redo, grid, colour picker — rendered against a generic scene-graph adapter (`src/adapter.ts`). The adapter mirrors the few engine types it needs (a vector's subtype, a line style's glyph) so each app builds it from its own state, and the package reaches into the engine in two places: `perceivedLuma`, a pure leaf, and `@/engine/lineStyle` (`src/logic/lineStyle.ts`), for the glyph commands and their type that the Style page's pad draws from and the Size row's range. That second module is not a leaf: it brings `svgExport` and the SVG sources with it. A thing of an app's own kind (a simulation's bots) gets its pages the same way every engine object does, as **host pages** (`HostPagesModel`: declarative rows, or the host's own element at a declared height), its common-row buttons trimmed by `hiddenCommonActions`, and its outline rows drawn over the scene by `overlayRank`. Consumed by Sol, DrawBot and CozyJournal through the `@/editor-ui/*` path alias; excluded from this repo's typecheck (it compiles inside a consuming Expo project) and tested here by jest. |
| `packages/editor` | The shared web editor's engine-bound pieces, consumed file by file through the `@/editor/*` path alias (no entry point): the long-press radial menu, the tool sheet and popover, grid snap, the resize and rotate maths, the keyboard shortcuts; since stage 2 of `docs/shared-editor.md` the toolbar: its metadata and mode tables (`src/components/toolbarMeta.ts`), the shape glyphs, the under-toolbar mode capsule and the floating actions pill with their sizing; and since stage 3 the session and the camera: the pure session reducer and its entry builders (`src/editorSession.ts`), the camera maths, the canvas tap rules, the group hit, the transform gestures, the selection outline, the scene occlusion, the drawn pose, the paint and vector-erase brushes, the text caret, the slider-mode menu and the commit pipeline. Beside what was moved in, it holds pieces made for every app at once: the point handles of a line (`src/pointHandles.ts`, the layout of a polyline's handles at a zoom and the touch-sized hit test, and `src/pointHandleOverlay.ts`, which draws them into the canvas's layer slot by reference), the draft in flight (`src/draftInFlight.ts`: the stroke or shape being drawn, handed to a host through the canvas's `GestureHooks.previewDraft` each time the canvas previews it, and ended with one null), and the Offset page's half of a shell (`src/offsetRings.ts`, the rings off a shape's edge and their preview, over the engine's `src/pathOffset.ts`, and `src/useOffsetBar.ts`, the hook an app's shell calls for them), and the multi-selection's Shape sheet (`src/useShapeCombine.ts`, the hook a shell calls to offer Union, Subtract, Intersect and Exclude over closed shapes, with `src/components/ShapeCombineModal.tsx` and its table `src/components/shapeCombineMeta.ts`, over the engine's `src/outlineUnion.ts` and `src/compositionGeometricUnion.ts`). The STANDARD tools are its (`src/toolIds.ts`); a tool that is an app's own is registered as a `HostTool` (`src/hostTools.ts`, the first seam of the `EditorExtension` in `src/extension.ts`) and reaches the bar through the registry, and what an app's parallel document, its own selectable items and its own kinds of node need of the session is the second seam (`src/sessionHost.ts`, installed once by the app). Unlike editor-ui it imports the engine freely; what it never imports is an app. Excluded from this repo's typecheck (it compiles inside a consuming Expo project) and tested here by jest; the pins that need the icon font skip here and run in each app's suite. |
| `tooling/` | The shipping process every project shares — the independent review gate (`review.js`), the ship pass (`ship.js`), the doc-path check, the pre-push hook, the CI backstop, the `/uw-ship` skill text and the shared `CLAUDE.md` rules — and the `/build-ux-flow` capture, consumed through the submodule and parametrized by each project's `underway.config.json`. `tooling/README.md` says how a project is wired. |
| `shims/` | Type/test stand-ins for platform modules (`expo-*`, `react-native`, one app hook) so the engine typechecks and tests without an Expo host. Real seams are the long-term fix. |

## Commands

```sh
npm test            # jest — the suite extracted with the engine
npm run typecheck   # tsc --noEmit
npx tsc --noEmit -p apps/boolean-spike   # the spike, where polygon-clipping is installed
```

`npm run typecheck` reads nothing an app that vendors the engine does not
install, so it runs clean from an app's `vendor/UnderwayEngine` as well as
from a clone of this repo. `apps/boolean-spike` is outside it: its kernel
is `polygon-clipping`, which only this repo's own `npm install` brings, so
the spike has its own `tsconfig.json` and is checked from a clone of this
repo.

## Loopback ports

In release every app on `packages/shell` serves its web bundle from a
local server on `http://localhost:<port>`, and that origin keys everything
the page stores (IndexedDB, localStorage). The port is device-wide, so two
apps on one port can never both be up, and a shipped app cannot change its
port without stranding its installs' data — unless it also names the port
it is leaving, in which case the first start on the new port copies the
saved work across (`UnderwayStaticServerLegacyPort`; the copy is
`modules/static-server/web/originMigration.js`, run by
`StaticServerModule.swift`'s `adoptLegacyOrigin`). The copy runs as two
TOP-LEVEL pages in one hidden web view, the old origin's exporting to
native and the new origin's importing from it: WebKit keeps a cross-origin
frame's storage in a memory-only partition, so a copy made through an
iframe reports success and leaves the journal empty (seen 2026-10-29). A
port move is verified on a device, not only under jest. Every app names its own
port in `app.json` (`UnderwayStaticServerPort`), and a new app takes the
next free one here:

| Port | App | Note |
|---|---|---|
| 18730 | Tileodile (Facet) | The engine's default, kept for the app that shipped on it. Facet's own copy of the module also falls back to 18731–18732. |
| 18740 | Inklings (DrawBot) | |
| 18750 | Mmoment (CozyJournal) | Moved from 18730 (October 2026); legacy port 18730. |
| 18760 | Sol | Moved from 18730 (October 2026); legacy port 18730. |

## Boundaries & conventions

- **The engine ships no content.** Apps register bundled samples/tutorials via `registerBuiltInContent()` (`src/content.ts`) and serve the files themselves.
- **Platform access is injected.** Anything touching Expo/RN goes through an interface the app implements; `src/loadTile.ts` is the one remaining direct Expo import (jest maps it to its mock).
- `packages/shell/src/{app,components,server}` are Expo-host pieces excluded from this repo's typecheck — they compile inside a consuming Expo project. `apps/boolean-spike` is excluded too, and checked by its own `tsconfig.json` (Commands, above).
- A test that walks a tree (the packages' sources, read as text for a pattern that has one home, or every `.tile` fixture) walks it with `packages/engine/src/__tests__/sourceFiles.test-utils.ts`, and `sourceFiles.test.ts` beside it refuses a suite in the packages that writes a recursive walk of its own. The walk itself is `tooling/sourceFiles.js` — plain node, because a consuming app requires it from a script no test run loads (DrawBots' icon font generator, through its `metro.config.js`) and gives it a typed face of its own; the folders a walk leaves out are added there, once, for the engine and every app that vendors it.
- A composition suite builds its page from `packages/engine/src/__tests__/compositionPage.test-utils.ts` (a line, a text, an image, an upright group and the state around them), varying it by override, not by a copy of its own.
- A test of a picture drawn through the image pool, in the engine or in an app, fakes the browser's `<img>` with `packages/engine/src/__tests__/lazyImage.test-utils.ts`, which decodes lazily as WebKit's does.
- A test that runs a hook, in the engine or in an app, mocks `react` with `packages/editor-ui/src/__tests__/hookRunner.test-utils.ts` (`fakeReact`, driven by `runHook`: the hook rules as React documents them, with no renderer), adding only what its module reaches for beyond the hooks; `hookRunner.test.ts` beside it pins the runner's rules and refuses a suite in the packages that writes a fake React of its own.
- A suite that drags or compares a Border or Stroke page's model builds it with `packages/editor-ui/src/__tests__/borderModel.test-utils.ts` (`stroke`, in its `INK`), not with a builder of its own.
- Grid levels: layers/textures exist for L0–L4 only (`MAX_LAYER_LEVEL`); levels 5–6 are composition-editor snap levels.
- Consumers import via workspace/`file:` deps for now; no npm publishing until a second project actually consumes it.

## Provenance

Extracted verbatim from Facet, then audited in staged commits (dead exports → content cut → test dedup → naming/comment fixes → hardening). Facet remains untouched and still carries its own copy; repointing Facet's `@/engine/*` alias at this package is a deliberate future step.
