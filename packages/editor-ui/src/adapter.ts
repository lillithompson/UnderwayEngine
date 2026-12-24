// The generic scene-graph adapter for @underway/editor-ui.
//
// Type-only React import (erased at build): the module stays runtime-pure so
// node tests can import it without a renderer.
import type React from 'react';
//
// The whole point of "project agnostic": components never import engine
// types or touch a CompositionState. They receive a normalized view model
// + callbacks; each app builds the adapter from its own state. New object
// kinds need no change here — `kind` is a free-form string the components
// only use to pick a drag-handle icon (via iconForKind, overridable).

// ── Host pages ───────────────────────────────────────────────────────
//
// An object of the HOST's own kind — a thing the engine's scene graph does
// not know (DrawBots' bots and instruction tiles, its arena, a document's
// own rules page) — gets its Edit sheet the same way every engine object
// does: pages the panel draws from a description. The host says what each
// page is called and what it holds, in rows of the panel's own grammar
// (the effect pages' rows: a slider, a segmented control, a switch, a hue
// row, a stroke's width and dash, a line of actions, a program of cards, a
// row of swatches with states) — or hands over an element it draws itself,
// with the height it stands. The panel knows nothing of what the rows
// mean: every value is the host's reading, and every edit goes back to the
// host by page key and row key, live while a handle drags and once on
// release, which is the contract every other row in the panel keeps.

/** One row of a host page, by its kind. */
export type HostRowModel =
  /** A slider on the page's own range: `value` is the handle's position
   *  0..1 and `readout` the words beside it. A typed number comes back
   *  through `typedRowPosition`. `checker` lays the alpha checkerboard
   *  under its ramp, as the panel's own Opacity rows do: an opacity. */
  | { kind: 'slider'; key: string; label: string; value: number; readout: string; checker?: boolean }
  | { kind: 'segmented'; key: string; label: string;
      options: readonly { value: string; label: string; icon?: string }[]; value: string }
  /** An on/off setting. */
  | { kind: 'switch'; key: string; label: string; value: boolean }
  /** A hue row (the effect pages' colour row): the colour, live while the
   *  handle moves, and a trailing circle that opens the host's picker
   *  (`onColor`, `onPickColor`). */
  | { kind: 'color'; key: string; label: string; color: RGBLike }
  /** The Opacity page's Fade row pointed at colours of the host's own: how
   *  far toward `color`, the target its trailing circle shows, with the
   *  track a ramp from `from` (what the host draws in now) to the target.
   *  The amount reports through `onRowSlider`, and the circle asks for the
   *  target through `onPickColor`, both under this row's key. Like the
   *  panel's own row it is the host's to measure from where the page
   *  opened (`onPageChange`). */
  | { kind: 'fade'; key: string; label: string; value: number; color: RGBLike; from?: RGBLike }
  /** A line's Width and Dash — the Border page's rows pointed at a line of
   *  the host's own (a bot's pen), with no Position (a pen has no inside
   *  to align to) and, given a colour, the hue row under them. A line the
   *  host never dashes leaves `dash` out, and has no Dash row. Reports
   *  through `onStroke`, and the colour through `onColor` / `onPickColor`
   *  under this row's key. */
  | { kind: 'stroke'; key: string; width: number; dash?: number; color?: RGBLike }
  /** A line of ACTIONS, each a press the host answers (`onAction`) —
   *  Redraw, New from this one, Match design. Words, not icons, unless an
   *  option names one. */
  | { kind: 'actions'; key: string; label?: string;
      options: readonly { value: string; label: string; icon?: string }[] }
  /** A line of words of the host's own, under the row it speaks of: what a
   *  switch does, or what a press is about to change (`tone: 'warn'`, in
   *  the panel's warning ink). `lines` is how many lines the host wrote it
   *  to fill, which the sheet stands tall for; a longer one is cut there. */
  | { kind: 'note'; key: string; text: string; lines?: number; tone?: 'warn' }
  /** A program of any length: a chip per slot, each opening the picker, in
   *  a strip that scrolls sideways and ends in a + chip whose pick arrives
   *  as `onCardSlot(page, key, slots.length, card)`. The picker's `null`
   *  option removes a slot (the + chip's leaves it off). `addLabel` is the
   *  + chip's word. An option's `group` is the heading it sits under;
   *  options arrive grouped, and one with none (Remove) has no heading.
   *  Disabled while the host says so (a run is live). `full`: no room for
   *  another card, so no + chip, whose pick would write nothing. */
  | { kind: 'cards'; key: string; label: string;
      /** `current`: the slot the host marks as what plays next, ringed;
       *  `flash`: the slot the host is pointing at this moment, lit (a
       *  preview stepping through the cards; DrawBots report 84f7ee66). */
      slots: readonly { icon: string; label: string; current: boolean; flash?: boolean }[];
      disabled: boolean;
      addLabel: string;
      full?: boolean;
      picker: readonly { card: string | null; icon: string; label: string; group?: string }[] }
  /** A row of colour swatches each in one of a few states (SwatchStateRow),
   *  with a one-sentence caption under them; a tap asks the host for the
   *  next state (`onSwatchState`). */
  | { kind: 'swatchStates'; key: string; label: string;
      swatches: readonly SwatchStateItem[];
      states: Readonly<Record<string, SwatchStateStyle>>;
      caption: string;
      disabled: boolean;
      presets?: readonly SwatchPresetItem[] };

/** One swatch of a SwatchStateRow — its colour, the state it is in (a key
 *  into the row's `states`) and its accessibility label. */
export interface SwatchStateItem { id: string; color: RGBLike; state: string; label: string }

/** A one-tap preset on a SwatchStateRow's label line (All, None). It sets
 *  the whole row rather than carrying a state of its own, and it reports
 *  through the row's one `onSwatchState`, so its id must not be one of the
 *  swatches'. */
export interface SwatchPresetItem { id: string; label: string }

/** How a SwatchStateRow draws one state — the ring round the swatch, and
 *  a MaterialCommunityIcons glyph over it, if any. */
export interface SwatchStateStyle { ring: 'grey' | 'solid' | 'dashed'; glyph?: string }

/** One page of the host's Edit sheet: its tab's word, and either rows the
 *  panel draws or an element the host draws itself. */
export interface HostPage {
  /** Routes the page: unique among the model's pages. The panel keeps
   *  which page is open under it, as it does its own pages'. */
  key: string;
  /** The tab's word. */
  label: string;
  /** Rows, drawn by the panel in the effect pages' grammar. A page with
   *  none still stands one row tall, so the sheet is never empty. */
  rows?: readonly HostRowModel[];
  /** …or the host's own element in the page's well. `height` is what the
   *  sheet stands tall for it (the host counts what it draws, as the panel
   *  counts its own rows); `scrolls` says the element scrolls in place —
   *  it is taller than it shows — so the sheet's downward dismiss drag
   *  stands down over it. Outranks `rows`. `bare` says the element is its
   *  own box (a shaded RowGroup, say), so the sheet draws no well round it
   *  and counts none — a box inside the well framed it twice, for no extra
   *  meaning; see submenuHeight's pageIsWelled for the panel's own pages
   *  that stand the same way. */
  element?: { node: React.ReactNode; height: number; scrolls?: boolean; bare?: boolean };
}

/**
 * The host's pages for the selection, and where their edits go. Every
 * value is the host's reading of its own document; every callback writes
 * one undo step (sliders preview live with `committed=false` and commit
 * once on release, like every other row in the panel). Callbacks are
 * keyed by the page's key and the row's, so one model serves every page.
 */
export interface HostPagesModel {
  /** What the sheet is keyed off (the panel re-lands the sheet when it
   *  changes): it must name THIS selection and no other — one object's id,
   *  or a multi-selection's members joined. */
  id: string;
  /** The pages offered, in tab order. */
  pages: readonly HostPage[];
  /** Which of these pages is SHOWING, or null when none is: fired when one
   *  opens, when another replaces it, and when the sheet closes or folds.
   *  The panel keeps the open page itself (as it does its own pages'), so
   *  this is the host's only word of it — for a host whose page edits
   *  measure from a base it fixes while the page is up and drops when it
   *  goes (CozyJournal's rig sliders). Most hosts need none. */
  onPageChange?(page: string | null): void;
  onRowSlider?(page: string, key: string, t: number, committed: boolean): void;
  /** The slider position a number typed into a slider row's readout lands
   *  on, in the row's own unit; null for a row that takes none. A host
   *  without it leaves the readout read-only in effect. */
  typedRowPosition?(page: string, key: string, n: number): number | null;
  onRowSegment?(page: string, key: string, value: string): void;
  onRowSwitch?(page: string, key: string, value: boolean): void;
  /** A hue row moved (`committed` as the sliders), or a stroke row's
   *  colour. */
  onColor?(page: string, key: string, color: RGBLike, committed: boolean): void;
  /** A hue row's trailing circle: open the host's full picker on it. */
  onPickColor?(page: string, key: string): void;
  /** A stroke row's Width or Dash moved. No `dash` from a row with none. */
  onStroke?(page: string, key: string, patch: { width?: number; dash?: number }, committed: boolean): void;
  /** An actions row's press: which option. */
  onAction?(page: string, key: string, value: string): void;
  onCardSlot?(page: string, key: string, slot: number, card: string | null): void;
  /** A tap on a swatch (or a preset) of a `swatchStates` row. */
  onSwatchState?(page: string, key: string, id: string): void;
}

/** The common-row buttons a selection withholds: a thing with no mirror
 *  worth the name, one that cannot be duplicated, rotated or locked, or a
 *  page of rules with nothing on it to act on — Delete included. */
export type CommonAction = 'rotate' | 'mirrorH' | 'mirrorV' | 'duplicate' | 'lock' | 'delete';

/** A button of the host's own on the common row, for what a selection of its
 *  own kind does that no object does (a tile's Vertices). It stands where
 *  the actions it withholds stood, before Properties. */
export interface HostCommonAction {
  /** Unique among the model's. */
  key: string;
  /** What it is called: spoken, and shown while it is hovered. */
  label: string;
  /** A MaterialCommunityIcons name. */
  icon: string;
  /** Is what it turns on, on: lit, and spoken as pressed. Left out of one that only does something. */
  on?: boolean;
  onPress(): void;
}

/** A structural RGB color so the package doesn't depend on the engine's
 *  RGBColor. Channels are 0–255. */
export interface RGBLike {
  r: number;
  g: number;
  b: number;
  /** Alpha 0–1, set by the color picker's Opacity slider. OPTIONAL and
   *  omitted when fully opaque, so an opaque color is still `{r,g,b}` —
   *  existing colors, stored state and equality checks are unaffected. Read
   *  it through `colorAlpha` / write it through `withAlpha` (logic/hsv)
   *  rather than touching the field, and render via `rgbCss`, which emits
   *  `rgba(...)` once alpha drops below 1. */
  a?: number;
}

// ── Scene outline ────────────────────────────────────────────────────

/** One row's worth of scene object, normalized. */
export interface OutlineObject {
  id: string;
  /** 'figure' | 'svg' | 'image' | 'text' | 'group' | … — free-form. */
  kind: string;
  /** Already resolved to a display string (never empty). */
  name: string;
  /** Drives group-block collapsing + contiguity in the outline. */
  parentGroupId?: string;
  locked: boolean;
  hidden: boolean;
  /** Optional per-object MCI glyph, overriding iconForKind — lets the app
   *  distinguish cases the kind alone can't (e.g. Facet's open vs closed
   *  svg path → vector-polyline / vector-polygon). */
  icon?: string;
  /** Container chrome (e.g. a frame's internal clip-rect boundary): kept in
   *  the model so it stays in `sceneOrder` on reorder/reparent commits, but
   *  NOT shown as its own outline row. */
  chrome?: boolean;
  /** An object drawn OVER the scene rather than in it (a host's own kind
   *  of thing — a simulation's bots), or a GROUP of such objects alone
   *  (kind 'group'), which no scene node stands for:
   *  not in `sceneOrder`, so it sits above every scene row — inside its
   *  group, when it has one — in the order of this rank (larger = higher).
   *  Its row selects, frames, renames and locks like any other and has no
   *  hide toggle. It DRAGS into a group and out of one, as a scene row
   *  does (`onReparent`); a drop that leaves its group as it was changes
   *  nothing, there being no paint order to change. Never written into a
   *  reorder's `sceneOrder`. */
  overlayRank?: number;
  /** A SCENE node the host draws over its overlays (a simulation's
   *  finished trails, which it inks over its instruction tiles): in
   *  `sceneOrder` and a scene row in every other way — it keeps its eye
   *  and its lock, and a reorder writes it where the paint order has it —
   *  but its row is SHOWN among the overlay rows, by this rank on
   *  `overlayRank`'s scale (larger = higher; an overlay of the same rank
   *  stands above it). A top-level row is lifted by itself, and a
   *  top-level group whose every scene leaf has a rank is lifted whole,
   *  to the highest of them; in any other group a node stands where the
   *  paint order puts it. A lifted row does not drag — where it is listed
   *  is the host's, not the paint order's (`outlineTree.liftedIds`). */
  overRank?: number;
  /** This row's state of the HOST'S OWN row toggle
   *  ({@link SceneOutlineModel.rowToggle}; DrawBot's Ignore): true on,
   *  false off. Absent: the row has no such toggle — an overlay, a kind
   *  the host's toggle means nothing to — and its place beside the lock is
   *  left blank, so the rows' icons stay in line. Read only while the
   *  model carries a `rowToggle`. */
  toggled?: boolean;
  /** A small chip the host puts on this row, before the eye: a dot of the
   *  colour and the label. It says what the row IS to the host, and what a
   *  chipped group holds is part of that, so its rows are dim. Absent: the
   *  row as it always was. */
  chip?: OutlineChip;
}

/** {@link OutlineObject.chip}. */
export interface OutlineChip {
  label: string;
  /** The dot's colour, any CSS colour. */
  color: string;
}

/** A third per-row toggle the HOST owns, beside the eye and the lock —
 *  DrawBot's Ignore, whose mark lives in its own document rather than on
 *  the node. Drawn only when the model carries one, so an app without it
 *  has the two toggles it always had. Each row says whether it has it
 *  and how it stands ({@link OutlineObject.toggled}); the press is the
 *  host's to commit. */
export interface OutlineRowToggle {
  /** The MCI glyph a row shows while its toggle is off, and while on.
   *  Off is drawn in `OUTLINE_ICON` and on in `OUTLINE_ICON_ACTIVE`, as
   *  the eye and the lock are. */
  icon: string;
  iconOn: string;
  /** The button's accessibility label while off, and while on — what a
   *  press does ("Ignore", "Stop ignoring"), as the lock's reads "Lock"
   *  and "Unlock". */
  label: string;
  labelOn: string;
  onToggle(id: string): void;
}

/** Everything the Scene Outline needs, and nothing app-specific. */
export interface SceneOutlineModel {
  objects: ReadonlyMap<string, OutlineObject>;
  /** Back→front paint order (engine `sceneOrder` semantics). */
  sceneOrder: readonly string[];
  selectedIds: ReadonlySet<string>;
  /** Optional display name per group id (e.g. a Figma-style frame's name).
   *  When a collapsed group block's id has an entry here, the row shows that
   *  name instead of the generic "Group (N)". Absent → generic label. */
  groupNames?: ReadonlyMap<string, string>;

  onSelect(id: string): void;
  /** Commit a drag-reorder. Receives the full rewritten back→front order. */
  onReorder(newSceneOrder: string[]): void;
  /** Commit a drag-REPARENT: `nodeId` (leaf or group) moves under
   *  `newParentGroupId` (null = top level); `newSceneOrder` is the recomputed
   *  back→front leaf order. Optional — when unset the outline reorders only
   *  (no reparenting). */
  onReparent?(nodeId: string, newParentGroupId: string | null, newSceneOrder: string[]): void;
  onRename(id: string, newName: string): void;
  onToggleLock(id: string): void;
  onToggleHidden(id: string): void;
  /** The host's own third toggle, drawn after the lock on every row that
   *  has it ({@link OutlineObject.toggled}). Optional — unset, a row shows
   *  the eye and the lock alone, as it always has. */
  rowToggle?: OutlineRowToggle;
  /** Small words under the last row, where the page has rows. Optional. */
  note?: string;
  /** List the rows first placed first: the furthest back at the top.
   *  Optional — unset, the front of the page is at the top. `sceneOrder`
   *  and every order the panel hands back are back→front either way. */
  firstAtTop?: boolean;
  /** Double-tap / double-click a row. The app frames the object (camera
   *  math stays app-side). */
  onFrame(id: string): void;
  /** Press the "Outline" tab header: frame the WHOLE page, the panel-wide
   *  counterpart to double-tapping one row. Optional — without it the header
   *  is inert text, as it was when the tab bar held only a label. */
  onFrameAll?(): void;
  onClose(): void;

  /** Reorder actions surfaced in the RenameModal (Facet parity). Optional —
   *  when unset the modal hides the Bring-to-front / Send-to-back row. */
  onBringToFront?(id: string): void;
  onSendToBack?(id: string): void;

  /** Optional presentation hooks. */
  iconForKind?(kind: string): string; // MCI glyph name
  safeAreaBottom?: number;
  isOpen?: boolean;
}

// ── Top bar ──────────────────────────────────────────────────────────

/** A tool glyph the app supplies itself, for tools MaterialCommunityIcons
 *  has no match for (Facet's line / rectangle / arc / circle). It is rendered
 *  in place of `icon` and receives the same size + active/inactive color the
 *  MCI glyph would have got. */
export type ToolIconComponent = React.ComponentType<{ color: string; size: number }>;

/** Which rainbow a colour swatch wears in place of its colour — see
 *  {@link TopBarTool.swatchRainbow}. */
export type SwatchRainbow = 'random' | 'rotate';

export interface TopBarTool {
  id: string;
  /** MaterialCommunityIcons glyph name (ignored when swatchColor or
   *  IconComponent is set). */
  icon: string;
  active: boolean;
  /** When present the tool renders as a live color swatch (color tool). */
  swatchColor?: RGBLike;
  /** Draw that swatch as a rainbow ring round the blend mode's
   *  blend-picker glyph rather than as `swatchColor` — the brush in hand
   *  is not laying the armed colour, so there is no one colour for the
   *  swatch to show. `'random'`: a Random blend, which lays a colour that
   *  changes as the stroke goes (a die). `'rotate'`: a Rotate blend, which
   *  lays no colour of its own at all — it spins the hue of what is
   *  already under it (the rotate arrow). The colour underneath is still
   *  what the picker opens on, and any other blend brings it straight
   *  back. */
  swatchRainbow?: SwatchRainbow;
  /** Bump to make the swatch BOUNCE — a small overshoot spring that draws
   *  the eye to it — when the colour was changed somewhere other than the
   *  swatch itself (a radial's swatch capsule): the swatch is where the
   *  colour lives, and the change is answered where it can be seen. Each
   *  new value bounces once; unchanged, nothing moves. */
  swatchBounceKey?: number;
  /** Bump to make the WHOLE button bounce — the same overshoot spring —
   *  when the tool was armed from somewhere other than the bar (a floating
   *  Edit target handing a selected object's tool back to the bar): the
   *  button is where the armed tool is read, and the arming is answered
   *  where it can be seen. Each new value bounces once. */
  bounceKey?: number;
  /** When present it renders instead of the MCI glyph (see above). */
  IconComponent?: ToolIconComponent;
  /** Long press on the button. Facet uses it for sub-mode toggles (line ⇄
   *  rectangle, arc ⇄ circle); it bypasses the press toggle semantics
   *  entirely — the app decides what the hold means. */
  onLongPress?: () => void;
  /** Fixed icon ink: overrides the active/inactive color pair entirely —
   *  a SETTING button whose state is a shade rather than the selection
   *  accent (CozyJournal's symmetry button: light grey off, full ink on,
   *  never selection blue). Ignored for swatch buttons. */
  tint?: string;
}

export interface TopBarModel {
  label: string;
  /** Opens the scene outline (tap the title). Optional — Facet may unset. */
  onLabelPress?: () => void;
  /** Small muted text centered in the bar, over the gap between the label
   *  and the tools — an informational readout (CozyJournal's developer-mode
   *  grid level), never a control: it takes no presses and truncates rather
   *  than pushing the tools. Unset renders nothing. */
  centerInfo?: string;
  /** Bar background override. The app hands the page's own colour here when
   *  the bar should merge with an adjacent same-coloured band (CozyJournal's
   *  done-marked title band) instead of wearing the default HEADER_BG grey. */
  background?: string;
  tools: TopBarTool[];
  /** Every tool button greyed out and inert — the back button and the
   *  label stay as they are. CozyJournal sets it while a finished page
   *  shows its picture in place of the canvas: there is nothing on screen
   *  a tool could act on, so no tool may look (or be) pressable. */
  toolsDisabled?: boolean;
  /** The back chevron's press. ABSENT, the bar draws no chevron and the
   *  label starts the row: the app has put the way back somewhere else
   *  (CozyJournal's title band carries it on the game's name line while
   *  the band is showing, and hands it back to the bar once dismissed). */
  onBack?(): void;
  /** The tool the press resolves to, or `null` when the press untoggled the
   *  active tool and the app is left with none (see nextToolOnPress). */
  onSelectTool(id: string | null): void;
}

// ── Object properties ────────────────────────────────────────────────

/** Editable glow, in the app's world-cell units (the panel maps these to
 *  slider positions; the app maps them to the engine's GlowEffect).
 *
 *  A glow is a shadow with no direction to it — same blur, same dilation,
 *  same ink, cast in every direction at once — which is why it is the
 *  SHAPE {@link ShadowModel} extends rather than a type of its own. The
 *  Effects page renders one from the other: the shadow face adds the XY
 *  offset pad, the two glow faces drop it, and the rows below are the
 *  same rows. */
export interface GlowModel {
  /** Gaussian blur radius in cells. */
  blur: number;
  /** Dilation of the shape before blur, in cells. An OUTER glow reaches
   *  that much further out; an inner one that much further in. */
  spread: number;
  color: RGBLike;
  /** 0–1. */
  opacity: number;
}

/** Editable drop-shadow: a glow with somewhere to fall. */
export interface ShadowModel extends GlowModel {
  /** Offset (position) in cells. */
  dx: number;
  dy: number;
}

/** Which of the two glows a page is editing — the halo OUTSIDE the
 *  object's edge, or the band of light inside it. */
export type GlowKind = 'outer' | 'inner';

/** The effects the Effects page holds, and the faces it shows: the drop
 *  shadow, a glow each way — the three that share one set of rows — and a
 *  vector's LINE STYLE, whose page is its own (see {@link LineStyleModel}). */
export type EffectKind = 'shadow' | GlowKind | 'lineStyle';

/** Which glyph a line style stamps along the path. Mirrors the engine's
 *  `LineStyleGlyph` without importing it. `custom` is the one the user drew
 *  on the Style page's pad. */
export type LineStyleGlyphKind = 'line' | 'circle' | 'sparkle' | 'heart' | 'custom';

/** One path of a drawn glyph's ART: mirrors the engine's
 *  `LineStyleArtPath` without importing it — a polyline in the unit square
 *  with its own outline (`color` and `width` together), solid `fill` and
 *  opacity. The Style page never edits one; it carries the list through
 *  and drops it when the pad is drawn on (see {@link LineStyleModel.art}). */
export interface LineStyleArtPathModel {
  points: [number, number][];
  color?: RGBLike;
  width?: number;
  fill?: RGBLike;
  opacity?: number;
  fillOpacity?: number;
}

/** Editable LINE STYLE — a vector's stroke replaced by a run of glyphs laid
 *  along the path (the panel maps these to slider positions; the app maps
 *  them to the engine's LineStyleEffect, which has the same fields). The
 *  glyphs are outlined in the path's own ink, width and dash, so this page
 *  carries no colour of its own: the Stroke page dresses them. */
export interface LineStyleModel {
  glyph: LineStyleGlyphKind;
  /** The drawn glyph, read when `glyph` is 'custom': polylines in the unit
   *  square of the Style page's pad ((0,0) top-left → (1,1) bottom-right),
   *  as drawn. Kept while the object is being edited when a built-in glyph
   *  is chosen over it, so Draw brings the sketch back; a saved file holds
   *  it only while `glyph` is 'custom'. */
  custom?: [number, number][][];
  /** The drawn glyph as ART — a drawing that stamps in its own colours and
   *  fills, which a host makes (the page has no tool for one) and which
   *  outranks `custom` while `glyph` is 'custom'. The page shows it as the
   *  Draw glyph, its outline in the pad, and carries it through every
   *  slider; a stroke on the pad, Clear, or another glyph replaces it, so
   *  it is dropped there (`logic/lineStyle.ts`), not remembered as
   *  `custom` is. */
  art?: LineStyleArtPathModel[];
  /** How much of its own colours the art keeps, 0–1, the path's ink the
   *  rest; absent is all of it, the art as drawn. */
  tint?: number;
  /** How closely the glyphs stand, 0–1 (0 sparse, 1 touching). */
  density: number;
  /** A glyph's size in cells — the side of the box it is drawn into. */
  size: number;
  /** How far every glyph is turned from the path's direction, degrees
   *  clockwise, 0–360. */
  rotation: number;
  /** The three random sliders, 0–1 each: how far a glyph may stray from
   *  its place on the path, turn from the path's direction, and vary in
   *  size. */
  randomPlacement: number;
  randomRotation: number;
  randomSize: number;
}

/** Stroke alignment relative to the node bbox edge. */
export type BorderPosition = 'inside' | 'center' | 'outside';

/** Editable border/stroke, in the app's world-cell units (the panel maps
 *  these to slider positions; the app maps them to the engine's
 *  BorderEffect). Corner rounding is NOT here — it rides the shared
 *  `cornerRadius` / `onCornerRadius` fields (the Border panel's Radius slider
 *  rounds the object itself, folding in the former Round control). */
export interface BorderModel {
  /** Stroke width in cells (0 = no border). */
  width: number;
  /** Stroke alignment vs. the bbox edge. */
  position: BorderPosition;
  /** Dash density 0–10 (0 = solid). */
  dash: number;
  color: RGBLike;
}

/** Which vector subtype the selection is, so the panel can offer the option
 *  set that subtype's menu defines (see `logic/svgEdit`). Mirrors the engine's
 *  `SVGSubtype` without importing it — the package stays engine-agnostic. */
export type SVGSubtypeKind = 'line' | 'arc' | 'rectangle' | 'circle' | 'polygon' | 'shape' | 'stroke';

/** Which edge (or centre line) of a multi-selection's combined box the Layout
 *  bar's align actions push its members to — the horizontal three, then the
 *  vertical three (see `logic/layout`). */
export type AlignEdge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** What sits at one loose end of an open path, and how that end is capped.
 *  Mirror the engine's `SVGEndMarker` / `SVGEndCap` without importing them. */
export type EndMarkerKind = 'none' | 'circle' | 'arrow';
export type EndCapKind = 'round' | 'square';

/** The Offset page's request: rings standing off the object's edge. */
export interface OffsetCopiesSpec {
  count: number;
  /** Which side of a closed shape's edge. An open path has the outside only. */
  side: 'outside' | 'inside';
  /** How far the first ring stands from the edge, in world cells, and each
   *  one from the one before. */
  distance: number;
  /** Where the run's ink ends, at the last ring:
   *  {@link TransformCopiesSpec.finalFade} and its opacity, as there. */
  finalFade: number;
  finalOpacity: number;
}

/** The Create copies request (the Copies page). */
export interface TransformCopiesSpec {
  count: number;
  /** Position offset per copy, in world cells. */
  dx: number;
  dy: number;
  /** Rotation offset per copy, degrees clockwise. */
  dAngleDeg: number;
  /** Scale per copy, each axis its own factor (1 = the same size): the
   *  i-th copy is the original scaled by the factor i times over, about
   *  its own centre — compounding, as the offsets and the turn do. */
  sx: number;
  sy: number;
  /** How faded the LAST copy is: 0…1 toward the fade target
   *  (engine/fade.ts), the same absolute amount the Opacity page's Fade row
   *  means. The run walks there in even steps from the object itself, so
   *  the same setting over more copies is a gentler dissolve — the end of
   *  the run is what the reader is choosing, not the size of a step nobody
   *  can picture.
   *
   *  Each copy's share is SPENT into its own colours (engine/fadeBake.ts),
   *  so a copy comes out with colours of its own and its Stroke page can
   *  still say what they are.
   *
   *  It says how FAR, never where: the target is
   *  {@link OpacityModel.fadeColor}, which the Fade row's trailing circle
   *  picks and the host carries through to the press. */
  finalFade: number;
  /** How opaque the LAST copy is, 0…1, the same way: the run steps evenly
   *  from the object's own opacity to this. */
  finalOpacity: number;
}

/** Editable endpoints for an open path (the Endpoints bar). Unlike the engine's
 *  `SVGEndpoints` every field is concrete: the app resolves absent to the
 *  default before handing the model over, so the segmented rows always have a
 *  selection to show. */
export interface EndpointsModel {
  startMarker: EndMarkerKind;
  endMarker: EndMarkerKind;
  startCap: EndCapKind;
  endCap: EndCapKind;
}

/** How an image's bitmap fills its frame (the Crop bar). Mirrors the engine's
 *  ImageFraming without importing it (package stays engine-agnostic). */
export type ImageFramingMode = 'fill' | 'fit' | 'crop' | 'tile';
export type ImageCropRatio = 'free' | 'square' | 'fourFive' | 'sixteenNine';

/** Editable image framing, in the app's world-cell units where lengths apply.
 *  The bar maps its pt/percent slider ranges onto these fields; the app maps
 *  them to the engine's ImageFraming. Per-mode values are remembered together
 *  so switching Mode back restores them. */
export interface FramingModel {
  mode: ImageFramingMode;
  /** Fill zoom: cover-relative scale, 1 (100%) … 3 (300%). */
  zoom: number;
  /** Fit letterbox inset between artwork and frame, in world cells. */
  margin: number;
  /** Crop aspect ratio. */
  ratio: ImageCropRatio;
  /** Crop straighten angle in degrees, −45 … 45. */
  angle: number;
  /** Tile relative size, 0 … 1. */
  tileScale: number;
  /** Tile gap between tiles, in world cells. */
  tileGap: number;
}

/** Named font weight (mirrors the engine's FontWeight without importing it —
 *  the package stays engine-agnostic). */
export type TextWeight = 'light' | 'regular' | 'semibold' | 'bold';
/** Horizontal text alignment (mirrors the engine's TextAlign). */
export type TextHAlign = 'left' | 'center' | 'right';
/** Vertical alignment of the text block within its box (mirrors the engine's
 *  TextVAlign). */
export type TextVAlign = 'top' | 'middle' | 'bottom';

/** One selectable font family for the Text bar's font sheet. */
export interface TextFontOption {
  /** App-owned font id stored on the text node. */
  fontId: string;
  /** Human-facing family name shown in the sheet + pill. */
  label: string;
  /** CSS font-family stack, so the sheet renders each row in its own face. */
  fontFamily?: string;
}

/** Editable text typography, seeding the Text bar. Lengths are the app's
 *  world-cell units; the bar maps its pt/percent slider ranges onto these,
 *  and the app maps them to the engine's TextStyle. */
export interface TextStyleModel {
  fontId: string;
  weight: TextWeight;
  /** Font size in world cells. */
  size: number;
  /** Letter spacing (tracking) in em units. */
  letterSpacing: number;
  /** Line height as a multiple of the font size. */
  lineHeight: number;
  /** Arc bend, −1…1: each line's baseline curves along a circular arc —
   *  positive bows up, negative down, 0 flat (the Bend slider's middle). */
  bend: number;
  align: TextHAlign;
  /** Vertical alignment of the block within its box height. */
  vAlign: TextVAlign;
  color: RGBLike;
}

/** The gradient tint's fill type (the Tint bar's Type segmented control).
 *  Solid = one flat color; Linear / Radial = a gradient of `stops`. */
export type TintType = 'solid' | 'linear' | 'radial';

/** Compositing mode for the tint layer over the image. The strings are the CSS
 *  `mix-blend-mode` values (and map onto Core Image's blend filters), so the
 *  preview needs no lookup table. This is the design's own 8-mode set — NOT the
 *  engine's generative `BlendMode` (which lacks soft-light / saturation) — so it
 *  stays a package-local union the app maps to its own storage. */
export type TintBlend =
  | 'normal' | 'multiply' | 'darken' | 'lighten'
  | 'soft-light' | 'color' | 'hue' | 'saturation';

/** One gradient stop: a color at a position along the ramp. */
export interface TintStop {
  /** Position along the ramp, 0…1 (the design's 0–100 % ÷ 100). */
  position: number;
  color: RGBLike;
}

/** Editable image tint: a solid / linear / radial overlay composited onto the
 *  image with a blend mode and layer opacity. Distinct from the engine's legacy
 *  shader `tint` (tint/duotone/wash) — this is the design 6a gradient tint. The
 *  non-active fields are kept so switching Type back restores them (a Solid tint
 *  remembers its gradient; a Radial one remembers its angle). */
export interface TintModel {
  type: TintType;
  /** Solid-mode color. */
  solid: RGBLike;
  /** Gradient stops (min 2), used by linear / radial. */
  stops: TintStop[];
  /** Index into `stops` the color picker targets in gradient modes. */
  selectedStop: number;
  /** Linear gradient angle in degrees, 0…360 (90 = top→bottom). */
  angle: number;
  /** Whole-layer opacity 0…1, applied after the blend. */
  opacity: number;
  blend: TintBlend;
}

/** Editable whole-object opacity (the Opacity bar): the object's own render
 *  opacity, and how far its colours are faded toward one target. Shared by
 *  images and the closed vector shapes (rectangle / circle — see
 *  `svgHasOpacity`). */
export interface OpacityModel {
  /** Whole-object opacity 0…1 (1 = fully opaque). */
  opacity: number;
  /** How far every colour the object DRAWS — its fill, its stroke, its
   *  border — is to be mixed toward {@link OpacityModel.fadeColor}, 0…1.
   *  0 = the colours as they now stand, 1 = all of them at the target. Not
   *  an opacity: the object stays as solid as it was, so the two rows of
   *  the page do different things (engine/fade.ts).
   *
   *  A fade is an ADJUSTMENT, not a property: the host spends it into the
   *  object's own colours and stores nothing (engine/fadeBake.ts). So this
   *  always reads 0 coming OUT of the host, and the row opens at the left
   *  on every visit — 0 means "the colours as they are", which after a
   *  previous spend is exactly where that spend left them. It is also what
   *  keeps the Stroke page, and not this slider, the authority on what the
   *  object's colour is. */
  fade: number;
  /** The colour they are mixed toward — what the row's trailing circle
   *  shows and its picker edits. The HOST's, standing across selections
   *  like the active colour, since no object carries one. White until the
   *  reader picks otherwise. */
  fadeColor: RGBLike;
  /** The object's lead ink: the near end of the Fade slider's track, which
   *  ramps from there to {@link OpacityModel.fadeColor} so the row shows
   *  the walk it performs instead of a bar of selection blue that named
   *  neither end.
   *
   *  It is the colour the object draws in NOW — which, with the fade spent
   *  rather than stored, is the same thing as the colour it was authored
   *  in. Absent for a kind with no ink of its own (an image is a
   *  photograph), where the ramp starts from the panel's own track. */
  fadeInk?: RGBLike;
}

export interface ObjectPropertiesModel {
  visible: boolean;
  /** Header clearance for the panel's full-screen takeovers (the Tiles and
   *  Randomization Settings modals): the editor toolbar's top edge, so a
   *  takeover's header bottom lands exactly on the toolbar's own bottom
   *  edge — see AppModal's safeTop. */
  safeTop?: number;
  /** 'multi' marks a multi-selection: the host applies every edit to ALL
   *  selected objects, the image options drop the single-target actions
   *  (Replace / Crop), and the selection gets a carousel page of its own
   *  (see {@link onAlign}). Default 'single'. */
  mode?: 'single' | 'multi' | 'group';
  /**
   * Whether the EDIT SHEET is up — the type-specific half of the panel,
   * popped over its common-actions row.
   *
   * Omit and the panel keeps that state itself: a sideways swipe or the
   * edit dot raises the sheet, a downward swipe or the common dot drops
   * it. Pass it (with {@link onEditOpenChange}, which the panel calls for
   * every one of those gestures) and the HOST owns it, so chrome outside
   * the panel — a floating Edit button — can raise the same sheet. A host
   * that sets it false drops the sheet, with any page the panel keeps open.
   *
   * Either way a page the host opens itself (the pattern capsule's Tools)
   * still brings the sheet up to hold it.
   */
  editOpen?: boolean;
  onEditOpenChange?(open: boolean): void;
  /** Selection is an editable image: the panel's second row shows the image-
   *  edit options (replace / tint / crop / shadow / border), Crop/Shadow/Border
   *  opening their effect bar. Text vs image are mutually exclusive. */
  showImageEdit?: boolean;
  /** Selection is editable text: the Edit sheet offers the Type and Align
   *  tabs (the Text pages: color / family / weight / size, and character /
   *  line spacing / horizontal + vertical alignment) and the Shadow tab,
   *  which opens the SAME Drop Shadow page an image gets (see `shadow` /
   *  `onShadow`). Editing the CONTENT is not a tab: a tap on the selected
   *  text opens the host's text overlay. */
  showTextStyle?: boolean;
  /** Selection is a word sticker (magnetic poetry): the panel's second row
   *  shows a single Invert toggle instead of the text typography options. The
   *  sticker's content and typography are fixed, so Type / Align are
   *  suppressed and this is the only type-specific option. Mutually exclusive
   *  with showTextStyle (a sticker sets neither). */
  showInvert?: boolean;
  /** The sticker's current invert state, so the Invert button can reflect it. */
  inverted?: boolean;
  /** Toggle the selected sticker's inverted color scheme (one undo step). */
  onInvert?(): void;
  /** Selection is a paint island — the raster brush's editable-image scene
   *  object. Its ONE type option is Opacity, opening the shared Opacity bar
   *  (opacity + edge soften) through the same `opacityOpen` /
   *  `objectOpacity` / `onObjectOpacity` plumbing images use. No Stroke or
   *  Fill: an island is baked brushwork, not a shape. Mutually exclusive
   *  with the image / svg / text / frame type-option families. */
  showPaintOptions?: boolean;
  /** Selection is an inline tile PATTERN object — or several, all patterns:
   *  the host applies each edit to every member and seeds the rows from the
   *  first, as the image and text families do. Its type options are the
   *  pattern's three pages — Tiles (the connection-grouped tile menu),
   *  Tools (brush arming + grid actions + the border-connections rule) and
   *  Symmetry (the painting-mirror grid) — plus the same Repeat toggle the
   *  legacy tiled vectors wear (via `repeat` / `onToggleRepeat`). Mutually
   *  exclusive with the other type-option families. */
  showPatternOptions?: boolean;
  /** Selection mixes vectors and pattern objects (every one unlocked): the
   *  type row offers the one option they all share — Stroke, opening the
   *  same bar in its open-path form (Width + Dash), which the host applies
   *  to every member. Neither family's own pages show, since half the
   *  selection would have no answer for them. Mutually exclusive with
   *  `showSvgOptions` / `showPatternOptions`. */
  showStrokeOptions?: boolean;
  /** Which pattern bar is open, if any (app-owned, like the effect bars). */
  patternBarOpen?: import('./logic/patternEdit').PatternEditAction | null;
  onPatternBarOpenChange?(bar: import('./logic/patternEdit').PatternEditAction | null): void;
  /** The active symmetry mode's grid key, or 'off' (see patternSymmetryKey). */
  patternSymmetry?: string;
  /** A symmetry mode was picked ('off' clears). One undo step. */
  onPatternSymmetry?(key: string): void;
  /** The whole tile menu, host-baked (sprite ids + data-URI thumbnails).
   *  Only the '...' takeover shows all of it; the bar shows the recents. */
  patternTiles?: import('./logic/patternEdit').PatternTileRow[];
  /** The five tiles the Tiles bar's grid offers — the host's
   *  most-recently-used list, resolved against `patternTiles` (see
   *  recentPatternTiles). App-owned session state, not the document's. */
  patternRecentTiles?: import('./logic/patternEdit').PatternTileRow[];
  /** The armed pattern sub-tool, and — when it is 'tile' — which tile. */
  patternTool?: import('./logic/patternEdit').PatternPanelTool;
  patternActiveTileId?: string | null;
  /** Arm a specific tile as the painting sub-tool. The host is also what
   *  files the tile at the head of its recent list. */
  onPatternPickTile?(id: string): void;
  /** Each tile's pose (rotation + mirrors), keyed by sprite id. What the
   *  menus draw their thumbnails in, and what arming the tile stamps with.
   *  App-owned session state, like the recents; a missing entry is the
   *  identity. */
  patternTileTransforms?: Record<string, import('./logic/patternEdit').PatternTileTransform>;
  /** Store a tile's pose — a double-tap's quarter turn or the transform
   *  modal's rotate/flip. The host also re-arms the tile if it is in hand,
   *  so the next stamp lays the pose the menu now shows. */
  onPatternSetTileTransform?(
    id: string,
    transform: import('./logic/patternEdit').PatternTileTransform,
  ): void;
  /** MAKE COLORABLE (the Tile page, beside its Repeat well): turn the
   *  pattern into a plain drawing over one blank closed shape per region
   *  its lines cut its bounding box into, the lot grouped as "Colorable",
   *  in one undo step. The object is NOT a pattern afterwards — the grid
   *  and its tools are gone, and what is left is a merged collection of
   *  lines the shape tools edit — which is why it is a button rather than
   *  a setting: it is the one press on the sheet that ends the page.
   *
   *  Unset when there is nothing to convert (no pattern selected, or a
   *  locked one), and the button goes with it — the Repeat well is then
   *  the whole page. */
  onPatternMakeColorable?(): void;
  /** Arm the random brush / eraser as the painting sub-tool. */
  onPatternArmTool?(tool: 'random' | 'erase'): void;
  /** Run a grid action (flood replaces the whole grid with the armed tile —
   *  or a random re-roll when no tile is armed; reconcile heals mismatched
   *  connections; clear empties the grid). One undo step each. */
  onPatternGridAction?(action: import('./logic/patternEdit').PatternGridAction): void;
  /** The pattern's border-connections rule (true = grid edges may
   *  connect), and its toggle (one undo step). */
  patternAllowBorder?: boolean;
  onPatternToggleBorder?(): void;
  /** The tile-set filter — the SHAPES page (and the Tools bar's Sets
   *  takeover, which reads the same rows): one chip per sprite family. Off
   *  sets are hidden from the Tiles menu and excluded from Random's picks.
   *
   *  The selected PATTERN's own property (PatternObject.tileSets), not an
   *  app setting: two patterns on a page can be made of different shapes.
   *  Unset when nothing that has a filter is selected, and the page goes
   *  with it. */
  patternTileSets?: import('./logic/patternEdit').PatternTileSetRow[];
  /** Toggle one tile set on/off (one undo step). The host keeps the LAST
   *  enabled set on — an empty filter would leave Random with nothing to
   *  pick — so a press that would empty it simply does nothing. */
  onPatternToggleTileSet?(family: string): void;
  /** Selection is an object of the HOST's own kind (see {@link HostPagesModel}):
   *  its type options are the pages the host lists, in its order, drawn
   *  from their rows or holding the host's own element. Checked BEFORE
   *  showSvgOptions (a host's thing can be an svg object underneath), and
   *  mutually exclusive with the other type-option families. Absent, or
   *  with no pages, the selection offers no host page. */
  hostPages?: HostPagesModel;
  /** Common-row buttons not drawn for this selection (see CommonAction). */
  hiddenCommonActions?: readonly CommonAction[];
  /** The host's own buttons on the common row (see HostCommonAction), before Properties. */
  hostCommonActions?: readonly HostCommonAction[];
  /** The host's own buttons and Properties wear their word under the icon,
   *  in the row's small type, within the row's height (DrawBots report
   *  e3a86fc8: a tiling's Vertices, Reset and Properties, which a person
   *  new to them would not press bare). The universal buttons — Rotate,
   *  the mirrors, Duplicate, Lock, Delete — stay bare icons. Left out,
   *  every button is a bare icon, its word spoken and shown on hover. */
  hostCommonWords?: boolean;
  /** Selection is a vector (SVG) object: the panel's second row shows that
   *  subtype's option menu — see `svgSubtype` for which one, and
   *  `SVG_EDIT_OPTIONS` for the options each subtype offers. Mutually
   *  exclusive with the image / text / frame type-options. */
  showSvgOptions?: boolean;
  /** Which vector subtype the selection is, choosing its option menu. Ignored
   *  unless `showSvgOptions`; defaults to 'stroke' when unset. */
  svgSubtype?: SVGSubtypeKind;
  /**
   * Vector option-menu actions the host WITHHOLDS on this page: the tab
   * leaves the row and its page cannot open — not by the tab, not by the
   * multi-selection's own Opacity fallback, not by the host's open flag
   * (the fold-away rule reads the row, and the page is not on it).
   *
   * For a format that fixes what a shape may look like: a page of solid
   * black cut-outs takes Stroke, Fill, Effects and Opacity off, since each
   * is a door to a shape that looks some other way, and leaves Shape,
   * Copies and the arranging. Ignored unless `showSvgOptions`; absent
   * withholds nothing.
   */
  svgHiddenActions?: readonly import('./logic/svgEdit').SVGEditAction[];
  /**
   * Whether the Stroke page offers its REMOVE line — whether every object
   * the page would act on is one that can lose its outline and still be a
   * shape (`svgStrokeRemovable`).
   *
   * Asked of the host rather than derived from `svgSubtype` here, because
   * that field answers a different question: it names the OPTION MENU a
   * selection shares, and a multi-selection of mixed subtypes collapses to
   * the base 'stroke' menu — an open path, which cannot lose its line. A
   * rectangle beside a circle would then lose the Remove line that either
   * one offers alone, though clearing both outlines is exactly the bulk
   * edit the page is for. The host knows the members; the menu does not.
   *
   * Unset falls back to the subtype reading, which is right for the single
   * selection it was written for.
   */
  strokeRemovable?: boolean;
  /** Extra "Edit" action prepended to the vector option menu — for vector
   *  objects with an external source editor (e.g. a pattern object baked
   *  from a tile file, whose Edit reopens the tile editor and rebakes).
   *  Only rendered when set; ignored unless `showSvgOptions`. */
  onSvgEdit?(): void;
  /** Extra "Repeat" action in the vector option menu (after Edit) — Facet's
   *  pattern-mode toggle for tile pattern objects: on, the object's bounding
   *  box REPEATS the tile rather than scaling it. Only rendered when
   *  `onToggleRepeat` is set; ignored unless `showSvgOptions`. */
  onToggleRepeat?(): void;
  /** Whether the selection is currently in pattern (repeat) mode, lighting
   *  the Repeat switch. Facet's `repeat` prop. True only when EVERY member
   *  repeats — see `repeatMixed` for what a selection that disagrees does. */
  repeat?: boolean;
  /** The selected objects do NOT agree about repeat. The switch rests off
   *  and reads "Multiple" rather than showing one side's value as if it
   *  were everyone's, and flipping it forces repeat ON for all of them
   *  (the host's toggle converges the selection). A selection that used to
   *  disagree simply read as "off", so the switch quietly misreported half
   *  the objects it was speaking for. */
  repeatMixed?: boolean;
  /** Whether the Stroke bar is shown. App-owned so a tap-off dismisses it
   *  before the panel (same as the Shadow / Border bars). */
  strokeOpen?: boolean;
  onStrokeOpenChange?(open: boolean): void;
  /** The selected vector object's current stroke, seeding the Stroke bar. It
   *  reuses {@link BorderModel} because the Stroke bar IS the Border bar — the
   *  same width / position / dash controls, pointed at the path's own stroke
   *  rather than a rect around its bbox. `color` is the object's own color. */
  stroke?: BorderModel;
  /** The stroke's corner rounding, a 0–0.5 fraction of the shorter bbox side
   *  — the Stroke bar's Radius row, mirroring `cornerRadius` for images. */
  strokeRadius?: number;
  /** Stroke-controls callback: fires live while dragging (`committed=false`)
   *  and once on release (`committed=true`, one undo step). `stroke=null`
   *  resets the object to the composition-wide default stroke. */
  onStroke?(stroke: BorderModel | null, committed: boolean): void;
  /** Radius-row callback, same live/commit contract as `onCornerRadius`. */
  onStrokeRadius?(radius: number, committed: boolean): void;
  /** Open the full-screen color picker for the stroke color (the same picker
   *  the toolbar color tool uses — a vector object's stroke color IS its
   *  color, so this commits through the ordinary color path). */
  onPickStrokeColor?(): void;
  /** The Stroke page's hue row: the line's own ink, live while the handle
   *  moves (`committed` false) and once on release. The same field
   *  {@link onPickStrokeColor}'s picker writes, so the row and the picker
   *  cannot disagree. Absent → the page shows no colour row. */
  onStrokeColor?(color: RGBLike, committed: boolean): void;
  /** Whether the selection ENCLOSES AN AREA — asked of its geometry, not of
   *  its kind (the engine's `svgEnclosesArea`; every member, for a
   *  multi-selection). What the interior pages — Fill and Pattern — are
   *  offered on.
   *
   *  The subtype's own answer (`svgHasFill`) is right for everything a tool
   *  drew and wrong for a MERGE: flatten a few lines into one object and it
   *  is subtype `stroke`, loose ends and all, while the loop among those
   *  lines is a perfectly good interior. Omitted falls back to the subtype,
   *  so a host that never says is unchanged. */
  svgEncloses?: boolean;
  /** Whether the Fill bar is shown. App-owned so a tap-off dismisses it before
   *  the panel (same as the Stroke / Shadow / Border bars). Only reachable from
   *  a selection whose option menu offers Fill — see {@link svgEncloses}. */
  svgFillOpen?: boolean;
  onSvgFillOpenChange?(open: boolean): void;
  /** The selected shape's current fill, seeding the Fill bar (defaults supplied
   *  by the app when the shape has none yet). It reuses {@link TintModel}
   *  because the Fill bar IS the Tint bar — the same Type / Stops / Angle /
   *  Opacity / Blend controls, pointed at a closed path's interior rather than
   *  at an overlay over a bitmap. */
  svgFill?: TintModel;
  /** Whether the selection actually CARRIES a fill. `false` (with
   *  {@link onAddSvgFill}) renders the Fill bar as the absent-effect Add bar
   *  instead of its controls — opening a menu must never edit the object.
   *  Omitted means present (hosts that always materialize keep working). */
  svgFillPresent?: boolean;
  /** Create the default fill on the selection — the Add bar's one button.
   *  One undo step; the host flips {@link svgFillPresent} and the bar
   *  re-renders as its controls. */
  onAddSvgFill?(): void;
  /** Whether the selection actually DRAWS its stroke. `false` (with
   *  {@link onAddStroke}) renders the Stroke bar as the absent-effect Add
   *  bar — a closed shape can stand outline-less (width 0), and opening its
   *  Stroke page must never edit it. Omitted means present: open paths ARE
   *  their stroke, and patterns always draw their tiles' lines. */
  strokePresent?: boolean;
  /** Create the default stroke on the selection — the Add bar's one
   *  button. One undo step; the host flips {@link strokePresent} and the
   *  bar re-renders as its controls. */
  onAddStroke?(): void;
  /** Fill-controls callback: live while dragging a
   *  stop / slider (`committed=false`), once on release or a structural edit —
   *  Type, stop add/delete, blend pick (`committed=true`, one undo step).
   *  `fill=null` removes the fill, leaving the shape an outline. */
  onSvgFill?(fill: TintModel | null, committed: boolean): void;
  /** The fill's own colour: live while the Fill page's hue row drags
   *  (`committed=false`), once on release. Absent → that page shows no colour
   *  row and is its Opacity slider alone.
   *
   *  Separate from {@link onSvgFill} because the panel deliberately reads a
   *  fill's colours back off THIS model rather than off its draft (the picker
   *  below changes them externally) — a row writing into the draft would move
   *  nothing, which is exactly how a page called Fill came to be unable to set
   *  one. Write the same field {@link onPickSvgFillColor}'s picker writes and
   *  the handle follows. */
  onSvgFillColor?(color: RGBLike, committed: boolean): void;
  /** Why this page's fills are not the user's to colour (the format's
   *  `fillColorNote`). Given, the Fill page's hue row is drawn DISABLED,
   *  its colour the fill's own, with this line under it; it writes
   *  nothing. */
  svgFillColorNote?: string;
  /** Open the full-screen color picker for the fill — the hue row's trailing
   *  circle, where saturation, brightness and alpha live. Targets the solid
   *  color in Solid mode or `svgFill.stops[svgFill.selectedStop]` in gradient
   *  modes; the app reads the current fill to know which. */
  onPickSvgFillColor?(): void;
  /** Whether the PATTERN page is shown — a closed shape's tile fill, the
   *  page straight after Fill. App-owned like every other page. */
  svgPatternOpen?: boolean;
  onSvgPatternOpenChange?(open: boolean): void;
  /** Whether the selection actually CARRIES a pattern fill. `false` (with
   *  {@link onAddSvgPattern}) renders the page as the absent-effect Add bar
   *  — the same rule Fill, Stroke, Shadow and Border go by: opening a menu
   *  must never edit the object. Omitted means present. */
  svgPatternPresent?: boolean;
  /** Add a pattern fill to the selection — the Add bar's one button. One
   *  undo step: the shape gets a grid sized to its own box, flooded with
   *  connected tiles so it arrives as a PATTERN rather than as an empty
   *  grid, and the host opens that grid for painting (the swatch banner
   *  goes up and the shape wears its editing outline). */
  onAddSvgPattern?(): void;
  /** Re-open an existing pattern fill for painting — the page's Edit
   *  button, the same act the Add above ends on. */
  onEditSvgPattern?(): void;
  /** The tile's edge in CELLS — the page's RESOLUTION slider, 1–8. A
   *  pattern is square: 2 is a 2×2 tile, repeating across the shape. */
  svgPatternSize?: number;
  /**
   * Set the tile resolution. Called as the handle MOVES, once per whole
   * step it crosses (`committed` false), and once more on release with the
   * value that stands (`committed` true).
   *
   * The host previews each step from the state the drag began in and
   * commits ONE entry from it, so a sweep is one undo step however many
   * resolutions it passed through — and every step it does pass through is
   * drawn, because a pattern you cannot see change is a pattern you are
   * setting blind. It is also where the haptic bump lives: the host knows
   * which step was last applied.
   */
  onSvgPatternSize?(size: number, committed: boolean): void;
  /** How big one repeat draws, in TENTHS of the width of the shape being
   *  filled — the page's SIZE slider, 1 to 10 in whole steps: 10 puts one
   *  repeat across the whole shape, 1 steps ten of them across it. The
   *  other half of the pair: Resolution says how finely the repeat is
   *  cut, Size says how big it draws, and moving one leaves the other
   *  alone. */
  svgPatternSpan?: number;
  /** Set the repeat size. Called per whole step as the handle moves and
   *  again on release, exactly like the row above — and this one does NOT
   *  re-roll: the same motif at a new scale is still that motif, so a
   *  sweep back to where it started lands where it started. */
  onSvgPatternSpan?(span: number, committed: boolean): void;
  /** The painting mirror the shape's tile is under, as a grid key ('h',
   *  'quad', …) or 'off' — the Pattern page's Symmetry section, which is
   *  the same twelve-cell grid a pattern OBJECT picks its mode from. */
  svgPatternSymmetry?: string;
  /** Pick that mirror. Like a pattern object's, the pick re-lays the tile
   *  under the new rule (the cells already down were laid under the old
   *  one), as one undo step. */
  onSvgPatternSymmetry?(key: string): void;
  /** What the shape's tile is MADE OF — the Pattern page's Shapes section,
   *  the same chips a pattern object's own Shapes page shows, reading the
   *  same field (ShapePatternFill.tileSets). */
  svgPatternTileSets?: import('./logic/patternEdit').PatternTileSetRow[];
  /** Toggle one of those sets (one undo step). As on a pattern object, a
   *  press that would turn the LAST set off does nothing. */
  onSvgPatternToggleTileSet?(family: string): void;
  /** The line the TILES are drawn in — the Pattern page's Stroke section,
   *  which is the pattern's own line and not the outline the shape wears
   *  (that is the Stroke TAB, a row up). Width and dash come off the
   *  fill's own block; the colour is the ink every cell draws in, and is
   *  null-ish when the cells disagree. Position is unused: the tiles are a
   *  mark inside a clip, with no side to align to. */
  svgPatternStroke?: BorderModel;
  /** Commit that line. Live (false) while a handle moves and once on
   *  release (true), like every other slider page. A colour change re-inks
   *  every cell of the tile, which is what a pattern's colour IS. */
  onSvgPatternStroke?(stroke: BorderModel, committed: boolean): void;
  /** Open the host's full-screen picker on that ink. */
  onPickSvgPatternStrokeColor?(): void;
  /** Remove the pattern fill — the page's Remove line. One undo step; what
   *  the shape drew underneath (its own fill and outline) is untouched. */
  onRemoveSvgPattern?(): void;
  /** Whether that grid is the one open for painting right now — the shape
   *  wearing the editing outline. The page's Edit button says "Editing"
   *  and stands down while it is. */
  svgPatternEditing?: boolean;
  /** Whether the Endpoints bar is shown. App-owned so a tap-off dismisses it
   *  before the panel (same as the Stroke / Fill bars). Only reachable from a
   *  subtype whose option menu offers it — see `svgHasEndpoints`. */
  endpointsOpen?: boolean;
  onEndpointsOpenChange?(open: boolean): void;
  /** The selected path's current endpoints, seeding the bar. The app fills in
   *  the defaults (bare ends, round caps) for a path that has never been given
   *  any, so every field is concrete here. */
  endpoints?: EndpointsModel;
  /** Endpoints callback. Unlike the slider bars there is no live/commit split:
   *  every control is a segmented pick, so each call is one finished edit and
   *  one undo step. `endpoints=null` resets both ends to the defaults. */
  onEndpoints?(endpoints: EndpointsModel | null): void;
  /** Whether the Copies page (the 'transform' page: Create copies) is shown
   *  — every vector subtype offers it (svgEditOptions). App-owned like the
   *  other pages. Rotation is not on it: the object turns by the two-finger
   *  twist and the selection tool's Rotate slider. */
  transformOpen?: boolean;
  onTransformOpenChange?(open: boolean): void;
  /** Create copies: `count` copies of the object, the i-th laid `i × (dx,
   *  dy)` cells from it, turned `i × dAngleDeg` further and scaled by
   *  `sx` / `sy` i times over — so each copy is the one before with the
   *  offsets added. One undo step. */
  onTransformCopies?(spec: TransformCopiesSpec): void;
  /** The page's Create copies DRAFT, live: called with the current settings
   *  whenever the page opens or any of them changes, and with null when the
   *  page goes away (dismissed, folded, another page picked) — so the host
   *  can ghost the copies the press would lay down, and take the ghosts away
   *  with the page. Never fires for the press itself; that is
   *  {@link onTransformCopies}. */
  onTransformCopiesPreview?(spec: TransformCopiesSpec | null): void;
  /** What the Copies page remembers — every setting the user has moved,
   *  minus the count (logic/transform StickyCopies) — when the HOST keeps
   *  it, so it outlives the file: every later opening of the page, on any
   *  object in any file, starts from it. Unset, the panel keeps its own
   *  for as long as it is mounted. */
  copiesSticky?: Partial<Omit<TransformCopiesSpec, 'count'>>;
  /** A control on the Copies page moved: the patch it wrote, for the host
   *  to fold into what it remembers (logic/transform rememberedCopies —
   *  the count is dropped there). Passing this hands the memory to the
   *  host; {@link copiesSticky} is then what the page opens on. */
  onCopiesSticky?(patch: Partial<TransformCopiesSpec>): void;
  /** The Offset page: rings a fixed distance off a shape's edge, the Copies
   *  page's arrangement throughout — the open flag, the press (one undo
   *  step), the live draft (null as the page goes), and what the host
   *  remembers of it. A host that passes no `onOffsetCopies` has no such
   *  tab. */
  offsetOpen?: boolean;
  onOffsetOpenChange?(open: boolean): void;
  onOffsetCopies?(spec: OffsetCopiesSpec): void;
  onOffsetCopiesPreview?(spec: OffsetCopiesSpec | null): void;
  offsetSticky?: Partial<Omit<OffsetCopiesSpec, 'count'>>;
  onOffsetSticky?(patch: Partial<OffsetCopiesSpec>): void;
  /** How many of the draft's rings there is room for. Unset, the page says
   *  nothing of it. */
  offsetFit?: number;
  /** Selection is a Figma-style frame: the panel's second row shows the frame
   *  options (background / shadow / border / ungroup), with Shadow / Border
   *  reusing the image effect bars (frame submenu carousel = shadow, border).
   *  Mutually exclusive with the image / text type-options. */
  showFrameOptions?: boolean;
  /** The frame's current background color (its boundary rect fill) — what the
   *  Background page's hue row shows. */
  frameBackgroundColor?: RGBLike;
  /** The frame's background colour: live while that hue row drags
   *  (`committed=false`), once on release. Absent (with
   *  {@link onPickFrameBackground}) and a frame grows no Background page at
   *  all — it is the whole of that page. */
  onFrameBackgroundColor?(color: RGBLike, committed: boolean): void;
  /** Open the full-screen color picker for the frame background (the same
   *  picker the toolbar color tool uses) — the hue row's trailing circle. */
  onPickFrameBackground?(): void;
  /** Lit state of the common row's Lock button. On a `mode: 'multi'` selection
   *  this must read TRUE ONLY WHEN EVERY MEMBER IS LOCKED: {@link onToggleLock}
   *  locks each member individually, and a partly-locked selection should read
   *  unlocked so one press finishes the job instead of inverting it into a
   *  differently-mixed one. */
  locked: boolean;
  // (The image Tint page was removed: images no longer offer a tint bar.
  // TintModel lives on as the Fill bar's model — see `svgFill` — and pages
  // saved with an image tint keep rendering it; only the UI is gone.)
  /** Whether the EFFECTS page is showing. App-owned so a tap-off dismisses
   *  it before the panel (same as the Border bar). Offered by images, frames
   *  AND text — the one page all three share. It holds three effects, one
   *  face at a time (see {@link EffectKind}): the drop shadow below, and
   *  the two glows. */
  effectsOpen?: boolean;
  onEffectsOpenChange?(open: boolean): void;
  /** The selected object's current shadow (defaults supplied by the app when
   *  none is set yet), seeding the Shadow controls. */
  shadow?: ShadowModel;
  /** Whether the selection actually CARRIES a shadow — `false` (with
   *  {@link onAddShadow}) renders the absent-effect Add bar. See
   *  {@link svgFillPresent}. */
  shadowPresent?: boolean;
  /** Create the default shadow — the Add bar's one button, one undo step. */
  onAddShadow?(): void;
  /** Shadow-controls callback: fires live while dragging (`committed=false`)
   *  and once on release (`committed=true`, one undo step). `shadow=null`
   *  removes the shadow. */
  onShadow?(shadow: ShadowModel | null, committed: boolean): void;
  /** The shadow's own colour: live while the Shadow page's hue row drags
   *  (`committed=false`), once on release. Absent → that page shows no colour
   *  row. Kept out of {@link onShadow} for the reason {@link onSvgFillColor}
   *  is kept out of the fill's controls: the panel reads a shadow's colour off
   *  the MODEL, not its draft, so the row has to write where the picker
   *  writes. */
  onShadowColor?(color: RGBLike, committed: boolean): void;
  /** Open the full-screen color picker for the shadow color (the same picker
   *  the top-toolbar color tool uses) — the hue row's trailing circle. */
  onPickShadowColor?(): void;
  /** The selected object's current glows, each defaulted by the app when it
   *  carries none yet, seeding the Effects page's two glow faces. Keyed
   *  rather than spelled out as two props apiece for the reason the page is
   *  one page: outer and inner differ in WHICH WAY the light goes and in
   *  nothing else, so every call below takes the kind. */
  glows?: Partial<Record<GlowKind, GlowModel>>;
  /** Whether the selection actually CARRIES each glow — `false` (with
   *  {@link onAddGlow}) renders that face's absent-effect Add button. See
   *  {@link shadowPresent}. */
  glowPresent?: Partial<Record<GlowKind, boolean>>;
  /** Create that default glow — the Add button's one press, one undo step. */
  onAddGlow?(kind: GlowKind): void;
  /** Glow-controls callback: fires live while dragging (`committed=false`)
   *  and once on release (`committed=true`, one undo step). `glow=null`
   *  removes it. */
  onGlow?(kind: GlowKind, glow: GlowModel | null, committed: boolean): void;
  /** That glow's own colour, kept out of {@link onGlow} for the reason
   *  {@link onShadowColor} is kept out of the shadow's. */
  onGlowColor?(kind: GlowKind, color: RGBLike, committed: boolean): void;
  /** Open the full-screen color picker for that glow's colour — the hue
   *  row's trailing circle. */
  onPickGlowColor?(kind: GlowKind): void;
  /** The selected vector's current LINE STYLE (defaulted by the app when it
   *  carries none yet), seeding the Style page — the fourth face of the
   *  Effects family, offered only when {@link onAddLineStyle} is: a vector
   *  has a path to lay glyphs along, and nothing else does. */
  lineStyle?: LineStyleModel;
  /** Whether the selection actually CARRIES a line style — what lights the
   *  Effects page's Style button and puts the Style tab on the row. See
   *  {@link shadowPresent}. */
  lineStylePresent?: boolean;
  /** Create the default line style — the Style button's one press, one undo
   *  step. Absent → the Effects page offers no Style button. */
  onAddLineStyle?(): void;
  /** Style-page callback: fires live while dragging (`committed=false`) and
   *  once on release (`committed=true`, one undo step). A glyph choice and
   *  a finished drawing commit at once. `style=null` removes it. */
  onLineStyle?(style: LineStyleModel | null, committed: boolean): void;
  /** Whether the selection carries an image TINT — the wash of colour the
   *  colour brush lays over a photo. Read by the Effects page's fourth
   *  button, which is offered only when {@link onToggleImageTint} is. */
  imageTintPresent?: boolean;
  /** Add that tint (in the host's active colour) or take it off, one undo
   *  step either way. Absent → the Effects page holds its three buttons,
   *  which is every kind but an image. */
  onToggleImageTint?(add: boolean): void;
  /** Whether the Border controls are shown. App-owned so a tap-off dismisses
   *  them before the panel (same as the Shadow bar). */
  borderOpen?: boolean;
  onBorderOpenChange?(open: boolean): void;
  /** The selected image's current border (defaults supplied by the app when
   *  none is set yet), seeding the Border controls. */
  border?: BorderModel;
  /** Whether the selection actually CARRIES a border — `false` (with
   *  {@link onAddBorder}) renders the absent-effect Add bar. See
   *  {@link svgFillPresent}. */
  borderPresent?: boolean;
  /** Create the default border — the Add bar's one button, one undo step. */
  onAddBorder?(): void;
  /** Border-controls callback: fires live while dragging (`committed=false`)
   *  and once on release (`committed=true`, one undo step). `border=null`
   *  removes the border. */
  onBorder?(border: BorderModel | null, committed: boolean): void;
  /** The border's own colour: live while the Border page's hue row drags
   *  (`committed=false`), once on release. Absent → that page shows no colour
   *  row. Same split as {@link onShadowColor}. */
  onBorderColor?(color: RGBLike, committed: boolean): void;
  /** Open the full-screen color picker for the border color — the hue row's
   *  trailing circle. */
  onPickBorderColor?(): void;
  /** Whether the Crop / framing controls are shown. App-owned so a tap-off
   *  dismisses them before the panel (same as the Shadow / Border bars). */
  cropOpen?: boolean;
  onCropOpenChange?(open: boolean): void;
  /** The selected image's current framing (defaults supplied by the app when
   *  none is set yet), seeding the Crop controls. */
  framing?: FramingModel;
  /** Framing callback: fires live while dragging (`committed=false`) and once
   *  on release (`committed=true`, one undo step). */
  onFraming?(framing: FramingModel, committed: boolean): void;
  /** Reset framing to its defaults + original mode. One undo step; the page
   *  stays open. Not surfaced by the Crop page; kept for hosts that drive a
   *  framing reset from elsewhere. */
  onResetFraming?(): void;
  /**
   * Swap the selected image's pixels for a newly picked file, keeping the
   * node, its box and its place in the scene. The Image page's Replace
   * button; absent → the page is not offered.
   *
   * The host opens a file picker here, so it MUST be called straight out of
   * the press: WebKit only shows the dialog while the gesture's activation
   * is still live, and anything awaited first loses it.
   */
  onReplaceImage?(): void;
  /** Selected image's current corner rounding, a fraction (0–0.5) of the
   *  shorter side — seeds the Border panel's Radius slider. */
  cornerRadius?: number;
  /** Radius-slider callback: `radius` is a 0–0.5 fraction of the shorter side
   *  (0 = sharp, 0.5 = circle for a square). Fires continuously while dragging
   *  with `committed=false` (live preview) and once on release with
   *  `committed=true` (single undo step). Drives the object's own corner
   *  rounding — the Radius row of the Border panel. */
  onCornerRadius?(radius: number, committed: boolean): void;
  /** Whether the Opacity bar is shown. App-owned so a tap-off dismisses it
   *  before the panel (same as the other effect bars). Offered by images and
   *  the closed vector shapes (see `svgHasOpacity`). */
  opacityOpen?: boolean;
  onOpacityOpenChange?(open: boolean): void;
  /** The selection's current opacity + fade, seeding the Opacity bar. The app
   *  resolves absent to the defaults (fully opaque, no fade, a white target)
   *  so both sliders always have a position to show. */
  objectOpacity?: OpacityModel;
  /** Opacity-bar callback: fires live while dragging (`committed=false`) and
   *  once on release (`committed=true`, one undo step). */
  onObjectOpacity?(opacity: OpacityModel, committed: boolean): void;
  /** Open the full-screen colour picker on the FADE's target (the same
   *  picker the top-toolbar colour tool uses) — the Fade row's trailing
   *  circle. Absent → the page shows no Fade row at all, which is how a
   *  selection with no fill, border or stroke to fade says so: the same
   *  "the row exists exactly when the host can serve it" rule the shadow's
   *  and the border's colour rows keep. */
  onPickFadeColor?(): void;
  /** Whether the Text styling bar is shown. App-owned so a tap-off dismisses
   *  it before the panel (same as the image effect bars). */
  textStyleOpen?: boolean;
  onTextStyleOpenChange?(open: boolean): void;
  /** The selected text's current typography, seeding the Text bar. */
  textStyle?: TextStyleModel;
  /** Font families offered by the Text bar's font sheet (app-owned). */
  fonts?: readonly TextFontOption[];
  /** Text-style callback: fires live while dragging (`committed=false`) and
   *  once on release / segment change (`committed=true`, one undo step). */
  onTextStyle?(style: TextStyleModel, committed: boolean): void;
  /** The text's ink: live while the Text page's hue row drags
   *  (`committed=false`), once on release. Absent → that page is its Size
   *  slider alone. Same split as {@link onShadowColor}. */
  onTextColor?(color: RGBLike, committed: boolean): void;
  /** Open the full-screen color picker for the text color (same picker the
   *  toolbar color tool uses) — the hue row's trailing circle. */
  onPickTextColor?(): void;
  /** Reset type settings (size / character / line / weight) to defaults,
   *  keeping the font family and color. One undo step; the bar stays open.
   *  No longer surfaced by the Text bar (its trash was removed); kept for
   *  hosts that drive a type reset from elsewhere. */
  onResetTextStyle?(): void;
  /** Whether the Layout bar is shown. App-owned so a tap-off dismisses it
   *  before the panel (same as the Shadow / Border bars). Only reachable from
   *  a multi-selection — see `onAlign`. */
  layoutOpen?: boolean;
  onLayoutOpenChange?(open: boolean): void;
  /** Align every selected object to one edge (or the centre line) of the
   *  selection's combined box. Supplying this puts a Layout option on the
   *  selection's own page of a `mode: 'multi'` panel (the third carousel page,
   *  Layout · Group · Merge) and a Layout page in its submenu carousel; leave
   *  it unset and neither appears.
   *
   *  That page is what a MIXED multi-selection gets instead of a type page:
   *  aligning asks nothing of the members but their boxes, so unlike Tint /
   *  Stroke / Type it doesn't need them to share a kind. Like the Endpoints
   *  bar's picks there is no live/commit split — each call is one finished
   *  move and one undo step. */
  onAlign?(edge: AlignEdge): void;
  /** Lay every selected object out as a grid, anchored at the top-left of the
   *  selection's combined box, and set each one to identity rotation — a grid
   *  reads as a grid only if its members are upright. Supplying this adds an
   *  Arrange row to the Layout bar; leave it unset and the bar keeps its two
   *  align rows only. Like {@link onAlign}, one call is one finished edit and
   *  one undo step — the un-rotation rides along in it. */
  onGrid?(): void;
  onRotate(): void;
  onMirrorH(): void;
  onMirrorV(): void;
  onDuplicate(): void;
  onToggleLock(): void;
  onDelete(): void;
  /** Structural actions (Facet superset; CozyJournal leaves Ungroup / Join
   *  unset outside frames).
   *
   *  Group and {@link onMerge} belong to the SELECTION rather than to what it
   *  is made of, like {@link onAlign}: supplying either on a `mode: 'multi'`
   *  selection puts a word option on the selection's own carousel page —
   *  Layout · Group · Merge — instead of an icon in the common row. Neither
   *  opens a bar; one press is one finished edit and one undo step. On a
   *  single selection Group stays a common-row icon.
   *
   *  `onUnion` is the BOOLEAN union — the region operation whose family is
   *  union / subtract / intersect / exclude. It is not Merge and never
   *  shares its page; it stays a common-row icon wherever a host supplies
   *  it. The whole family's home is the multi-selection capsule's Shape
   *  sheet (the editor package's `useShapeCombine`), not this panel. */
  onGroup?(): void;
  /** Dissolve the selected group. Where it renders depends on the selection:
   *  a frame puts it in its own type options, and a `mode: 'multi'` selection
   *  that IS a group gets it as a TYPE option too — closing whatever its
   *  members share, or standing as the whole type row when they share nothing.
   *  A host that supplies this for a multi-selection should stop supplying
   *  {@link onGroup} for it: binding a selection that is already bound is a
   *  press that does nothing. */
  onUngroup?(): void;
  onJoin?(): void;
  onUnion?(): void;
  /** Flatten the selected objects into ONE object (`mode: 'multi'` only): one
   *  row in the scene outline where there were several, selecting and
   *  transforming as a single thing. Structural, not geometric — it asks
   *  nothing of the members' shapes, which is what separates it from
   *  {@link onUnion}. Supplying it puts Merge on the selection's page. */
  onMerge?(): void;
}

// ── Brush controls ───────────────────────────────────────────────────

export interface BrushControlsModel {
  /** Up while a raster brush (paint / erase / blur) is armed. The panel
   *  animates itself in (small bounce) and out on this flag, so hosts just
   *  flip it — it occupies the bottom-center strip the object-properties
   *  panel uses, and the host hides that panel while this is up. */
  visible: boolean;
  /** Size handle position, 0 (smallest) – 1 (largest). The host owns the
   *  mapping onto an actual brush radius; the control is just a picker. */
  size: number;
  /** Strength handle position, 0 (nothing lands) – 1 (full deposit) — how
   *  much paint a dab lays down, how much the eraser lifts, how far a blur
   *  step carries. Read straight as the stroke's opacity. */
  strength: number;
  /** Draw the Strength row at all. Default (omitted) is yes; pass false for
   *  a brush whose strength is already on screen somewhere else, so the
   *  panel is one slider tall instead of two. Size keeps its place either
   *  way — the stack stands on the bottom edge, so the row that goes is the
   *  one above. */
  showStrength?: boolean;
  /** Draw the Size row at all. Default (omitted) is yes; pass false when
   *  the host swaps the single visible slider between meanings (a mode
   *  target beside the row) and Strength is the meaning on screen. */
  showSize?: boolean;
  /** The Strength row's name. Default 'Strength'; a host whose strength IS
   *  the stroke's opacity (the paint brush's mode target) names it that. */
  strengthLabel?: string;
  /** What the Strength handle READS, given its position — a host whose
   *  row is not a strength at all (a simulation's tick rate: "6/s")
   *  supplies this, and the handle shows the words instead of the paint
   *  wash, which would say nothing about the value. A screen reader is
   *  told the same words. Omit it for a real strength: the wash IS the
   *  value in the currency it is spent in. */
  strengthReadout?(value: number): string;
  /** The on-screen RADIUS, in px, that a Size value works out to on the
   *  canvas right now — camera zoom and all. The Size row draws a soft disc
   *  of exactly that size while the handle is held, so what you see above
   *  the slider is the mark you are about to make rather than a dot that
   *  merely grows. The mapping is the host's (it owns the brush and the
   *  camera); omit it and no preview is drawn. */
  sizePreviewRadiusPx?(value: number): number;
  /** Both fire live while dragging (and once on a tap). No commit variants —
   *  brush settings are tool state, not undoable document edits. */
  onSize(value: number): void;
  onStrength(value: number): void;
}

// ── Undo / redo ──────────────────────────────────────────────────────

export interface UndoRedoModel {
  canUndo: boolean;
  canRedo: boolean;
  onUndo(): void;
  onRedo(): void;
}

// ── Grid / view settings ─────────────────────────────────────────────

/** A kind of grid: the engine's `GridKind`, spelled again because this
 *  module imports no engine type (the header says why). The panel's suite
 *  holds the two to the same words. */
export type GridKindName = 'squares' | 'triangles';

export interface GridViewModel {
  /** Current grid level; apps that hide grid controls can omit. */
  gridLevel?: number;
  onSetGridLevel?(level: number): void;
  /** Whether snap-to-grid is currently on, inverting the snap capsule. Ignored
   *  unless `onToggleGridSnap` is set. */
  gridSnap?: boolean;
  /** Flip snap-to-grid. The same app preference the settings screen's "Grid
   *  Snap" row drives — this is the on-canvas shortcut to it. Optional: an app
   *  that only exposes snap in its settings omits it and gets no capsule. */
  onToggleGridSnap?(): void;
  /** The kinds of grid the page's format offers (its
   *  `canvas.gridKinds`), in the order they are shown. With two or more and
   *  `onSetGridKind`, the snap capsule, HELD, shows them beside it. Absent,
   *  or one, a hold does nothing: there is nothing to choose. */
  gridKinds?: readonly GridKindName[];
  /** The page's kind of grid; absent is squares. */
  gridKind?: GridKindName;
  onSetGridKind?(kind: GridKindName): void;
}

// ── Color picker ─────────────────────────────────────────────────────

export interface ColorPickerModel {
  visible: boolean;
  color: RGBLike;
  /** A committed color change: a swatch tap, or the release of an Opacity
   *  drag. One call = one undo step. The color carries the picker's current
   *  alpha (see {@link RGBLike.a}), so a host that stores `{r,g,b}` verbatim
   *  keeps the opacity with the color and needs no separate channel. */
  onChange(color: RGBLike): void;
  onClose(): void;
  /** Uncommitted color, fired continuously while the Opacity slider is
   *  dragged, so the canvas can track the drag. Hosts that fold every change
   *  into the undo stack should leave this unset: the picker previews the drag
   *  itself and only reports it via `onChange` on release. */
  onPreview?(color: RGBLike): void;
  /** Show the Opacity slider (default true). Set false where the target can't
   *  carry a per-color alpha, so the picker doesn't offer a control the host
   *  would have to discard. */
  showOpacity?: boolean;
  /** Tap on the picker's eyedropper swatch (Facet parity). The host closes the
   *  picker and enters eyedropper mode — arming its canvas for sampling and
   *  rendering {@link EyedropperOverlay} over it, whose dismissal commits the
   *  sampled color. Unset → no eyedropper swatch.
   *
   *  Sampling reads opaque canvas pixels, so commit the sample through
   *  `withAlpha(sampled, colorAlpha(previous))` — the eyedropper is picking a
   *  hue off the canvas, not resetting the opacity the slider set. */
  onEyedropper?(): void;
}
