// The editor's single "active color": the swatch the toolbar shows, and the
// color every newly created stroke or border starts in — drawn paths, the
// line / arc / rectangle / circle shapes, and the Border bar's first border.
//
// One color, set from anywhere. Confirming a color in ANY tool's settings
// (the color tool, Stroke, Border, Drop Shadow, Tint, Text, a frame's
// Background, or the pattern studio) makes that color active, so the next
// stroke or border continues in the color the user was just working with
// instead of snapping back to a fixed default.
//
// And it outlives the page. The last color chosen is persisted
// (AppSettings.lastColor) and seeds the next page of ANY format, exactly as
// the last-chosen font does (fontPreference.ts): a user who works in red
// keeps working in red across files rather than re-picking it every time they
// start something.

import { BorderEffect, RGBColor } from '@/engine/types';
import { parseHexColor, rgbToHexColor } from './colorUtils';

/** White — the palette's first swatch (#FFFFFF, COLOR_PALETTE[0]), so the
 *  starting color is one the picker can round-trip to exactly. */
export const DEFAULT_ACTIVE_COLOR: RGBColor = { r: 255, g: 255, b: 255 };

/** The border width a freshly opened Border / Stroke bar starts at:
 *  6pt in world cells (design pt ÷ BASE_CELL_PX 16). */
export const DEFAULT_BORDER_WIDTH_CELLS = 0.375;

/**
 * The color a freshly opened page starts in, given the persisted last-chosen
 * color. Falls back to {@link DEFAULT_ACTIVE_COLOR} when nothing has been
 * chosen yet (absent) or the stored text is not a color — a page never opens
 * on a half-parsed hex.
 *
 * `openingColor` is a format's own declared starting ink (EditorConfig's
 * `openingColor`), and it OUTRANKS the remembered one: a format that names a
 * color is saying every page of it opens there, which the carry-across-files
 * memory would otherwise quietly override on the second visit. It is still
 * only a STARTING point — the first pick of the session replaces it, and is
 * remembered as usual.
 *
 * An unparseable opening color falls through to the remembered one rather
 * than to the default, so a typo in a config costs the format its opening
 * ink and nothing else.
 *
 * `keepLastColor` turns that ranking round for a page that has already been
 * STARTED: the opening ink is where a page BEGINS, so once the drawer has
 * opened one and picked a colour in it, re-opening it must not drag the
 * swatch back off their pick. Set by the shell for a PERSONAL opening ink
 * (EditorConfig.openingColorIsPersonal — the drawer's own colour on a
 * reaction or a redline, which seeds the start of the page and nothing
 * after it) and never for a format's own tint, which every page of that
 * game opens in. The opening ink still stands where nothing is remembered:
 * yielding to a colour that isn't there would open a reaction in white.
 */
export function resolveActiveColor(
  lastColor: string | null | undefined,
  openingColor?: string | null,
  opts?: { keepLastColor?: boolean },
): RGBColor {
  const opening = openingColor ? parseHexColor(openingColor) : null;
  const last = lastColor ? parseHexColor(lastColor) : null;
  if (opts?.keepLastColor && last) return last;
  if (opening) return opening;
  return last ?? DEFAULT_ACTIVE_COLOR;
}

/** How the active color is persisted: '#RRGGBB'. A string rather than an
 *  {r,g,b} record so the settings blob stays small and human-readable, and so
 *  a corrupt value is simply unparseable (see resolveActiveColor) rather than
 *  a partial color. */
export function storedActiveColor(color: RGBColor): string {
  return rgbToHexColor(color);
}

/** Keep only r/g/b. The pickers hand back their own color objects; storing
 *  one verbatim would carry whatever else it happens to hold into the
 *  document (and into its JSON). */
export function toRGB(color: RGBColor): RGBColor {
  return { r: color.r, g: color.g, b: color.b };
}

// ── Recently used colors ────────────────────────────────────────────
// The colour picker's ONE swatch row, after the eyedropper: white and
// black, which never leave it or move, then the five colours last brought
// into it, newest first. It is the whole palette the picker offers — the
// fixed nine-swatch grid it used to show underneath is gone, because a row
// that answers "the colours I am using" is worth more of that space than
// one that answers "the colours this app shipped with".
//
// A colour counts as USED when the picker closes on it (EditorShell's
// onConfirm), not while the wheel is being dragged: the row must not
// reshuffle under the finger that is picking from it, and a sweep of a hue
// handle is one colour chosen, not fifty. Nor does it reshuffle between
// visits for a colour it already holds: people go back to a square by where
// it is, so only a colour NEW to the row moves the others along. Persisted beside lastColor
// (AppSettings.recentColors) so the palette a user actually works in
// follows them across pages.

/** The row's cells beside the picker's eyedropper, the two of
 *  {@link FIXED_COLORS} among them. Push a colour onto a full row and the
 *  rightmost falls off the end. */
export const RECENT_COLORS_MAX = 7;

/** The row's first two cells, whatever has been picked: true white and true
 *  black. The wheel has to be dragged right into a corner to reach either,
 *  so neither is ever pushed off by the colours used since. */
export const FIXED_COLORS: readonly RGBColor[] = [
  { r: 255, g: 255, b: 255 }, // white
  { r: 0, g: 0, b: 0 },       // black
];

/** What the row holds before anyone has picked anything, and what a short
 *  stored list is padded back up to: a spectrum to start from, in the order
 *  the row reads. They are exact sRGB primaries so the wheel round-trips to
 *  each one precisely, and tapping one leaves it where it is, like any
 *  other colour the row holds. */
export const DEFAULT_RECENT_COLORS: readonly RGBColor[] = [
  ...FIXED_COLORS,
  { r: 255, g: 0, b: 0 },     // red
  { r: 255, g: 255, b: 0 },   // yellow
  { r: 0, g: 255, b: 0 },     // green
  { r: 0, g: 0, b: 255 },     // blue
  { r: 148, g: 0, b: 255 },   // purple
];

const sameRGB = (a: RGBColor, b: RGBColor) => a.r === b.r && a.g === b.g && a.b === b.b;

/** The row `colors` (newest first) make: {@link FIXED_COLORS}, then each
 *  colour once, at its first place, up to {@link RECENT_COLORS_MAX} cells. */
function swatchRow(colors: readonly RGBColor[]): RGBColor[] {
  const row = [...FIXED_COLORS];
  for (const c of colors) {
    if (row.length >= RECENT_COLORS_MAX) break;
    if (!row.some((r) => sameRGB(r, c))) row.push(c);
  }
  return row;
}

/** Add a closed picker's colour to the row. One that is in it already
 *  (exact RGB; white and black always are) leaves every square where it
 *  stands: a row that put each pick at its head would have a different
 *  colour under the finger every time. Only a colour new to the row goes in,
 *  next after white and black, and the rightmost falls off past
 *  {@link RECENT_COLORS_MAX}, however lately it was used: the row is in the
 *  order the colours came into it. */
export function pushRecentColor(recent: readonly RGBColor[], color: RGBColor): RGBColor[] {
  const row = swatchRow(recent);
  return row.some((c) => sameRGB(c, color)) ? row : swatchRow([toRGB(color), ...row]);
}

/** Parse the persisted row ('#RRGGBB' each), put white and black at its head
 *  (a row stored before they were fixed has them anywhere, or not at all),
 *  then pad the tail from {@link DEFAULT_RECENT_COLORS} so the row is
 *  always its full width. Unparseable entries are dropped rather than
 *  poisoning the rest, same contract as {@link resolveActiveColor}; nothing
 *  stored at all (a fresh install) is simply an empty list padded to the
 *  whole spectrum.
 *
 *  Padding SKIPS defaults already remembered, so a user who picked red
 *  keeps one red — where their pick put it — rather than meeting it again
 *  further down the row. */
export function resolveRecentColors(stored: readonly string[] | null | undefined): RGBColor[] {
  const parsed = (stored ?? []).map(parseHexColor).filter((c): c is RGBColor => c !== null);
  return swatchRow([...parsed, ...DEFAULT_RECENT_COLORS]);
}

/** How the row is persisted: '#RRGGBB' per cell, in the row's order. */
export function storedRecentColors(recent: readonly RGBColor[]): string[] {
  return recent.slice(0, RECENT_COLORS_MAX).map(rgbToHexColor);
}

/**
 * The border materialized when the Border controls are first opened on an
 * object that has none: a 6pt centered solid stroke in the active color.
 */
export function defaultBorderEffect(color: RGBColor = DEFAULT_ACTIVE_COLOR): BorderEffect {
  return {
    width: DEFAULT_BORDER_WIDTH_CELLS,
    position: 'center',
    dash: 0,
    color: toRGB(color),
  };
}
