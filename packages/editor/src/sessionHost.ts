import type { CompositionState, CompUndoEntry, PaintStrokeDraft, RGBColor } from '@/engine/types';
import type { SceneNode } from '@/engine/sceneGraph';
import type { Mat2D } from '@/engine/sceneTransform';
import type { CellBbox } from './resizeMath';
import type { SessionEntry } from './editorSession';
import type { ColorScope } from './paintBrush';
import type { SceneOcclusion } from './sceneOcclusion';

// The SESSION seam of the EditorExtension (docs/shared-editor.md §4.1,
// "Commit pipeline wrapper"): what an app's parallel document and its own
// kinds of thing need of the shared session — the second seam after the
// host-tool registry (hostTools.ts), and the one stage 3 adds.
//
// Three apps, three shapes of need, each an optional member here:
//
//  · `ops` — a PARALLEL DOCUMENT beside the composition, moved by the same
//    undo step. Sol's document of cards, strains and seeds rides as
//    `SolOp[]` applied after the engine ops and reverted with them; DrawBot's
//    sim document (arena, bots, tiles) rides as a {before, after} swap. The
//    session keeps `hostDoc` and two stacks index-aligned with the engine's
//    (editorSession.ts: `hostUndoStack[i]` belongs to `undoStack[i]`), and
//    an entry may carry host ops alone.
//  · `items` — things the host's document holds that stand in the SELECTION
//    beside scene nodes and move with them: DrawBot's bots and instruction
//    tiles, which the marquee catches, a group carries, and every multi
//    edit (drag, turn, resize, mirror, align, layout, duplicate, delete,
//    lock, group) moves through this adapter — the document never learns
//    what a bot is.
//  · `nodes` — rules the host adds about SCENE nodes of its own: a node whose
//    colour is not on the object (CozyJournal's rig, whose colours live on a
//    hidden record), a node a duplicate has to bring a companion along for
//    (the rig's pose record), a node held to uniform scale (the rig, the
//    day's seeded squiggle), and the Color and PUSH brushes' passes over
//    such nodes — a node whose geometry is a bake of something else is
//    coloured and deformed through what it was baked from.
//    What the OUTLINE makes of such a node is a seam of its own
//    (outlineHost.ts, stage 4).
//
// Installed ONCE per app, at module scope, by the app's own extension
// module (`installSessionHost`), the way DrawBot's commit wrapper installs
// itself on commitPipeline.ts and the glyph-ink probe on paintBrush.ts: the
// pure builders below take a CompositionState, not a session, and are
// called from dozens of sites in each shell; threading the host through
// every one of them would be the churn without the seam. A session-level
// function reads `hostDoc` off the session it is handed; a state-level
// builder that moves host items takes the document as a trailing argument
// (`hostDoc?`), exactly where DrawBot's builders took `sim?`.

/** How a parallel document is moved by an undo step. `TDoc` is the
 *  document (immutable: every change is a new object), `TOps` the record
 *  one entry carries of it. */
export interface HostOps<TDoc, TOps> {
  /** The document after `ops` (commit, redo). */
  apply(doc: TDoc, ops: TOps): TDoc;
  /** …and before them (undo). */
  revert(doc: TDoc, ops: TOps): TDoc;
  /** Two records made over one document, each of something else in it, as
   *  the one record a step carries: a press that writes several of the
   *  host's nodes at once (`HostColorTarget.apply` over a selection). Left
   *  out by a host none of whose nodes answers with host ops. */
  join?(a: TOps, b: TOps): TOps;
}

/** One selectable thing the host's document holds — what the session needs
 *  to know of a bot or a tile: its id (spelled so `isHostId` can tell it
 *  from a scene node's), the scene group it rides or the group of host
 *  items it is in ({@link HostGroup}), and its own lock. */
export interface HostItem {
  readonly id: string;
  readonly groupId?: string;
  readonly locked?: boolean;
}

/**
 * A GROUP of the host's items alone — one no scene node stands for, since
 * the engine keeps a scene group only while a scene node is in it (it is
 * pruned by the delete that empties it, and by every save and load). It
 * lives in the host's document, and groups as a scene group does: it has
 * a name, it locks, and it nests — in another of its kind, or in the
 * scene group its `parentGroupId` names, which then carries everything in
 * it. An item's `groupId` may name one that has no record (a document
 * written before the records): it is a group all the same, unnamed and at
 * the top level.
 */
export interface HostGroup {
  readonly id: string;
  /** What the outline calls it; absent, the host's default ("Group"). */
  readonly name?: string;
  /** The group it sits in — one of the host's own, or a scene group. */
  readonly parentGroupId?: string;
  /** Its own lock, which everything in it inherits, as a scene group's
   *  members inherit its. */
  readonly locked?: boolean;
}

/**
 * The host's items as the selection and the multi builders need them.
 * Every method is pure over `doc`; a change returns a new document, and
 * `change(before, after)` is the host op the entry then carries.
 */
export interface HostItems<TDoc, TOps> {
  /** Is `id` one of the host's, by its spelling alone (DrawBot's `bot_…`
   *  and `tile_…`)? Asked before the document is, so it answers for an id
   *  the document no longer holds too. */
  isHostId(id: string): boolean;
  /** The item `id` names in `doc`, or null. */
  itemById(doc: TDoc, id: string): HostItem | null;
  /** Every item, in the order they DRAW — over the scene, back to front
   *  (DrawBot's tiles are the floor, its bots walk on them). `selectMany`
   *  orders a mixed selection scene first, then these. */
  items(doc: TDoc): readonly HostItem[];
  /** The world box the item occupies (a bot's square, a tile's cell). */
  box(doc: TDoc, id: string): CellBbox | null;
  /** A selection that lives in the document but is not an item — a
   *  sentinel id the shell selects to open a sheet (DrawBot's arena, its
   *  Fields page). Kept across commits while it answers true. */
  selectionLive?(doc: TDoc, id: string): boolean;
  /** The items in `ids` carried through `m` (a drag, a turn, a mirror). */
  through(doc: TDoc, ids: ReadonlySet<string>, m: Mat2D): TDoc;
  remove(doc: TDoc, ids: ReadonlySet<string>): TDoc;
  setGroup(doc: TDoc, ids: ReadonlySet<string>, groupId: string | undefined): TDoc;
  /** The records of the host's own groups ({@link HostGroup}): what a
   *  group of items alone is called, what it sits in and whether it is
   *  locked. A host without them keeps its groups flat and unnamed. */
  groups?(doc: TDoc): readonly HostGroup[];
  /** `doc` with those records replaced by `groups` (the same document
   *  back when nothing changed). */
  setGroups?(doc: TDoc, groups: readonly HostGroup[]): TDoc;
  setLocked(doc: TDoc, ids: ReadonlySet<string>, locked: boolean): TDoc;
  /** Copies of `ids` offset by the scene's duplicate step (the host may
   *  round it up to its own grid), each joining the group `groupCopyOf`
   *  names for its original's group — the scene's copy of a scene group
   *  it rides, or a fresh id for a group of host items alone. */
  duplicate(
    doc: TDoc, ids: readonly string[], offset: number,
    groupCopyOf: (groupId: string | undefined) => string | undefined,
  ): { doc: TDoc; ids: string[] };
  /** The host op recording a document change, for `SessionEntry.hostOps`. */
  change(before: TDoc, after: TDoc): TOps;
  /** The Color brush's pass over the host's ITEMS — things of its own
   *  document, which no scene node stands for (DrawBot's Inklings, whose
   *  pen the brush recolours) — or null when the document has none to
   *  paint. Resolved at the press, as the nodes' pass is
   *  (`HostNodeRules.paintTargets`); what it changes is committed on the
   *  stroke's step through `HostPaintTargets.commitHost`. */
  paintTargets?(doc: TDoc, scope: ColorScope): HostPaintTargets | null;
}

/** A node whose colour the host keeps off the object (CozyJournal's rig:
 *  the silhouette on the page is a bake the live sketch draws over, so the
 *  colour goes on its record). The picker's dispatch, its seed and the
 *  Color brush's commit route through this instead of the object. */
export interface HostColorTarget {
  /** The entry that writes `color` under the Color tool's aim, or null when
   *  the aim has nothing to write there (Patterns on a figure) or nothing
   *  changes. Carries no alpha: the host decides what is opaque. */
  apply(scope: ColorScope, color: RGBColor): SessionEntry | null;
  /** The colour it wears under `scope` — where a picker opened on it
   *  starts. */
  current(scope: ColorScope): RGBColor;
}

/**
 * The Color brush's pass over the host's nodes for one stroke, resolved at
 * the press (the scene cannot change mid-stroke). The svg pass skips `ids`
 * — their colour is not on the object — and this pass answers for them.
 */
export interface HostPaintTargets {
  /** Every node whose colour this pass owns, whatever the aim. */
  readonly ids: ReadonlySet<string>;
  /** Has a Color pass aimed at `scope` anything to write on node `id`? */
  reaches(id: string, scope: ColorScope): boolean;
  /** One dab: blend the brush colour into the nodes it lands on. True when
   *  anything changed. `filterIds` is the selection's filter (null for
   *  none), `skipIds` what every pass skips, `occlusion` the scene's
   *  weight at the dab. */
  stamp(
    draft: PaintStrokeDraft, cellX: number, cellY: number, radiusCells: number,
    filterIds: ReadonlySet<string> | null, skipIds: ReadonlySet<string>, occlusion: SceneOcclusion | null,
  ): boolean;
  /** The ops committing what the stroke changed, built over `state` (the
   *  state the stroke's other ops have brought the page to; the host applies
   *  its own ops in turn when one builds on another). Empty when nothing
   *  changed. */
  commit(state: CompositionState): CompUndoEntry;
  /** The HOST op committing what the stroke changed in the host's own
   *  document (`SessionEntry.hostOps`): for a pass over its items
   *  (`HostItems.paintTargets`), whose colour is in no scene op, and for
   *  one over nodes whose colour that document keeps. Asked after `commit`.
   *  Null when nothing changed; absent for a pass whose writes are all
   *  scene ops. */
  commitHost?(): unknown;
  /** Show the host's nodes as the release would leave them, after a dab.
   *  The canvas's own preview is an overlay laid over the object, which a
   *  node whose colour is not ON the object has nothing to lay it over: a
   *  rig is simply told what colour it is now, through the live channel
   *  its layer offers, the way a joint drag tells it what pose it is in.
   *  Absent for a host that needs no live picture. */
  preview?(): void;
  /** …and back to the committed page, for a stroke that is abandoned or
   *  that changed nothing. A stroke that DOES commit needs none of this —
   *  the records move and the host's layer re-pushes from them. */
  restore?(): void;
}

/**
 * The PUSH brush's pass over the host's own kinds of thing for one stroke,
 * resolved at the press. Push is the one brush that lays no colour: what
 * is under the disc MOVES with it, and each kind takes that the only way
 * its own geometry can — raster texels smear, vector points are carried,
 * and a node whose geometry is a BAKE of something else pushes the
 * something else (CozyJournal's rig re-poses its joints).
 */
export interface HostPushTargets {
  /** Every node this pass owns, which the VECTOR pass then skips — all of
   *  them, whether the brush may reach them or not: their geometry is a
   *  bake, and warping it would leave the bake and the thing it was baked
   *  from describing different shapes. */
  readonly ids: ReadonlySet<string>;
  /** One dab: what is under the disc at (`cellX`, `cellY`) takes the
   *  travel (`dxCells`, `dyCells`) scaled by its own distance from the
   *  centre and by `strength`. True when anything moved. */
  push(
    cellX: number, cellY: number, radiusCells: number,
    dxCells: number, dyCells: number, strength: number,
  ): boolean;
  /** Show what the dabs have reached, through the host's own live channel
   *  — the canvas's vector preview is an overlay path, and a bake has none
   *  to lay one over. */
  preview(): void;
  /** …and the COMMITTED picture back, for a stroke that is abandoned or
   *  that moved nothing. */
  restore(state: CompositionState): void;
  /** Did the stroke move anything of the host's? */
  changed(): boolean;
  /** The ops committing what moved, built over `state` — the state the
   *  parts before this one leave behind, because `replaceScene` snapshots
   *  every collection. Empty when nothing moved. */
  commit(state: CompositionState): CompUndoEntry;
}

/** Rules the host adds about scene nodes of its own kind. */
export interface HostNodeRules {
  /** Ops a duplicate brings along for the copied leaves: `copies` pairs each
   *  original with its copy's id, by kind. CozyJournal places a copy of the
   *  rig's hidden pose record for each copied figure, so a copy of a rig is
   *  a rig however it was made. */
  duplicateCompanions?(
    state: CompositionState,
    copies: ReadonlyArray<{ readonly kind: string; readonly fromId: string; readonly toId: string }>,
  ): CompUndoEntry;
  /** A node held to uniform scale by the host's rule (a rig's silhouette, a
   *  game's given shape). The standard rules — a pattern's tile, a word
   *  sticker — are the session's own. */
  holdsAspect?(state: CompositionState, nodeId: string): boolean;
  /**
   * A locked node whose lock protects it from being edited, and does not pin
   * it to the page: it stands for its group, and rides it. The standard rule
   * keeps a group with a locked member from moving as one, so that the
   * member stays put; a group whose only locked members are these moves
   * whole, theirs with it (transformGestures.selectionRoots), and so has the
   * corner handles a group of unlocked things has
   * (editorSession.canResizeMultiSelection) and turns by two fingers and by
   * the Rotate slider as one does (editorSession.canTurnUnit). Never moved on
   * its own account: alone in a selection it is as locked as any.
   */
  ridesGroup?(node: SceneNode): boolean;
  /**
   * A node the host grows or shrinks BY BEING DRAGGED, as a factor about
   * its own centre: `1` for no change, which is every node of every other
   * kind. CozyJournal's word sticker is the case — carried into a
   * template's mask it takes the size that mask's coverage asks for, so
   * dropping a word into the narrow neck of a bottle lands it small
   * rather than clipped.
   *
   * Measured against the PRE-move state at the drag's delta, because the
   * node's own box and the delta are both expressed there. Asked per
   * pointer move for the live preview and again for the commit
   * (dragScale.ts), so it must be cheap and pure.
   */
  dragScale?(state: CompositionState, nodeId: string, dx: number, dy: number): number;
  /** A node whose colour lives off the object, or null for an ordinary
   *  one. */
  colorTarget?(state: CompositionState, nodeId: string): HostColorTarget | null;
  /** The Color brush's pass over the host's nodes, or null when the page
   *  has none. */
  paintTargets?(state: CompositionState, scope: ColorScope): HostPaintTargets | null;
  /** The PUSH brush's pass over them, or null when the page has none.
   *  `filterIds` is the selection's filter (null for none) and `skipIds`
   *  what every brush skips, both resolved at the press. */
  pushTargets?(
    state: CompositionState,
    filterIds: ReadonlySet<string> | null,
    skipIds: ReadonlySet<string>,
  ): HostPushTargets | null;
}

/** What an app supplies the shared session: any of the three. */
export interface SessionHost<TDoc = unknown, TOps = unknown> {
  ops?: HostOps<TDoc, TOps>;
  items?: HostItems<TDoc, TOps>;
  nodes?: HostNodeRules;
}

const NONE: SessionHost = {};
let installed: SessionHost = NONE;

/** Install the app's session host (or, with null, none). Called once at
 *  module scope by the app's extension module; a test installs its own and
 *  clears it after. */
export function installSessionHost(host: SessionHost<never, never> | SessionHost | null): void {
  installed = (host as SessionHost | null) ?? NONE;
}

/** The installed host — every member optional. */
export function sessionHost<TDoc = unknown, TOps = unknown>(): SessionHost<TDoc, TOps> {
  return installed as SessionHost<TDoc, TOps>;
}

/** Tests only. */
export function clearSessionHost(): void {
  installed = NONE;
}
