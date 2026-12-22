// Editor-chrome palette + metrics for @underway/editor-ui. Lifted from
// CozyJournal's web/editor/components/chrome.ts (itself lifted from Facet:
// engine/colors.ts + CompositionEditor header styles + the floating
// UndoRedoPanel / GridQuickActionPanel / AppModal). Kept project-agnostic
// so both apps share one source of truth for the chrome look. Values are
// intentionally Facet-matched — keep in sync with Facet rather than
// re-deriving them per app.

// ── Header (Facet CompositionEditor headerRow) ──
export const HEADER_HEIGHT = 50;
export const TOOLBAR_BUTTON_SIZE = 40;
export const ICON_SIZE = 28;
export const HEADER_BG = '#e5e5e5'; // Facet TEXT_SECONDARY
export const HEADER_INK = '#2a2a2a'; // Facet BG_HEADER — header text/icons
export const STATE_ACTIVE = '#38BDF8'; // Facet ACCENT_PRIMARY
export const STATE_INACTIVE = 'rgba(42, 42, 42, 0.8)';
export const PATTERN_ACTIVE = '#FFA032'; // Facet PATTERN_ACTIVE — Repeat toggle on
/** Unselected word in a capsule option row — the toolbar's line-mode pushdown
 *  (Freehand | Line | Arc) and the properties panel's type-specific options,
 *  which share that look. The selected one wears STATE_ACTIVE with white text. */
export const PUSHDOWN_INACTIVE = '#a3a3a3';

// ── Floating capsules (Facet UndoRedoPanel / GridQuickActionPanel) ──
export const CAPSULE_SIZE = 44; // Facet COMPACT_BUTTON_SIZE
export const CAPSULE_GAP = 16; // Facet COMPACT_GAP (undo/redo stack)
export const CAPSULE_EDGE_MARGIN = 8;
export const CAPSULE_BG = '#111111'; // Facet BG_DARK
export const WHITE_10 = 'rgba(255, 255, 255, 0.1)';
export const WHITE_25 = 'rgba(255, 255, 255, 0.25)';
export const WHITE_40 = 'rgba(255, 255, 255, 0.4)';
export const WHITE_60 = 'rgba(255, 255, 255, 0.6)';

// ── Object properties panel (Facet ObjectPropertiesPanel) ──
export const PANEL_HEIGHT = 61; // Facet PANEL_HEIGHT (48 button + 4/8 padding + 1 border)
export const PANEL_ANIM_MS = 150; // Facet ANIM_DURATION
/** How long the Edit sheet takes to ride up over (and back down with) the
 *  on-screen keyboard. Shorter than the sheet's own rise: the keyboard is
 *  already moving when the lift starts, so this is catching up to it rather
 *  than a move of its own. Matches the editor's text-edit bar, which tracks
 *  the same keyboard. */
export const KEYBOARD_LIFT_MS = 120;
export const PANEL_HAIRLINE = '#6b7280'; // Facet TEXT_DIM — modal dividers / default slider track

// ── Object-properties chrome (the panel and every submenu bar) ──
// Inverted from Facet's dark sheet to the HEADER scheme: a light #e5e5e5
// surface with dark ink, so the bottom properties sheet and the top toolbar
// read as one set of controls bracketing the canvas rather than two opposite
// ones. The modal surfaces above (color picker, rename, view settings) stay
// dark — they float over the whole editor, not alongside the toolbar.
export const PANEL_BG = HEADER_BG; // #e5e5e5 — panel + Edit sheet surface
// The same surface at zero alpha — the far end of a fade INTO the surface
// (the Edit sheet's tab row fading its overflow out). Spelled out rather than
// 'transparent', which iOS blends as black and would darken the fade.
export const PANEL_BG_CLEAR = 'rgba(229, 229, 229, 0)';
export const PANEL_INK = HEADER_INK; // #2a2a2a — full-strength ink (body text)
// The panel's buttons are the toolbar's buttons, so they take the toolbar's
// icon grey rather than full ink: an unselected tool up top and an action
// button down here should be the same weight, and against #e5e5e5 solid
// #2a2a2a reads harder than either.
export const PANEL_ICON = STATE_INACTIVE; // rgba(42, 42, 42, 0.8) — icons + captions
// Ink ramp: the dark-scheme alphas re-struck against the light surface.
export const PANEL_INK_LABEL = 'rgba(42, 42, 42, 0.75)'; // row labels
export const PANEL_INK_DIM = 'rgba(42, 42, 42, 0.55)'; // bar titles, sheet labels, trash
export const PANEL_INK_MUTED = 'rgba(42, 42, 42, 0.45)'; // hints, captions under a control
export const PANEL_INK_WARN = '#b0352d'; // a note row that says what a press would undo
export const PANEL_INK_HAIRLINE = 'rgba(42, 42, 42, 0.14)'; // bar top borders + dividers
export const PANEL_BORDER = 'rgba(42, 42, 42, 0.22)'; // panel top border (against the canvas)
// Recessed vs raised: on a dark sheet a track was black and the selected cell
// white; inverted, the track darkens the surface and the selected cell is the
// one thing lighter than it.
export const PANEL_TRACK = 'rgba(42, 42, 42, 0.12)'; // slider / segmented / pill track
// The Edit sheet's content area: a slightly darkened, rounded well on the
// sheet that the showing page's controls sit in. A shade past the track, so a
// track inside it still reads as recessed against it.
export const PANEL_CONTENT_WELL = 'rgba(42, 42, 42, 0.16)';
// A GROUP of rows inside that well (effectBar's RowGroup): rounded, and
// darker again by a hair — enough that two sliders read as one setting in
// two parts, not enough to compete with the tracks inside it, which darken
// from here in turn.
export const PANEL_GROUP_WELL = 'rgba(42, 42, 42, 0.07)';
export const PANEL_CONTROL = '#ffffff'; // selected segment, raised cell
// A toggled button's fill, where selection blue would over-claim it. The
// Effects page's three say "this effect is ON THE OBJECT", which is not the
// thing a lit tab says ("this is the page you're looking at"), and wearing
// the same blue made the row of buttons read as a second row of tabs. Dark
// grey — the panel's own ink, laid on thickly enough to carry white.
export const PANEL_CONTROL_ON = 'rgba(42, 42, 42, 0.78)';
export const PANEL_SWATCH_BORDER = 'rgba(42, 42, 42, 0.45)'; // ring around a color swatch
// Popover sheets presented over a bar (font list, tint presets): a hair
// lighter than the bar so the layer reads as sitting above it.
export const PANEL_SHEET_BG = 'rgba(246, 246, 246, 0.98)';
export const PANEL_SHEET_BORDER = 'rgba(42, 42, 42, 0.14)';
export const PANEL_SHEET_ROW_ACTIVE = 'rgba(42, 42, 42, 0.10)';
// The property pages live in the Edit sheet, which sizes to the page showing —
// see logic/submenuHeight.ts, which derives each page's height from its rows
// and the sheet's from the page.
//
// The main object-properties panel holds the common-actions row and nothing
// else: 1 border + 60 row = 61. It ended in a row of carousel dots saying
// which of its two pages was showing — 34pt of chrome for a fact the sheet
// itself tells, since the sheet is either up or it is not. The dots are
// gone; the swipe (and the Edit capsule) that raised the page stands.
// The device's bottom inset is added on top — see logic/panelLayout.ts.
export const OBJECT_PANEL_HEIGHT = 61;

// ── The canvas itself ──────────────────────────────────────────────────
// Not chrome, but the ground the chrome stands on, and the only two values
// of each app's own theme the shared canvas reads. Identical in all three
// apps when the canvas moved here (stage 5b.3 of docs/shared-editor.md),
// and kept beside the chrome's for the same reason the rest of this file
// exists: one source of truth for the look, rather than one per app.

/** The bare editor canvas behind the page — a shade darker than the page
 *  itself, so a white page reads as a sheet of paper on a surface. (A
 *  figure's solid volumes are baked against the PAGE's colour, not this
 *  one, so they read a shade lighter than bare canvas.)
 *
 *  There is no implicit white page: a composition paints a background only
 *  if it declares one, so where it does not, THIS is the colour under
 *  everything and the colour the eye reads as "the canvas".
 *
 *  Its one reader of the VALUE is the canvas element's own background
 *  (`packages/editor/src/components/CanvasSurface.tsx`). It is a constant
 *  here rather than a literal there because a second thing is pitched
 *  against it: `FLOATING_CAPSULE_BG` is a deliberate step down from this
 *  shade, so the capsule reads as sitting on bare canvas. Two values that
 *  have to move together belong in one file.
 *
 *  The paint brush does NOT read it. A dab blends toward the colour already
 *  under it (`@/engine/colorBlend`'s `blendColor`, and `paintBrush.ts`'s own
 *  "A dab blends TOWARD the colour under it"), so the brush never needs to
 *  know what the bare canvas is; `paintBrush.ts` imports no theme at all. */
export const BG_EDITOR_CANVAS = '#efefef';

/** 1 pt rules and borders — the page's own drop shadow ring, and every
 *  hairline the canvas draws. */
export const CANVAS_HAIRLINE = 'rgba(36,37,42,0.10)';

// ── Modal surfaces (Facet AppModal / ViewModal) ──
export const MODAL_BG = '#3f3f3f'; // Facet BG_RAISED_ALT
export const MODAL_BORDER = '#1f1f1f'; // Facet BG_ELEVATED
export const MODAL_HEADER_BG = '#2a2a2a'; // Facet BG_HEADER
export const MODAL_RAISED = '#3a3a3a'; // Facet BG_RAISED
export const MODAL_TEXT = '#ffffff'; // Facet TEXT_PRIMARY
export const MODAL_OVERLAY = 'rgba(0, 0, 0, 0.6)'; // Facet OVERLAY_LIGHT

// ── Extra Facet palette entries (engine/colors.ts) used by the rename
//    modal + scene outline, named to match Facet. ──
export const BG_BLACK = '#000000'; // Facet BG_BLACK (rename input well)
export const TEXT_SECONDARY = '#e5e5e5'; // Facet TEXT_SECONDARY
export const TEXT_DIM = '#6b7280'; // Facet TEXT_DIM

// ── Scene outline (Facet SceneOutlinePanel) — values lifted verbatim ──
export const ROW_HEIGHT = 44; // Facet ROW_HEIGHT
export const PANEL_WIDTH = 260; // Facet PANEL_WIDTH (outline slide-in width)
export const OUTLINE_INDENT = 16; // px of left indent per nesting depth
export const OUTLINE_CHEVRON_EXPANDED = 'chevron-down'; // group with visible children
export const OUTLINE_CHEVRON_COLLAPSED = 'chevron-right'; // group with hidden children
export const DRAG_THRESHOLD = 5; // px before a row press becomes a drag
export const DOUBLE_TAP_MS = 300; // second tap within this frames the object
export const OUTLINE_BG = '#3f3f3f'; // Facet BG_RAISED_ALT (panel surface)
export const OUTLINE_BORDER = '#6b7280'; // Facet TEXT_DIM (panel right border)
export const OUTLINE_HAIRLINE = '#555555'; // Facet STATE_DISABLED_TEXT (tab/row dividers)
export const OUTLINE_TAB_ACTIVE = '#38BDF8'; // Facet ACCENT_PRIMARY (active tab underline)
export const OUTLINE_TAB_TEXT = '#6b7280'; // Facet TEXT_DIM (inactive tab)
export const OUTLINE_TAB_TEXT_ACTIVE = '#e5e5e5'; // Facet TEXT_SECONDARY (active tab)
export const OUTLINE_ROW_SELECTED = 'rgba(56, 189, 248, 0.15)'; // Facet ACCENT_PRIMARY_15
export const OUTLINE_ROW_DRAGGING = 'rgba(56, 189, 248, 0.25)'; // Facet ACCENT_PRIMARY_25
export const OUTLINE_TEXT = '#d1d5db'; // Facet TEXT_BORDER_LIGHT (row text)
export const OUTLINE_TEXT_SELECTED = '#38BDF8'; // Facet ACCENT_PRIMARY (selected row text)
export const OUTLINE_ICON = '#6b7280'; // Facet TEXT_DIM (drag handle + inactive toggles)
export const OUTLINE_ICON_ACTIVE = '#e5e5e5'; // Facet TEXT_SECONDARY (active lock/hide)
export const OUTLINE_TEXT_DIM = '#6b7280'; // Facet TEXT_DIM (empty-state text)
export const OUTLINE_CHIP_BG = 'rgba(255, 255, 255, 0.12)'; // a host's chip on a row (OutlineObject.chip)
export const OUTLINE_CLOSE = '#ffffff'; // Facet TEXT_PRIMARY (close glyph)

/** Default MaterialCommunityIcons glyph for a scene object kind, matching
 *  Facet's SceneOutlinePanel row icons. Apps may override per-object via
 *  OutlineObject.icon (e.g. open vs closed svg paths) or globally via
 *  SceneOutlineModel.iconForKind. */
export function defaultIconForKind(kind: string): string {
  switch (kind) {
    case 'group': return 'group';
    case 'svg': return 'vector-polyline';
    case 'image': return 'image-outline';
    case 'text': return 'format-text';
    case 'paint': return 'brush';
    case 'figure': return 'drag-horizontal-variant';
    default: return 'drag-horizontal-variant';
  }
}
