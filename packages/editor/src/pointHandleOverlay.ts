import type { PointHandle } from './pointHandles';
import { SELECTION_BORDER_PX, SELECTION_COLOR } from './selectionOutline';

// The point handles drawn (`pointHandles.ts` lays them out): one `<svg>` a
// host mounts in the canvas's layer slot (`CanvasSurfaceHandle.layerSlot`,
// screen space, over the world layer, pointer-inert), redrawn by reference
// on every frame that moves a handle and never through React state.
// Presses do not reach it; they arrive through the canvas's gesture hooks,
// and the host hit-tests them with `hitPointHandle`.
//
// The look is the selection's corner handles' (CanvasSurface), so a point
// on a line reads as the same kind of thing as a corner of a box: a white
// square edged in dark grey, 10 px across at every zoom. A pinned point is
// a smaller square in the reverse inks, there to be seen and not taken. A
// "+" is a white disc with a cross in the selection blue. The point in
// hand is filled with that blue; a point that moves with it is edged in it.
//
// The whole overlay is six paths, one per look, in a fixed order, so a
// frame writes at most six `d` attributes and mints nothing, however many
// handles there are. Points are drawn over the "+", the lit ones last.

/** A point's square, in screen px across: the corner handle's (CanvasSurface's `HANDLE_SIZE_PX`). */
export const POINT_HANDLE_SIZE_PX = 10;
/** A point's fill: the corner handle's (CanvasSurface's `HANDLE_FILL`). */
export const POINT_HANDLE_FILL = '#ffffff';
/** A point's edge: the corner handle's (CanvasSurface's `HANDLE_BORDER`). */
export const POINT_HANDLE_BORDER = '#333333';
/** The edge's width, screen px: the corner handle's `1px solid` border. */
export const POINT_HANDLE_BORDER_PX = 1;

/** A pinned point's square, screen px across, in the reverse inks. */
export const PINNED_MARK_SIZE_PX = 6;

/** A "+": the disc's width across, and its cross's, screen px. */
export const INSERT_HANDLE_SIZE_PX = 12;
export const INSERT_CROSS_SIZE_PX = 6;
/** The cross's line, screen px. */
export const INSERT_CROSS_WIDTH_PX = 1.5;

/** The six looks, in the order they are drawn (later is on top). */
export const POINT_HANDLE_LAYERS = ['pinned', 'insert', 'insertCross', 'point', 'linked', 'selected'] as const;
export type PointHandleLayer = (typeof POINT_HANDLE_LAYERS)[number];

/** Each look's paint, set once when the overlay is mounted. */
const LAYER_PAINT: Record<PointHandleLayer, Record<string, string>> = {
  pinned: { fill: POINT_HANDLE_BORDER, stroke: POINT_HANDLE_FILL, 'stroke-width': String(POINT_HANDLE_BORDER_PX) },
  insert: { fill: POINT_HANDLE_FILL, stroke: POINT_HANDLE_BORDER, 'stroke-width': String(POINT_HANDLE_BORDER_PX) },
  insertCross: {
    fill: 'none', stroke: SELECTION_COLOR, 'stroke-width': String(INSERT_CROSS_WIDTH_PX), 'stroke-linecap': 'round',
  },
  point: { fill: POINT_HANDLE_FILL, stroke: POINT_HANDLE_BORDER, 'stroke-width': String(POINT_HANDLE_BORDER_PX) },
  linked: { fill: POINT_HANDLE_FILL, stroke: SELECTION_COLOR, 'stroke-width': String(SELECTION_BORDER_PX) },
  selected: { fill: SELECTION_COLOR, stroke: POINT_HANDLE_BORDER, 'stroke-width': String(POINT_HANDLE_BORDER_PX) },
};

/**
 * A square whose OUTER edge is `size` px across, centred on (x, y), for an
 * edge `edge` px wide: a stroke is centred on its path, so the path runs
 * half the edge inside, as the corner handle's border-box border does.
 */
function square(x: number, y: number, size: number, edge: number): string {
  const side = size - edge;
  const h = side / 2;
  return `M${x - h} ${y - h}h${side}v${side}h${-side}Z`;
}

/** A disc whose outer edge is `size` px across, centred on (x, y), as two arcs. */
function disc(x: number, y: number, size: number, edge: number): string {
  const r = (size - edge) / 2;
  return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
}

/** The "+" cross, centred on (x, y). */
function cross(x: number, y: number): string {
  const c = INSERT_CROSS_SIZE_PX / 2;
  return `M${x - c} ${y}h${2 * c}M${x} ${y - c}v${2 * c}`;
}

/** The path data of each look for `handles`, in screen px; '' for a look with none. */
export function pointHandlePaths(handles: readonly PointHandle[]): Record<PointHandleLayer, string> {
  const d: Record<PointHandleLayer, string> = {
    pinned: '', insert: '', insertCross: '', point: '', linked: '', selected: '',
  };
  for (const h of handles) {
    if (h.kind === 'pinned') {
      d.pinned += square(h.x, h.y, PINNED_MARK_SIZE_PX, POINT_HANDLE_BORDER_PX);
    } else if (h.kind === 'insert') {
      d.insert += disc(h.x, h.y, INSERT_HANDLE_SIZE_PX, POINT_HANDLE_BORDER_PX);
      d.insertCross += cross(h.x, h.y);
    } else if (h.lit === 'linked') {
      d.linked += square(h.x, h.y, POINT_HANDLE_SIZE_PX, SELECTION_BORDER_PX);
    } else {
      const layer = h.lit === 'selected' ? 'selected' : 'point';
      d[layer] += square(h.x, h.y, POINT_HANDLE_SIZE_PX, POINT_HANDLE_BORDER_PX);
    }
  }
  return d;
}

/** The overlay as mounted. */
export interface PointHandleOverlay {
  /**
   * The overlay's own `<svg>`, filling the slot. A host may draw marks of
   * its own in it, beside the handles' group, so the two share one layer.
   */
  readonly svg: SVGSVGElement;
  /**
   * Draw exactly these handles, replacing the last ones: per frame during
   * a drag, and after anything that moves the line or the camera. An empty
   * list draws nothing. A look whose path is unchanged is not rewritten.
   */
  draw(handles: readonly PointHandle[]): void;
  /** Take the `<svg>` out of the slot. A draw after it does nothing. */
  destroy(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg' as const;

/** The `<svg>`'s box: the slot's, with handles free to overhang its edge. */
const OVERLAY_STYLE =
  'position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none';

/** Mount the overlay's `<svg>` as the last child of `slot` (the canvas's layer slot). */
export function mountPointHandleOverlay(slot: HTMLElement): PointHandleOverlay {
  const doc = slot.ownerDocument;
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('data-point-handle-overlay', '');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('style', OVERLAY_STYLE);
  const group = doc.createElementNS(SVG_NS, 'g');
  group.setAttribute('data-point-handles', '');
  const paths = POINT_HANDLE_LAYERS.map((layer) => {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('data-point-handles', layer);
    for (const [name, value] of Object.entries(LAYER_PAINT[layer])) path.setAttribute(name, value);
    path.setAttribute('d', '');
    group.appendChild(path);
    return path;
  });
  svg.appendChild(group);
  slot.appendChild(svg);

  const written: string[] = POINT_HANDLE_LAYERS.map(() => '');
  let mounted = true;
  return {
    svg,
    draw(handles) {
      if (!mounted) return;
      const d = pointHandlePaths(handles);
      POINT_HANDLE_LAYERS.forEach((layer, i) => {
        if (written[i] === d[layer]) return;
        written[i] = d[layer];
        paths[i].setAttribute('d', d[layer]);
      });
    },
    destroy() {
      if (!mounted) return;
      mounted = false;
      svg.remove();
    },
  };
}
