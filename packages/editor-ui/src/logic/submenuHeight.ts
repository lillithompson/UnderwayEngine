import type { HostRowModel, ImageFramingMode, TintType } from '../adapter';
import { patternTileSetLineCount } from './patternEdit';

// How tall each property page's CONTENT AREA is, and therefore how tall the
// Edit sheet stands while that page is showing.
//
// The Edit sheet (components/EditSheet.tsx) is a bottom sheet with a row of
// tabs — one per property page the selection offers — and, under them, a
// darkened rounded content area holding the showing page's controls. Each page is only as tall as its own controls need, so the sheet
// RESIZES as the tabs change (the panel animates the height), and the
// arithmetic here is what it animates TO: the target is known the moment a
// tab is chosen, before any layout has happened, which is also what lets the
// panel report the space it will occlude to the host at once.
//
// A page's height is its rows, counted from the same state the page will
// render from — a Crop page in Tile mode really is two sliders, so a live
// mode switch resizes the sheet to hold them. The metrics below are the SAME
// numbers the pages' StyleSheets lay out with — effectBar.tsx and each page
// import them from here rather than repeating the literals — so this
// arithmetic cannot drift from the layout it predicts.

// ── Row metrics (effectBar.tsx's row styles) ────────────────────────
/** A slider row's label line: the small uppercase caption OVER the track. */
export const SLIDER_LABEL = 13;
/** …the gap under it… */
export const SLIDER_LABEL_GAP = 3;
/** …and the control line: the pill track (Slider.tsx's SLIDER_TRACK) plus a
 *  hair of room above and below for the thumb's ring and shadow. The value
 *  box beside the track is exactly one track tall, so it adds nothing. */
export const SLIDER_CONTROL = 32;
/** A label-over-track slider row (SliderRow, each half of DualSliderRow). */
export const ROW_SLIDER = SLIDER_LABEL + SLIDER_LABEL_GAP + SLIDER_CONTROL;
/** A label + segmented-control row (SegmentedRow, ActionRow, DualSegmentedRow). */
export const ROW_SEGMENTED = 36;
/** A label + full-width pill row (the Text page's Font, the Tint page's Blend and
 *  its gradient stop editor). */
export const ROW_PILL = 36;
/** A label + switch + state-word row (effectBar's SwitchRow — the Tile
 *  page's Repeat). The segmented row's height, so a page that mixes the two
 *  keeps one rhythm and the arithmetic does not care which it is. */
export const ROW_SWITCH = ROW_SEGMENTED;
/** Space between rows inside a page's `controls` stack. */
export const ROW_GAP = 2;

/**
 * How far the BOTTOM floating slider stands off the safe area — the seat
 * of the whole floating-slider look (BrushControlsPanel, which re-exports
 * it): the Poser stage's own column (Turn, Push) stands on the same line,
 * so switching between the paint brush and a rig leaves the slider under
 * the thumb exactly where it was; the floating slot's anchor
 * (`@/editor/floatingSlot`) never seats a pill below it. Here, in a module
 * with no component in it, so a pure layout module can read it.
 */
export const FLOATING_SLIDER_BOTTOM = 20;
/** A label + a row of card-slot chips (a host page's program of cards):
 *  the caption line, then chips a touch target tall. */
export const ROW_CARDS = 20 + 48;
/** A flush section-tab strip (effectBar's SectionTabs — the Pattern page's
 *  Tile / Symmetry / Stroke, the Copies page's four faces). It is one solid
 *  line of buttons across the TOP of the box that holds it, so it stands as
 *  tall as a segmented row but keeps none of its margins. */
export const ROW_SECTION_TABS = ROW_SEGMENTED;
/**
 * What a {@link ROW_SECTION_TABS} strip adds to its box's row stack.
 *
 * The strip cancels the box's top and side padding with negative margins
 * and puts the top padding back UNDER itself, so from the box's top edge to
 * the first control below it the distance is the strip's height plus that
 * one padding — exactly what an ordinary first row would have measured,
 * less the {@link ROW_GAP} the stack adds after every row. Counting the
 * strip at that smaller number is what keeps the sheet's height and its
 * markup the same arithmetic.
 */
export const SECTION_TABS_ROW = ROW_SECTION_TABS - ROW_GAP;
/** A dim hint line under a control (effectBar's Hint): 2 above + an 11pt line
 *  + 2 below. */
export const HINT_HEIGHT = 17;
/** One line of a host page's note row (effectBar's NoteRow), which draws
 *  its words at this line height. */
export const NOTE_LINE = 17;
/** A swatch-state row (SwatchStateRow — a host page's row of swatches
 *  with states): the caption line, a line of swatches, then a two-line
 *  sentence under them. The swatch metrics are the component's, read from here so
 *  the layout and this arithmetic are one number. */
export const SWATCH_STATE_LABEL = 20;
export const SWATCH_STATE_SIZE = 32;
/** Between two swatches. Two, not four: a host's row can be ten swatches
 *  wide (a palette and black), and at an iPhone SE's width every point of
 *  gap is a point off each swatch. Two still separates them — each wears
 *  a ring of its own. */
export const SWATCH_STATE_GAP = 2;
/** A swatch never grows past this, however wide the sheet: a row of ten
 *  stamps across a tablet is not a nicer row, it is a longer reach. */
export const SWATCH_MAX_WIDTH = 44;
/** The ring around a swatch, which the glyph has to clear. */
export const SWATCH_RING_WIDTH = 2;
/**
 * The state glyph inside a swatch. Thirteen, not sixteen: a row ten
 * swatches wide on an iPhone SE's sheet is about 25 pt a swatch — at 16
 * the glyph covered the colour almost edge to edge, and which colour the
 * state is on is the one thing a swatch is there to say. 13 leaves
 * about 4 pt of colour showing each side there, inside the ring, and is
 * still a legible mark in a 44 pt swatch on a tablet. A constant, not a
 * measurement: the row holds no state and reads no layout
 * (swatchStateRow.test.ts pins that), so it has to work at both ends.
 */
export const SWATCH_GLYPH_SIZE = 13;
/** Colour left showing each side of the glyph at the narrowest the row
 *  gets — the number {@link SWATCH_GLYPH_SIZE} was chosen against. */
export const SWATCH_GLYPH_COLOUR_MARGIN = 4;

/** A label-line preset chip (SwatchStateRow's All / None, owner
 *  2026-10-08). It has to fit INSIDE {@link SWATCH_STATE_LABEL} so the
 *  presets cost the row no height; the 2 pt left over centres it on the
 *  label's line. Its own `hitSlop` is {@link SWATCH_PRESET_PAD}, which
 *  brings the touch target back to a comfortable 30 pt. */
export const SWATCH_PRESET_HEIGHT = 18;
/** Side padding inside a preset chip, the gap between two, and the
 *  `hitSlop` around each — one number, so the pair reads as a pair. */
export const SWATCH_PRESET_PAD = 6;

export const SWATCH_STATE_CAPTION_LINE = 14;
export const SWATCH_STATE_CAPTION = 4 + SWATCH_STATE_CAPTION_LINE * 2;
export const ROW_SWATCH_STATES = SWATCH_STATE_LABEL + SWATCH_STATE_SIZE + SWATCH_STATE_CAPTION;
/** The Image page's source-resolution line: 8 above + an 11pt line. */

// ── The content area (every page's container) ───────────────────────
/** Inner padding of the darkened content area, all four sides. */
export const CONTENT_PAD = 14;
/** A cushion on every page so font metrics can't clip its last row. */
export const BAR_CUSHION = 3;
/** The gap between a page's aside column (the Shadow page's offset pad) and
 *  its rows. */
export const ASIDE_GAP = 16;
/** An effect page's XY offset pad — its aside column, and a SQUARE one: it
 *  is a direction chooser, so its two axes have to read as the same
 *  distance. It takes the exact height of the three sliders beside it
 *  (Blur / Spread / Opacity), which is what makes it square in the page
 *  rather than merely square in its own style — at 106 it was a small
 *  square sitting in a taller column, which reads as squat. Derived from
 *  those rows so the two can't drift apart. */
export const SHADOW_PAD_SIZE = ROW_SLIDER * 3 + ROW_GAP * 2;

// ── The Edit sheet's own chrome (components/EditSheet.tsx) ───────────
/** Padding above the tab row. */
export const SHEET_PAD_TOP = 14;
/** The tab row. */
export const SHEET_TABS = 40;
/** Gap between the tab row and the content area. */
export const SHEET_CONTENT_TOP = 14;
/** The Remove line under the content area, when the page has one: its gap
 *  above plus the line. */
export const SHEET_REMOVE = 30;
/** Padding under the last element (before any safe-area inset). */
export const SHEET_PAD_BOTTOM = 14;
/**
 * The least clearance the sheet keeps between its last row and the bottom of
 * the screen, whatever inset the device reports.
 *
 * A page's last row is now often a DRAGGABLE one — the hue rows (the Fill
 * page's Color, and the Stroke page's on a subtype with no Position row
 * under it, which is every pattern). iOS claims a band along the bottom edge
 * for the home-indicator gesture: a drag that starts inside it is taken by
 * the system before the page sees a move, so the handle simply refuses to
 * travel. A device WITH a home indicator reports an inset big enough to
 * clear that band, but one without reports 0, and the row was left sitting
 * {@link SHEET_PAD_BOTTOM} from the glass — visible, and immovable.
 *
 * So the sheet stands off the edge by at least this much, and by the
 * device's own inset wherever that is larger.
 */
export const SHEET_EDGE_CLEAR = 24;

/** Everything the sheet reserves under its last row: its own padding over
 *  the larger of the device's bottom inset and {@link SHEET_EDGE_CLEAR}.
 *  Both {@link editSheetHeight} and EditSheet's own padding read THIS, so
 *  the height predicted and the height laid out cannot drift. */
export function sheetBottomInset(safeBottom = 0): number {
  return SHEET_PAD_BOTTOM + Math.max(safeBottom, SHEET_EDGE_CLEAR);
}
/** Side padding of everything in the sheet. */
export const SHEET_PAD_HORIZONTAL = 16;
/** The sheet's top corners. */
export const SHEET_RADIUS = 24;

/** One square button of the pattern Tiles page's arming grid, and the gap
 *  between them. Six fit across a phone's sheet (6×52 + 5×6 = 342 clears an
 *  SE-width 375 − 2×16 sheet padding − 2×14 content padding… nearly: the grid
 *  wraps column-wise, so a seventh column simply starts), which is what makes
 *  the grid's twelve buttons (Random over Erase, nine recent tiles, '...')
 *  two rows. */
export const PATTERN_TILE_BUTTON = 52;
export const PATTERN_TILE_GRID_GAP = 6;

/** The whole arming grid: two rows of buttons with one gap between. */
export const PATTERN_TILE_GRID =
  PATTERN_TILE_BUTTON * 2 + PATTERN_TILE_GRID_GAP;

/** One square button of the Style page's GLYPH GRID (DrawBots report
 *  99b5fb2e; the glyphs were a segmented row until then), and the gap
 *  between them — the pattern grids' own gap, so the sheet's grids keep
 *  one rhythm. A touch target carrying an icon alone, so smaller than
 *  the family square's word. The grid WRAPS beside the drawing pad: on
 *  the narrowest sheet there is the column beside the pad is 375 − 2×16
 *  sheet padding − 2×10 group padding − the pad − its gap = 159, which
 *  three squares fit (3×44 + 2×6 = 144), so the five glyphs are two
 *  lines there and one line on a tablet. */
export const GLYPH_BUTTON = 44;
export const GLYPH_GRID_GAP = PATTERN_TILE_GRID_GAP;
/** The most lines the grid is measured for: three, which stands inside
 *  the pad's height (3×44 + 2×6 = 144 under 148) with room for a sixth
 *  glyph at two to a line; the face is as tall as the pad whatever the
 *  grid wraps to. */
export const GLYPH_GRID_LINES_MAX = 3;

/** How tall `lines` lines of the glyph grid stand, one gap between. */
export function glyphGridHeight(lines: number): number {
  return lines * GLYPH_BUTTON + (lines - 1) * GLYPH_GRID_GAP;
}

/** One square button of the Shapes page's family grid. A shade wider than
 *  the arming square beside it because it carries a WORD rather than
 *  artwork, and the longest family word there is ("Craftsman") needs the
 *  room at the grid's 9pt caption. Five fit across the narrowest sheet there
 *  is (5×56 + 4×6 = 304 inside an SE-width 375 − 2×16 sheet padding − 2×14
 *  content padding = 315), which is what PATTERN_TILE_SET_COLUMNS is.
 *
 *  Fixed, unlike the Symmetry grid's stretching cell: a family is one of
 *  several things a pattern is made of, and they read as the same button
 *  whichever line each lands on — a stretched last row of two was two
 *  buttons half again the width of the five above them. */
export const PATTERN_TILE_SET_BUTTON = 56;

/** The whole family grid: a row of buttons per line of families, one grid
 *  gap apart. What both the Shapes PAGE and the Shapes SECTION of a shape's
 *  Pattern page reserve, so the height predicted and the height laid out
 *  cannot drift. */
export function patternTileSetGridHeight(count: number): number {
  const lines = patternTileSetLineCount(count);
  return lines * PATTERN_TILE_SET_BUTTON + (lines - 1) * PATTERN_TILE_GRID_GAP;
}

/** How TALL one button of the pattern Symmetry page's mode grid stands, and
 *  how many sit across it. Shorter than the arming button beside it, because
 *  it has a smaller job: an arming cell shows a tile's ARTWORK, where these
 *  carry a glyph and a word, which read fine at 46.
 *
 *  The width is not fixed: the six cells of a row DIVIDE the well between
 *  them, so the grid fills the sheet it is in — 46 apiece is roughly what
 *  that comes to on the narrowest sheet there is (6×46 + 5×6 = 306 inside an
 *  SE-width 375 − 2×16 sheet padding − 2×14 content padding = 315) and more
 *  on anything wider. The COLUMN COUNT is what makes the twelve modes two
 *  rows at every width; before the cells stretched, the square's size did it
 *  on a phone and a hard cap had to do it on a desktop sheet. */
export const PATTERN_SYMMETRY_BUTTON = 46;
export const PATTERN_SYMMETRY_COLUMNS = 6;

/** The whole mode grid: two rows of buttons with one gap between. */
export const PATTERN_SYMMETRY_GRID =
  PATTERN_SYMMETRY_BUTTON * 2 + PATTERN_TILE_GRID_GAP;

/** The EFFECTS page's Add / Remove buttons: how many stand on one line.
 *
 *  TWO, not however many there are. The page carries up to four buttons — the
 *  shadow, the two glows, and whichever of a shape's Pattern or a photo's
 *  Tint the selection can wear — and four across a phone-width sheet is
 *  about fifty points each, which "Outer Glow" cannot be written in. Two
 *  across is half the sheet apiece at any count, so every word fits and the
 *  buttons read the same width on every kind of selection.
 *
 *  A lone last button (an odd count — the three effects with no fourth) takes
 *  the whole line it is on, the way the block "Add …" button does: there is
 *  nothing beside it to line up with. */
export const EFFECT_BUTTON_COLUMNS = 2;
/** The space between those buttons, across and down — one gap for the grid,
 *  tighter than the page's other spacings so the points go to the words. */
export const EFFECT_BUTTON_GAP = 6;

/** How tall a grid of `count` Effects-page buttons stands: its lines of
 *  {@link EFFECT_BUTTON_COLUMNS}, a segmented row each, one
 *  {@link EFFECT_BUTTON_GAP} between. A page with nothing to show still
 *  stands a line tall, which is what an unopened page of this kind renders. */
export function effectButtonGridHeight(count: number): number {
  const lines = Math.max(1, Math.ceil(count / EFFECT_BUTTON_COLUMNS));
  return lines * ROW_SEGMENTED + (lines - 1) * EFFECT_BUTTON_GAP;
}

/** The property pages. An image selection offers crop / effects / border /
 *  opacity; text font / spacing / align (three pages of the Text controls)
 *  and effects (the image page, reused); a vector stroke plus whichever of svgFill /
 *  endpoints / opacity / transform its subtype has. `layout` rides on a
 *  multi-selection rather than on a type.
 *
 *  `effects` is the page the three cast effects are ADDED from — three
 *  buttons, one each — and `shadow` / `glowOuter` / `glowInner` are their
 *  controls, on tabs that exist only while the selection wears them. The
 *  three controls pages are one page's worth of rows: a glow is a shadow
 *  with nowhere to fall, so it is the shadow's page without the offset
 *  pad, and the two measure the same. */
export type SubmenuKey =
  | 'tint' | 'crop' | 'effects' | 'shadow' | 'glowOuter' | 'glowInner' | 'border' | 'opacity'
  // A vector's LINE STYLE: the fourth tab the Effects page can make — one
  // tabbed box, the Copies page's shape, whose faces are the glyph (its
  // grid of squares beside the drawing pad), its placement (Density and
  // Scatter), its rotation and its scale.
  | 'lineStyle'
  | 'image'
  | 'text' | 'font' | 'spacing' | 'align' | 'stroke' | 'svgFill' | 'endpoints' | 'transform' | 'offset' | 'layout'
  // A closed shape's PATTERN fill: the square tile it repeats inside its
  // outline. Three sections under one tab — Tile (the Resolution and Size
  // sliders over the Edit that opens the tile on the canvas, where it is
  // painted), Symmetry (the mirror the tile is painted under, the same
  // twelve-cell grid a pattern object picks its mode from) and Stroke (the
  // line the TILES are drawn in, which is not the outline the shape
  // wears).
  | 'svgPattern'
  // The Shape page: a cornered closed shape's corner Radius (see svgHasShape).
  | 'shape'
  // A frame's Background page: the one hue row its boundary rect's fill reads
  // on. The frame's own colour, so it leads the frame's tabs.
  | 'background'
  // A word sticker's Card page: the Invert chip, its card scheme (light card /
  // dark ink, or the inverse) — the one colour setting a magnet has, and not a
  // hue, so it is a toggle rather than a slider row.
  | 'card'
  // A pattern object's pages: the Tile page (its Repeat toggle and the
  // Make Colorable button beside it), the tile menu, the grid tools, and
  // the painting-symmetry grid.
  | 'patternTile' | 'patternTiles' | 'patternTools' | 'patternSymmetry'
  // …and the Shapes page: which sprite families the pattern is made of,
  // as rows of square buttons (see patternEdit's PATTERN_TILE_SET_COLUMNS).
  | 'patternShapes'
  // A HOST page (adapter's HostPage): a page of the host's own kind of
  // thing — a simulation's bot, its arena, a document's rules — routed
  // under the page's key.
  | HostSubmenuKey;

/** The submenu key a host page is routed under: its own key, prefixed so
 *  it can never collide with the panel's. */
export type HostSubmenuKey = `host:${string}`;
const HOST_PREFIX = 'host:';
export function hostSubmenu(pageKey: string): HostSubmenuKey {
  return `${HOST_PREFIX}${pageKey}`;
}
/** The host page's key a submenu key names, or null for one of the
 *  panel's own pages. */
export function hostPageOfSubmenu(key: SubmenuKey): string | null {
  return key.startsWith(HOST_PREFIX) ? key.slice(HOST_PREFIX.length) : null;
}

/** The current state of everything that changes a page's row count. Values are
 *  optional so a caller can describe only the pages its selection can open; a
 *  missing one falls back to the shortest reading, which is what an unopened
 *  page of that kind would render. */
/** A host page's row as its height counts it: its kind, for a stroke row
 *  whether it carries the hue row and whether it goes without Dash, and for a
 *  note the lines its host gave it. */
export interface HostRowShape {
  kind: HostRowModel['kind'];
  colored?: boolean;
  dashless?: boolean;
  lines?: number;
}

/** `row`'s shape for its height, counted from the very model it renders. */
export function hostRowShape(row: HostRowModel): HostRowShape {
  if (row.kind === 'note') return { kind: row.kind, lines: row.lines ?? 1 };
  return {
    kind: row.kind, colored: row.kind === 'stroke' && !!row.color,
    ...(row.kind === 'stroke' && row.dash === undefined ? { dashless: true } : null),
  };
}

/** A host page as its height counts it: the shapes of its rows, or the
 *  height the host's own element stands (HostPage.element.height) — and
 *  whether that element is its own box, drawn with no well (`bare`). */
export interface HostPageShape {
  rows?: readonly HostRowShape[];
  elementHeight?: number;
  bare?: boolean;
}

export interface SubmenuHeightContext {
  /** Tint page: gradients add a stop editor, linear adds an angle slider. */
  tintType?: TintType;
  /** A HOST page (a `host:` key): what the host put on it — its rows'
   *  shapes, or its element's height. Absent, the page stands one row
   *  tall. */
  hostPage?: HostPageShape;
  /** Crop page: each framing mode brings its own rows. */
  cropMode?: ImageFramingMode;
  /** Opacity page: whether it shows the Fade row under Opacity (default
   *  true). A kind with no fill, border or stroke has nothing to fade — a
   *  paint island is raster brushwork — and drops it. */
  opacityFade?: boolean;
  /** Fill page: whether it shows the hue row above Opacity — exactly when the
   *  host offers a fill colour to write. */
  svgFillColor?: boolean;
  /** …and whether that row is drawn disabled with a hint line under it
   *  (the host's `svgFillColorNote`). */
  svgFillColorNote?: boolean;
  /** Pattern page: which of its two sections is showing. The mirror grid
   *  stands two rows of square buttons tall where the Tile section is a
   *  slider and a button, so the page is measured by the section the way
   *  the Crop page is measured by its mode. */
  svgPatternSection?: 'tile' | 'symmetry' | 'stroke' | 'shapes';
  /** Pattern page, Tile section: whether it shows the Edit Pattern button
   *  under its two sliders (default true). The page drops the button while
   *  the tile is already open — which it is the moment a pattern is added —
   *  and for a multi-selection, and a row counted for a button that is not
   *  drawn is a row of dead space above the Remove line. */
  svgPatternEditButton?: boolean;
  /** An effect's controls page: whether it shows the hue row under the
   *  block, on the same rule. */
  effectColor?: boolean;
  /** Text page: whether it shows the ink's hue row above Size. */
  textColor?: boolean;
  /** Border page: which optional rows the image / frame border shows —
   *  `color` adds the hue row the border's own ink reads on, under Dash. */
  borderRows?: { position: boolean; color?: boolean };
  /** Stroke page: the same page, with the rows this vector subtype supports
   *  (never Radius — that is the Shape page's). `color` adds the hue row a
   *  VECTOR's own stroke reads on, under Dash. */
  strokeRows?: { position: boolean; color?: boolean };
  /** Layout page: whether the host wired up Grid, which adds the Arrange row. */
  layoutHasGrid?: boolean;
  /** How many tile sets the host offers. On the Tools page a nonzero count
   *  adds the Sets row; on the SHAPES page it is what the page is, chunked
   *  into lines of PATTERN_TILE_SET_COLUMNS. */
  patternTileSetCount?: number;
  /** Pattern Tools page: whether the host wired up the Repeat toggle, which
   *  adds its row. A grouped pattern can't repeat, so it doesn't. */
  patternCanRepeat?: boolean;
  /** EFFECTS page: how many Add / Remove buttons the selection offers —
   *  chunked into lines of {@link EFFECT_BUTTON_COLUMNS}, so a shape that can
   *  wear a pattern stands a line taller than a line can hold. Counted from
   *  the same list the page renders (EffectsBar's effectButtonCount). */
  effectButtonCount?: number;
}

/** Total height of a stack of rows, including the gaps between them. */
function stack(rows: readonly number[], gap = ROW_GAP): number {
  if (rows.length === 0) return 0;
  return rows.reduce((sum, h) => sum + h, 0) + (rows.length - 1) * gap;
}

/** A page's content area: its padding around the taller of its row stack and
 *  its aside column (the Shadow page's pad — 0 for a page with no aside),
 *  plus the cushion. `gap` is the space between its rows, which a page of
 *  GROUPS widens (the Copies page — see GROUP_GAP). */
function contentArea(rows: readonly number[], aside = 0, gap = ROW_GAP): number {
  return CONTENT_PAD * 2 + Math.max(stack(rows, gap), aside) + BAR_CUSHION;
}

/** The same rows with NO well around them — see {@link pageIsWelled}: no
 *  padding of the well's, since there is no well, just the cushion. */
function bareArea(rows: readonly number[], gap = ROW_GAP): number {
  return stack(rows, gap) + BAR_CUSHION;
}

/**
 * Whether a page is drawn inside the Edit sheet's content WELL — the
 * darkened rounded area the controls sit in.
 *
 * Nearly all are: the well is what separates a page's controls from the
 * tabs above them. The Copies page is not, because it brings its own boxes
 * (three RowGroups), and a well around those drew a second rectangle around
 * every section — each one framed twice, for no extra meaning. A HOST page
 * whose element is one box of the same kind says so itself
 * (HostPage.element.bare), and the panel reads that instead of this.
 *
 * The EFFECTS page is not, for the opposite reason: it brings no box at
 * all. It is a grid of buttons, and a button already reads as a thing you can
 * press — the well behind them added a grey slab whose only job elsewhere
 * is to gather CONTROLS into a field, with nothing here to gather.
 *
 * Both the arithmetic here and EditSheet's markup read this, so a page
 * cannot be measured one way and drawn the other.
 */
export function pageIsWelled(key: SubmenuKey): boolean {
  return key !== 'transform' && key !== 'offset' && key !== 'effects' && key !== 'lineStyle';
}

/** A GROUP of rows (effectBar's RowGroup): a shaded rounded box around rows
 *  that are one setting in several parts. Its padding all round… */
export const GROUP_PAD = 10;
/** …and the space between one group and the next, wider than the gap
 *  between bare rows so the boxes read as separate. */
export const GROUP_GAP = 8;

/** How tall a {@link GROUP_PAD}-padded group of `rows` stands. */
export function rowGroupHeight(rows: readonly number[]): number {
  return GROUP_PAD * 2 + stack(rows);
}

/** Tint / Fill rows: Type, then the gradient stop editor and (linear only) the
 *  angle, then Opacity and Blend. */
function tintRows(type: TintType = 'solid'): number[] {
  return [
    ROW_SEGMENTED,
    ...(type !== 'solid' ? [ROW_PILL] : []),
    ...(type === 'linear' ? [ROW_SLIDER] : []),
    ROW_SLIDER,
    ROW_PILL,
  ];
}

/** Border / Stroke rows: Width, Dash, then the optional Position — the
 *  line's own properties together, then where it sits. No Radius: rounding
 *  belongs to the object, so it is the Image and Shape pages' row. */
function borderRows(rows: { position: boolean; color?: boolean } = { position: true }): number[] {
  return [
    ROW_SLIDER,
    ROW_SLIDER,
    // The colour row rides the slider's own proportions (ColorSliderRow).
    ...(rows.color ? [ROW_SLIDER] : []),
    ...(rows.position ? [ROW_SEGMENTED] : []),
  ];
}

/** Crop rows: the Fill / Fit / Crop / Tile mode row, then whatever that mode
 *  asks for. Nothing else — the source-resolution caption and the Replace
 *  row came off the page (Replace rides the host's floating capsule). */
function cropRows(mode: ImageFramingMode = 'fill'): number[] {
  switch (mode) {
    case 'fit': return [ROW_SEGMENTED, ROW_SLIDER, HINT_HEIGHT];
    case 'crop': return [ROW_SEGMENTED, ROW_SEGMENTED, ROW_SLIDER];
    case 'tile': return [ROW_SEGMENTED, ROW_SLIDER, ROW_SLIDER];
    case 'fill':
    default: return [ROW_SEGMENTED, ROW_SLIDER];
  }
}

/** How tall one page's content area stands, given the state it will render
 *  from. The sheet around it is {@link editSheetHeight}. */
export function submenuHeight(key: SubmenuKey, ctx: SubmenuHeightContext = {}): number {
  // A host page first: its key is a pattern, not a name the switch below
  // can be exhaustive over.
  if (hostPageOfSubmenu(key) !== null) return hostPageHeight(ctx.hostPage);
  const own = key as Exclude<SubmenuKey, HostSubmenuKey>;
  switch (own) {
    case 'tint':
      return contentArea(tintRows(ctx.tintType));
    case 'svgFill':
      // The Fill page is the Tint page solid-only (a shape's fill is always
      // one flat color at Normal blend): no Type control, no gradient rows,
      // no Blend row — the fill's own hue row, then how opaque it is.
      return contentArea([
        ...(ctx.svgFillColor ? [ROW_SLIDER] : []), ...(ctx.svgFillColorNote ? [HINT_HEIGHT] : []), ROW_SLIDER,
      ]);
    case 'border':
      return contentArea(borderRows(ctx.borderRows));
    case 'stroke':
      return contentArea(borderRows({
        position: ctx.strokeRows?.position ?? true,
        color: ctx.strokeRows?.color ?? false,
      }));
    case 'shape':
      // The Radius slider alone.
      return contentArea([ROW_SLIDER]);
    case 'svgPattern':
      // The section STRIP heading the well, then what that section holds.
      // TILE is the tile's two questions — Resolution (how finely one
      // repeat is cut) over
      // Size (how big it draws) — and then the way into painting it: the
      // tiles themselves are laid ON THE CANVAS, inside the shape. That
      // button is counted only where the page draws it (svgPatternEditButton):
      // an open tile has no Edit to press, and its page ends at Size.
      // SYMMETRY is the mode grid, two rows of square buttons. STROKE is
      // the Border page's own rows pointed at the tiles' line — Width,
      // Dash and the ink, with no Position (a mark inside a clip has no
      // side to align to), so it is measured by the same borderRows the
      // Stroke page is.
      // (The sheet's Remove line is the sheet's own height.)
      if (ctx.svgPatternSection === 'symmetry') {
        return contentArea([SECTION_TABS_ROW, PATTERN_SYMMETRY_GRID]);
      }
      if (ctx.svgPatternSection === 'stroke') {
        return contentArea([SECTION_TABS_ROW, ...borderRows({ position: false, color: true })]);
      }
      // SHAPES is the tile-set filter, the same square family buttons the
      // pattern object's own Shapes page lays out, so it is counted by the
      // same arithmetic.
      if (ctx.svgPatternSection === 'shapes') {
        return contentArea([
          SECTION_TABS_ROW,
          patternTileSetGridHeight(ctx.patternTileSetCount ?? 0),
        ]);
      }
      return contentArea([
        SECTION_TABS_ROW, ROW_SLIDER, ROW_SLIDER,
        ...(ctx.svgPatternEditButton === false ? [] : [ROW_SEGMENTED]),
      ]);
    case 'crop':
      return contentArea(cropRows(ctx.cropMode));
    case 'image':
      // The Replace button and the picture's corner Radius.
      return contentArea([ROW_SEGMENTED, ROW_SLIDER]);
    case 'opacity':
      return contentArea(ctx.opacityFade === false ? [ROW_SLIDER] : [ROW_SLIDER, ROW_SLIDER]);
    case 'background':
      // The frame's fill: one hue row.
      return contentArea([ROW_SLIDER]);
    case 'card':
      // The word sticker's scheme: the Invert chip, one row.
      return contentArea([ROW_SEGMENTED]);
    case 'endpoints':
      // A marker row per end. (The Caps row went — see EndpointsBar.)
      return contentArea([ROW_SEGMENTED, ROW_SEGMENTED]);
    case 'transform':
    // The Offset page is the same box and button: its three faces are two
    // rows each too.
    case 'offset': {
      // The Copies page: Create's six settings, a slider row each, in ONE
      // tabbed box — the count beside the turn, the offsets, the scales,
      // whichever tab is lit — and the button that fires it, standing
      // below. Every face is the same height (the tab row and two
      // sliders), so the page never resizes under a tab press. Its group IS
      // its box, so it is drawn with no well around it (pageIsWelled) and
      // measured without the well's padding.
      const tabbed = rowGroupHeight([SECTION_TABS_ROW, ROW_SLIDER, ROW_SLIDER]);
      return bareArea([tabbed, ROW_SEGMENTED], GROUP_GAP);
    }
    case 'patternTile':
      // The Tile page: the Repeat switch, with Make Colorable on the other
      // half of that same line — so still one row, not two.
      return contentArea([ROW_SWITCH]);
    case 'patternTiles':
      // The arming grid: two rows of square buttons.
      return contentArea([PATTERN_TILE_GRID]);
    case 'patternTools': {
      // Grid actions and Borders, plus Repeat when the pattern can take it
      // and the Sets row when the host offers a tile-set filter. (Random
      // and Erase left for the Tiles page, where they sit beside the tiles
      // they compete with.) The Sets row's filter opens as a full-screen
      // takeover (PatternSetsModal), so the page reserves nothing for it.
      const setCount = ctx.patternTileSetCount ?? 0;
      const mainRows = 2 + (ctx.patternCanRepeat ? 1 : 0) + (setCount > 0 ? 1 : 0);
      return contentArea(new Array(mainRows).fill(ROW_SEGMENTED));
    }
    case 'patternShapes':
      // The tile-set filter: one SQUARE per sprite family, five across
      // (PATTERN_TILE_SET_COLUMNS), so today's five families are one line
      // and a sixth family would start a second. The page reserves a line
      // even with nothing to show, which is what an unopened page of this
      // kind renders.
      return contentArea([patternTileSetGridHeight(ctx.patternTileSetCount ?? 0)]);
    case 'patternSymmetry':
      // The mode grid: twelve buttons (the eleven modes and Off), six
      // across, two rows — at every sheet width, because the rows are
      // sliced at six (PATTERN_SYMMETRY_COLUMNS) and the cells divide
      // whatever width they are given rather than each keeping a square's.
      return contentArea([PATTERN_SYMMETRY_GRID]);
    case 'layout':
      // Horizontal and Vertical, plus Arrange when the host offers Grid.
      return contentArea([
        ROW_SEGMENTED, ROW_SEGMENTED,
        ...(ctx.layoutHasGrid ? [ROW_SEGMENTED] : []),
      ]);
    case 'text':
      // The text itself: the ink's hue row, and Size under it.
      return contentArea([
        ...(ctx.textColor ? [ROW_SLIDER] : []),
        ROW_SLIDER,
      ]);
    case 'font':
      // Font pill and Weight segmented. Size reads on the Text page, beside
      // the ink it sizes.
      return contentArea([ROW_PILL, ROW_SEGMENTED]);
    case 'spacing':
      // Char, Line and Bend, a slider row each.
      return contentArea([ROW_SLIDER, ROW_SLIDER, ROW_SLIDER]);
    case 'align':
      // The horizontal and the vertical alignment rows.
      return contentArea([ROW_SEGMENTED, ROW_SEGMENTED]);
    case 'effects':
      // The Add / Remove buttons, TWO to a line (EFFECT_BUTTON_COLUMNS), so
      // the page is a line taller once the selection offers more than two —
      // and no well around them (pageIsWelled), so no padding of the well's
      // either: the grid and its cushion are the whole page.
      return bareArea([effectButtonGridHeight(
        ctx.effectButtonCount ?? EFFECT_BUTTON_COLUMNS,
      )]);
    case 'shadow':
    case 'glowOuter':
    case 'glowInner': {
      // The XY pad and its three sliders (Blur / Spread / Opacity) side by
      // side — the same height by construction, SHADOW_PAD_SIZE being
      // exactly those three rows — and then, where the host has a colour to
      // write, one FULL-WIDTH hue row under both columns. The colour row
      // used to stand in the right-hand column, which grew the page past
      // the pad; it is a row of the page now, so it adds its own height
      // rather than deepening the block beside the pad.
      //
      // A GLOW's page is the same arithmetic with the pad gone, and comes
      // out at the same number: the pad is exactly as tall as the three
      // sliders that stand beside it, so the block is those three rows
      // either way. Which is why moving between the effect tabs never
      // resizes the sheet.
      const block = Math.max(stack([ROW_SLIDER, ROW_SLIDER, ROW_SLIDER]), SHADOW_PAD_SIZE);
      return contentArea(ctx.effectColor ? [block, ROW_SLIDER] : [block]);
    }
    case 'lineStyle': {
      // The Style page: ONE tabbed box, the Copies page's shape — the tab
      // row, then the face. Every face is as tall as the Glyph face, whose
      // drawing pad (the Shadow page's square) stands beside its grid of
      // glyph squares (which wraps to at most GLYPH_GRID_LINES_MAX lines,
      // inside the pad's height); the other faces are two sliders each
      // (Placement's Density and Scatter, Rotation's, Scale's), so the
      // page never resizes under a tab press. Its group IS its box, so it
      // is drawn with no well around it (pageIsWelled) and measured
      // without the well's padding. No colour row: the glyphs wear the
      // Stroke page's ink.
      const face = Math.max(glyphGridHeight(GLYPH_GRID_LINES_MAX), stack([ROW_SLIDER, ROW_SLIDER]), SHADOW_PAD_SIZE);
      return bareArea([rowGroupHeight([SECTION_TABS_ROW, face])], GROUP_GAP);
    }
    default: {
      // Exhaustiveness guard: adding a SubmenuKey without giving it rows here
      // is a compile error, not a silently stunted page.
      const unhandled: never = own;
      return unhandled;
    }
  }
}

/** A host page's height: the host's element at the height it declares
 *  (with no well's padding when it is its own box — `bare`, the Copies
 *  page's arrangement), or its rows each by its kind — a page with no rows
 *  still stands one segmented row tall so the sheet is never empty. */
export function hostPageHeight(page: HostPageShape | undefined): number {
  if (page?.elementHeight !== undefined) {
    return page.bare ? bareArea([page.elementHeight]) : contentArea([page.elementHeight]);
  }
  if (!page?.rows || page.rows.length === 0) return contentArea([ROW_SEGMENTED]);
  return contentArea(hostRowHeights(page.rows));
}

/** How high some host rows stand one under another: what a host's own
 *  element that draws the panel's rows says it is (`HostPage.element`). */
export function hostRowsHeight(rows: readonly HostRowModel[]): number {
  return stack(hostRowHeights(rows.map(hostRowShape)));
}

/** Each host row's height by its kind: a stroke row is the Border page's
 *  Width and Dash sliders, and its hue row when it carries a colour; a
 *  hue row, a fade row and a slider stand alike; an actions row is a
 *  segmented row; a note is as many lines as its host gave it. */
export function hostRowHeights(rows: readonly HostRowShape[]): number[] {
  const out: number[] = [];
  for (const row of rows) {
    switch (row.kind) {
      case 'slider': case 'color': case 'fade': out.push(ROW_SLIDER); break;
      case 'stroke': out.push(ROW_SLIDER, ...(row.dashless ? [] : [ROW_SLIDER]), ...(row.colored ? [ROW_SLIDER] : [])); break;
      case 'switch': out.push(ROW_SWITCH); break;
      case 'cards': out.push(ROW_CARDS); break;
      case 'swatchStates': out.push(ROW_SWATCH_STATES); break;
      case 'segmented': case 'actions': out.push(ROW_SEGMENTED); break;
      case 'note': out.push(NOTE_LINE * Math.max(1, row.lines ?? 1)); break;
      default: {
        const unhandled: never = row.kind;
        return unhandled;
      }
    }
  }
  return out;
}

/** How tall an ABSENT effect's page stands: the one Add button
 *  (EmptyEffectBar), a segmented row tall, in the well's chrome — not the
 *  controls that will swap in once it is pressed. Without this a fill-less
 *  shape's Fill tab stood as tall as the controls it wasn't showing. */
export function emptyEffectHeight(): number {
  return contentArea([ROW_SEGMENTED]);
}

/** How tall the Edit sheet stands: its tab row, then — when a page is
 *  showing — the content area holding it (`content`, a
 *  {@link submenuHeight}) and, when that page can be removed, the Remove line
 *  under it; then the bottom padding and the clearance its last row keeps
 *  off the screen's edge ({@link sheetBottomInset}). A sheet whose
 *  tabs are all one-press actions (a group's Ungroup) shows no content area at
 *  all, and is the tabs alone. */
export function editSheetHeight(
  content: number | null,
  opts: { removable?: boolean; safeBottom?: number } = {},
): number {
  return SHEET_PAD_TOP + SHEET_TABS
    + (content != null ? SHEET_CONTENT_TOP + content : 0)
    + (content != null && opts.removable ? SHEET_REMOVE : 0)
    + sheetBottomInset(opts.safeBottom);
}
