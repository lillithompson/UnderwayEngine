// The subtype-specific option menus a vector (SVG) selection gets, mirroring
// `imageEdit.ts` for images: an ordered list of actions per subtype, kept pure
// (no react-native) so the tables are unit-tested in node while the component
// owns only the animation.
//
// Every vector subtype offers Stroke — a path IS its stroke, so there is no
// vector object the control doesn't apply to. The table is keyed by subtype
// rather than being one flat list so a subtype can diverge, which is exactly
// what the second action does: it is Fill on the shapes the tools draw CLOSED
// (a rectangle, a circle), which alone have an interior to paint, and Endpoints
// on the OPEN ones (a line, an arc, a freehand stroke), which alone have loose
// ends to decorate. The two are complements — no subtype offers both, and none
// of the drawing subtypes offers neither.

import type { SVGSubtypeKind } from '../adapter';

/** The vector-specific editing actions.
 *
 *  - `stroke` opens the Stroke page — the Border page's rows (Width /
 *    Position / Dash) plus its color swatch, pointed at the path's own
 *    stroke.
 *  - `shape` opens the Shape page — the Radius slider that rounds the
 *    path's own corners, on the subtypes whose corners are LINE→LINE joins
 *    (the rectangle, the polygon and the free closed shape Merge makes;
 *    see {@link svgHasShape}).
 *  - `fill` opens the Fill bar — the image Tint bar's rows (Type / Stops /
 *    Angle / Opacity / Blend) plus its gradient swatch, pointed at the closed
 *    path's interior.
 *  - `endpoints` opens the Endpoints page — a marker (none / circle / arrow)
 *    for each of an open path's two loose ends. (The cap control that used
 *    to sit under them is gone; see EndpointsBar.)
 *  - `effects` opens the Effects page — the same page an image and a text
 *    open, holding the drop shadow and the two glows, cast by the path
 *    instead of by a box.
 *  - `opacity` opens the Opacity bar — the whole object's render opacity plus
 *    an edge soften (0 = hard edges, 1 = transparent toward the edges).
 *  - `transform` opens the Copies page — Create copies: a count, a position
 *    offset, a scale and a rotation offset, each copy laid the offsets past
 *    the one before. Every subtype has it; a line repeats as readily as a
 *    shape. (The key predates the page's rename; the object's own rotation
 *    is the two-finger twist and the selection tool's Rotate slider.)
 *  - `offset` opens the Offset page — rings a fixed distance off the path's
 *    edge, outside or inside. Offered where the host lays them
 *    (`opts.offset`). */
export type SVGEditAction = 'stroke' | 'shape' | 'fill' | 'pattern' | 'endpoints' | 'effects' | 'opacity' | 'transform' | 'offset';

export interface SVGEditOption {
  action: SVGEditAction;
  /** Short caption under the icon. */
  label: string;
  /** MaterialCommunityIcons glyph name. */
  icon: string;
}

/** Per-subtype glyphs for the Stroke button, so the option row reads as
 *  belonging to the selected shape. */
const STROKE_ICON: Record<SVGSubtypeKind, string> = {
  line: 'vector-line',
  arc: 'vector-radius',
  rectangle: 'vector-rectangle',
  circle: 'vector-circle',
  polygon: 'vector-polygon',
  shape: 'shape-outline',
  stroke: 'vector-polyline',
};

/**
 * Whether a subtype offers the Fill bar BY ITS KIND.
 *
 * A fill needs an enclosed interior to paint, so it is CLOSED-PATH ONLY — and
 * every closed subtype takes it: the three the shape tools author
 * (`rectangle`, from the line tool's rectangle mode, `circle`, from the arc
 * tool's, and `polygon`, from the polygon tool) and `shape`, the closed
 * freeform — a merged pair of strokes that met end to end, a join, a union
 * result, a preset. What closes is what fills; nothing about how the outline
 * came to be changes that.
 *
 * It is the DEFAULT answer, not the last word: the subtype says what the tool
 * that drew the object offers, and an object can enclose an area the subtype
 * knows nothing about — a merge of several lines is subtype `stroke`, loose
 * ends and all, and may still hold a perfectly good closed loop. The host
 * answers that geometrically (`svgEnclosesArea`) and hands it to
 * {@link svgEditOptions} as `encloses`.
 */
export function svgHasFill(subtype: SVGSubtypeKind): boolean {
  return subtype === 'rectangle' || subtype === 'circle'
    || subtype === 'polygon' || subtype === 'shape';
}

/**
 * Whether a subtype offers the Endpoints bar.
 *
 * A decorated end needs a LOOSE end to sit on, so it is open-path only — the
 * exact complement of {@link svgHasFill}, minus `shape`: a line, an arc and the
 * freehand draw tool's polyline. (`shape` is closed, so it is excluded here for
 * the same reason `circle` is; a preset shape has no loose end either.)
 */
export function svgHasEndpoints(subtype: SVGSubtypeKind): boolean {
  return subtype === 'line' || subtype === 'arc' || subtype === 'stroke';
}

/**
 * Whether a subtype offers the Opacity page (whole-object opacity + edge
 * soften).
 *
 * EVERY subtype does. It was once the closed shapes alone, on the reasoning
 * that softening an edge into transparency wants an enclosed silhouette —
 * but the first slider on that page is plain opacity, which a line wants as
 * much as a rectangle does, and fading one was simply unreachable. Kept as
 * a predicate rather than inlined: Effects and Opacity now go to every
 * subtype together, and naming them says so.
 */
export function svgHasOpacity(_subtype: SVGSubtypeKind): boolean {
  return true;
}

/**
 * Whether a subtype's stroke can be REMOVED — the Stroke page's Remove line,
 * which clears the object's stroke overrides back to the composition-wide
 * default.
 *
 * Only a CLOSED shape: it has an interior that goes on being a shape without
 * an outline. An OPEN path is nothing but its stroke — a line with no stroke
 * is not a fainter line, it is an invisible object you can still select and
 * drag — so the line is not offered, rather than offered and misleading.
 */
export function svgStrokeRemovable(subtype: SVGSubtypeKind): boolean {
  return !svgHasEndpoints(subtype);
}

/**
 * Whether the STROKE PAGE shows its Remove line, for what it is editing.
 *
 * Never over a PATTERN — a pattern object alone, or one among the vectors
 * of a mixed selection. A pattern's tiles are stroked paths and nothing
 * else: there is no pattern left without its line, the way there is no
 * open path left without one, so the line is not offered rather than
 * offered and inert. It used to hold only by accident (a pattern names no
 * subtype, and the fallback subtype happened to be the open path), which
 * the first host to answer `removable` for a pattern would have undone.
 *
 * Otherwise the HOST's answer for the selection when it gave one (asked of
 * every member — see ObjectPropertiesModel.strokeRemovable), else the
 * single selection's subtype ({@link svgStrokeRemovable}).
 */
export function strokePageRemovable(page: {
  /** A pattern object is among what the page edits. */
  pattern?: boolean;
  /** The host's answer for the selection, when it has one. */
  removable?: boolean;
  /** The option menu the selection shares. */
  subtype?: SVGSubtypeKind;
}): boolean {
  if (page.pattern) return false;
  return page.removable ?? svgStrokeRemovable(page.subtype ?? 'stroke');
}

/** A shape's Pattern page, by section: Tile, Symmetry, Shapes and — the
 *  tiles' own line — Stroke. */
export type SvgPatternSection = 'tile' | 'symmetry' | 'shapes' | 'stroke';

/**
 * Whether a shape's PATTERN PAGE shows its Remove line under `section`.
 *
 * Everywhere but STROKE. The line removes the PATTERN, and under Tile,
 * Symmetry and Shapes that is what it reads as. Under Stroke it stands
 * directly beneath Width, Dash and the ink, where every other page's
 * Remove takes away the thing the rows above it set — so there it reads as
 * "remove this stroke", which a pattern cannot do (see
 * {@link strokePageRemovable}), and pressing it took the whole pattern
 * instead. The pattern is still removed from any of the other three
 * sections, a tab away.
 */
export function svgPatternSectionRemovable(section: SvgPatternSection): boolean {
  return section !== 'stroke';
}

/**
 * Whether a subtype offers the Shape page — the Radius slider that rounds the
 * path's own corners. A control for the subtypes whose corners are LINE→LINE
 * joins (`roundPathCorners` only rounds those): the rectangle, the polygon,
 * and the free closed `shape` — what Merge makes of the shapes it unites,
 * which rounds as a shape from the shape menu does, every loop of it. A
 * circle has no corners, and an open path isn't offered the control.
 */
export function svgHasShape(subtype: SVGSubtypeKind): boolean {
  return subtype === 'rectangle' || subtype === 'polygon' || subtype === 'shape';
}

/** The option menu for one vector subtype, in display order. Stroke leads —
 *  it is the one action every subtype has — then Shape on the cornered
 *  closed ones, then the subtype's own next action: Fill — and the Pattern that
 *  goes over it — on the shapes that enclose an area, Endpoints on the
 *  paths that don't.
 *
 *  The last three are the SHARED TAIL every kind of object ends on, vector
 *  or not — Effects, Opacity, Copies — so the pages an image, a text and a
 *  line have in common sit in the same order wherever you are. */
export function svgEditOptions(
  subtype: SVGSubtypeKind,
  opts?: {
    /** Whether THIS object encloses an area, asked of its geometry rather
     *  than of its kind (the host's `svgEnclosesArea`). Omitted falls back
     *  to the subtype's own answer, which is right for everything a tool
     *  drew; a merged collection of lines is where the two differ, and it
     *  gets the interior pages on the strength of the loop it holds —
     *  keeping its Ends, which are just as real. */
    encloses?: boolean;
    /** Actions the HOST withholds from every vector on this page, tab and
     *  page alike — a format that fixes what a shape may look like (a
     *  solid black cut-out, say) takes the Stroke, Fill, Effects and
     *  Opacity pages off the row, since each is a door to a shape that
     *  looks some other way. Applied last, over whatever the subtype and
     *  the geometry offered, so a withheld action never comes back through
     *  either of them. Omitted → nothing withheld. */
    hidden?: readonly SVGEditAction[];
    /** Whether the host lays offset rings (`onOffsetCopies`), which is what
     *  puts the Offset tab on the row, beside Copies. */
    offset?: boolean;
  },
): readonly SVGEditOption[] {
  const options: SVGEditOption[] = [
    { action: 'stroke', label: 'Stroke', icon: STROKE_ICON[subtype] ?? STROKE_ICON.stroke },
  ];
  if (svgHasShape(subtype)) options.push({ action: 'shape', label: 'Shape', icon: 'rounded-corner' });
  if (opts?.encloses ?? svgHasFill(subtype)) {
    options.push({ action: 'fill', label: 'Fill', icon: 'format-color-fill' });
    options.push({ action: 'pattern', label: 'Pattern', icon: 'view-grid-outline' });
  }
  if (svgHasEndpoints(subtype)) options.push({ action: 'endpoints', label: 'Ends', icon: 'ray-start-end' });
  options.push({ action: 'effects', label: 'Effects', icon: 'box-shadow' });
  if (svgHasOpacity(subtype)) options.push({ action: 'opacity', label: 'Opacity', icon: 'opacity' });
  options.push({ action: 'transform', label: 'Copies', icon: 'content-copy' });
  if (opts?.offset) options.push({ action: 'offset', label: 'Offset', icon: 'vector-circle-variant' });
  const hidden = opts?.hidden;
  return hidden && hidden.length > 0 ? options.filter((o) => !hidden.includes(o.action)) : options;
}

/** Which of the Stroke page's optional rows a subtype offers. Width and Dash
 *  are universal (every stroke has a weight and can be dashed) and so aren't
 *  listed; this is the one a subtype can have no answer for.
 *
 *  - `position` (inside / center / outside) needs an enclosed area to align
 *    against, so it is closed-path only: a line, an arc and a freehand stroke
 *    have no inside and the row is dropped rather than shown inert.
 *
 *  (Radius used to be a Stroke row too; it is the Shape page now — see
 *  {@link svgHasShape}.) */
export function svgStrokeRows(subtype: SVGSubtypeKind): { position: boolean } {
  return {
    position: subtype === 'rectangle' || subtype === 'circle' || subtype === 'polygon'
      || subtype === 'shape',
  };
}

/** Every subtype's menu, for tests and for callers that want the whole table
 *  rather than one lookup. */
export const SVG_EDIT_OPTIONS: Readonly<Record<SVGSubtypeKind, readonly SVGEditOption[]>> = {
  line: svgEditOptions('line'),
  arc: svgEditOptions('arc'),
  rectangle: svgEditOptions('rectangle'),
  circle: svgEditOptions('circle'),
  polygon: svgEditOptions('polygon'),
  shape: svgEditOptions('shape'),
  stroke: svgEditOptions('stroke'),
};
