import type { CompositionState } from '@/engine/types';
import type { OutlineChip, OutlineObject } from '@/editor-ui/adapter';

// The OUTLINE seam of the EditorExtension (docs/shared-editor.md §4.1,
// "Scene outline rows"): what the shared scene outline
// (sceneOutlineModel.ts) needs of an app's own kinds of thing — the third
// seam, and the one stage 4 adds.
//
// Three apps, two shapes of need, each an optional member here:
//
//  · `nodes` — a SCENE node of the host's own kind reads differently in the
//    outline than its engine kind says: CozyJournal's rig figure is an svg
//    object but a MANNEQUIN in the outline (it wears the Rig tool's glyph,
//    not a closed path's), and the rig's hidden pose record is rendering
//    internals, a row a tap could rename or delete; and DrawBot's finished
//    trail is a line of the page that it inks over its instruction tiles,
//    so its row is shown among the overlays (`overRank`). A reader is resolved
//    ONCE per build, so a host that has to walk the page for its own kinds
//    (findRigs) walks it once rather than per row. It also says how a row
//    stands on the host's OWN row toggle (`toggled`) — DrawBot's Ignore, a
//    mark its document keeps of scene nodes and groups — read from the
//    host's document, which is why the reader is handed it.
//  · `overlays` — rows for things the host's DOCUMENT holds that draw over
//    the scene rather than in it: DrawBot's bots and its instruction tiles,
//    ranked by `OutlineObject.overlayRank` (above every scene row, nested
//    under the scene group they ride). They stand in the selection like any
//    other row, so a lit group swallows the ones riding it. A GROUP of
//    them alone (sessionHost.ts `HostGroup`) has no scene node, so its row
//    is the host's to give too: an overlay row of kind 'group', ranked
//    with the front-most row in it, which the rows in it name as their
//    `parentGroupId` — the tree nests them under it, the chevron folds it
//    and a selection that covers it lights it, as it does a scene group.
//
// The tag LABELS are not here: they are per-format or per-document DATA,
// not a rule, and ride as the `tagLabels` argument the shell already builds
// (§4.3, stage 4). What counts as a tag is the engine's own rule
// (`isTagName`), the same one `duplicateName` and `copyRunName` go by.
//
// Installed ONCE per app, at module scope, by the app's own extension
// module (`installOutlineHost`), beside the session host (sessionHost.ts)
// and for the same reason: the outline's builders are pure over a
// CompositionState and are called from several sites in each shell.

/** What the outline's row for one scene node is, beyond its kind. */
export interface OutlineNodeRow {
  /** The glyph the row wears instead of the kind's default, or undefined
   *  to keep it. */
  icon?: string;
  /** True for the host's own rendering internals — kept in the model (and
   *  so in `sceneOrder`) but not shown as a row, the way a frame's clip-rect
   *  boundary is. */
  chrome?: boolean;
}

/** One node as the reader below is asked about it. */
export interface OutlineNodeItem {
  readonly id: string;
  readonly name?: string;
  readonly content?: string;
}

/** The host's reading of the page's nodes, resolved once per build. */
export interface OutlineNodeReader {
  /** The glyph `item` wears, or undefined for the kind's own. */
  icon?(kind: string, item: OutlineNodeItem): string | undefined;
  /** Is `item`'s row the host's rendering internals? */
  chrome?(kind: string, item: OutlineNodeItem): boolean;
  /** The rank `item`'s row is shown at among the host's overlay rows
   *  (`OutlineObject.overRank`), for a scene node the host draws over
   *  them — DrawBot's finished trails, inked over its instruction tiles —
   *  or undefined for a row that stands where the paint order has it. A
   *  top-level node is lifted by it, and a top-level group of nothing
   *  but such nodes. */
  overRank?(kind: string, item: OutlineNodeItem): number | undefined;
  /** How `item`'s row stands on the host's own row toggle
   *  (`SceneOutlineModel.rowToggle`, `OutlineObject.toggled`): true on,
   *  false off, undefined for a row that has none. Asked of every leaf and
   *  of every group row (`kind` 'group'). DrawBot's Ignore: a line, a
   *  shape or a group its Inklings leave alone. */
  toggled?(kind: string, item: OutlineNodeItem): boolean | undefined;
  /** The small chip `item`'s row wears (`OutlineObject.chip`), or undefined
   *  for none. Asked of every leaf and of every group row (`kind`
   *  'group'), so a host that chips top-level rows alone looks the row's
   *  node up itself. */
  chip?(kind: string, item: OutlineNodeItem): OutlineChip | undefined;
}

/** What an app adds to the shared scene outline. */
export interface OutlineHost<TDoc = unknown> {
  /** The host's reading of this page's nodes, or null when it has none of
   *  its own kinds on it. Called once per `buildOutlineObjects`, with the
   *  host's document when the caller has one (what a `toggled` mark is
   *  read from). */
  nodes?(state: CompositionState, doc?: TDoc): OutlineNodeReader | null;
  /** The host's own rows — what its document holds that draws OVER the
   *  scene, and each group of those alone (kind 'group'). Each carries its
   *  own `overlayRank`, and `parentGroupId` where it is in a group: a
   *  scene group it rides, or a group row of the host's own. */
  overlays?(state: CompositionState, doc: TDoc | undefined): readonly OutlineObject[];
}

const NONE: OutlineHost = {};
let installed: OutlineHost = NONE;

/** Install the app's outline host (or, with null, none). Called once at
 *  module scope by the app's extension module; a test installs its own and
 *  clears it after. */
export function installOutlineHost<TDoc = unknown>(host: OutlineHost<TDoc> | null): void {
  installed = (host as OutlineHost | null) ?? NONE;
}

/** The installed host — every member optional. */
export function outlineHost<TDoc = unknown>(): OutlineHost<TDoc> {
  return installed as OutlineHost<TDoc>;
}

/** Tests only. */
export function clearOutlineHost(): void {
  installed = NONE;
}
