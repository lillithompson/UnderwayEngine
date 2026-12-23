import storage from './storage';
import { bakeStoredFades } from './fadeBake';
import { Layer, CellState, GridLevel, LAYER_PX, CompositionEntry, CompositionState, CompositionFigure, Camera, FileConfig, GridKind, CanvasPaintIsland, ClipBox, GroupNode, SVGObject, SVGSubpath, ImageObject, ImagePaintOverlay, BlendMode, PaintObject, PatternObject, PatternSymmetry, PathSegment, RGBColor, SVGDesignTemplate, TextObject, Paint, makeViewport, initDirtyRects, markFullDirty, hideHeavyLayerFields } from './types';
import { normalizeCanvasPaintIslands, paintTilesContentRect } from './canvasPaint';
import { mintPaintObjectId } from './paintObject';
import { createCellGrid, rebuildPixelData } from './cells';
import { bakeFile } from './bake';
import { exportToSVG } from './svgExport';
import { serializeFile, deserializeFile, evictCacheForFile } from './binaryFormat';
import { logToNative } from '@/native-shell/bridge/webBridge';
import { deriveSceneOrderFromKindArrays, repairSceneOrder } from './compositionOps';
import { normalizeStrokeScale } from './strokeScale';
import { normalizeComposition } from './compositionNormalize';
import { fromBase64, toBase64 } from './pngcodec';
import { holdImageAssets, imageAssetKey, loadImageAssets, purgeImageAssets, rememberImageAsset, sweepImageAssets } from './imageAssetStore';
import type { CachedFigureSVG } from './svgFigureBuilders';

// ── Storage Keys ────────────────────────────────────────────────────

function metaKey(fileId: string): string {
  return `file_meta_${fileId}`;
}

// ── Layer Metadata (JSON-safe) ──────────────────────────────────────

export interface LayerMeta {
  id: string;
  name: string;
  level: GridLevel;
  visible: boolean;
  opacity: number;
  order: number;
  shiftX?: 0 | 0.5;
  shiftY?: 0 | 0.5;
  locked?: boolean;
  cells: (CellState | null)[][];
  cellsGeneration?: number;
  edgeRowTop?: (CellState | null)[] | null;
  edgeColLeft?: (CellState | null)[] | null;
  edgeCorner?: CellState | null;
}

export interface FileMeta {
  activeLayerId: string;
  layers: LayerMeta[];
  widthL0?: number;
  heightL0?: number;
  originL0X?: number;
  originL0Y?: number;
  clipBox?: ClipBox;
}

// ── Save ────────────────────────────────────────────────────────────

export async function saveFileState(
  fileId: string,
  layers: Layer[],
  activeLayerId: string,
  widthL0?: number,
  heightL0?: number,
  originL0X: number = 0,
  originL0Y: number = 0,
  clipBox?: ClipBox | null,
): Promise<void> {
  const layerMetas: LayerMeta[] = layers.map((l) => ({
    id: l.id,
    name: l.name,
    level: l.level,
    visible: l.visible,
    opacity: l.opacity,
    order: l.order,
    shiftX: l.shiftX,
    shiftY: l.shiftY,
    locked: l.locked,
    cells: l.cells,
    cellsGeneration: l.cellsGeneration,
    edgeRowTop: l.edgeRowTop,
    edgeColLeft: l.edgeColLeft,
    edgeCorner: l.edgeCorner,
  }));

  const bytes = serializeFile(layerMetas, activeLayerId, widthL0 ?? 32, heightL0 ?? 32, fileId, originL0X, originL0Y, clipBox);
  await storage.setBinary(metaKey(fileId), bytes);
}

// ── Layer Reconstruction ─────────────────────────────────────────────

/** Shared 0-byte buffer reused by metaToLayersLite to avoid per-layer allocations. */
const EMPTY_U8 = new Uint8Array(0);
const EMPTY_U32 = new Uint32Array(0);

export function metaToLayers(meta: FileMeta): Layer[] {
  const layers: Layer[] = [];
  for (const lm of meta.layers) {
    const data = new Uint8Array(LAYER_PX * LAYER_PX * 4);
    const layer: Layer = hideHeavyLayerFields({
      id: lm.id,
      name: lm.name,
      level: lm.level,
      visible: lm.visible,
      opacity: lm.opacity,
      order: lm.order,
      shiftX: (lm.shiftX ?? 0) as 0 | 0.5,
      shiftY: (lm.shiftY ?? 0) as 0 | 0.5,
      locked: lm.locked ?? false,
      data,
      dataU32: new Uint32Array(data.buffer),
      dirtyRects: initDirtyRects(),
      dirtyRectCount: 0,
      cells: lm.cells ?? createCellGrid(lm.level),
      cellsGeneration: 0,
      edgeRowTop: lm.edgeRowTop ?? null,
      edgeColLeft: lm.edgeColLeft ?? null,
      edgeCorner: lm.edgeCorner ?? null,
    });
    rebuildPixelData(layer);
    markFullDirty(layer);
    layers.push(layer);
  }
  return layers;
}

/**
 * Lightweight layer reconstruction that skips 16 MB pixel buffer allocation
 * and rebuildPixelData. Suitable for SVG export which only reads cell data.
 */
function metaToLayersLite(meta: FileMeta): Layer[] {
  const layers: Layer[] = [];
  for (const lm of meta.layers) {
    const layer: Layer = hideHeavyLayerFields({
      id: lm.id,
      name: lm.name,
      level: lm.level,
      visible: lm.visible,
      opacity: lm.opacity,
      order: lm.order,
      shiftX: (lm.shiftX ?? 0) as 0 | 0.5,
      shiftY: (lm.shiftY ?? 0) as 0 | 0.5,
      locked: lm.locked ?? false,
      data: EMPTY_U8,
      dataU32: EMPTY_U32,
      dirtyRects: initDirtyRects(),
      dirtyRectCount: 0,
      cells: lm.cells ?? createCellGrid(lm.level),
      cellsGeneration: 0,
      edgeRowTop: lm.edgeRowTop ?? null,
      edgeColLeft: lm.edgeColLeft ?? null,
      edgeCorner: lm.edgeCorner ?? null,
    });
    layers.push(layer);
  }
  return layers;
}

// ── Load ────────────────────────────────────────────────────────────

export async function loadFileState(
  fileId: string,
): Promise<{ layers: Layer[]; activeLayerId: string; widthL0: number; heightL0: number; originL0X: number; originL0Y: number } | null> {
  const bytes = await storage.getBinary(metaKey(fileId));
  if (!bytes) return null;

  const fileMeta = deserializeFile(bytes);
  evictCacheForFile(fileId);
  const layers = metaToLayers(fileMeta);

  return {
    layers,
    activeLayerId: fileMeta.activeLayerId,
    widthL0: fileMeta.widthL0 ?? 32,
    heightL0: fileMeta.heightL0 ?? 32,
    originL0X: fileMeta.originL0X ?? 0,
    originL0Y: fileMeta.originL0Y ?? 0,
  };
}

/**
 * Lightweight variant of loadFileState that skips pixel buffer allocation.
 * Returns layers with cell data but empty pixel buffers — suitable for
 * SVG export and other paths that only read layer.cells.
 */
export async function loadFileStateLite(
  fileId: string,
): Promise<{ layers: Layer[]; activeLayerId: string; widthL0: number; heightL0: number; originL0X: number; originL0Y: number } | null> {
  const bytes = await storage.getBinary(metaKey(fileId));
  if (!bytes) return null;

  const fileMeta = deserializeFile(bytes);
  const layers = metaToLayersLite(fileMeta);

  return {
    layers,
    activeLayerId: fileMeta.activeLayerId,
    widthL0: fileMeta.widthL0 ?? 32,
    heightL0: fileMeta.heightL0 ?? 32,
    originL0X: fileMeta.originL0X ?? 0,
    originL0Y: fileMeta.originL0Y ?? 0,
  };
}

// ── Clip Box ────────────────────────────────────────────────────────

function clipBoxKey(fileId: string): string {
  return `clip_box_${fileId}`;
}

export async function saveClipBox(fileId: string, clipBox: ClipBox | null): Promise<void> {
  if (clipBox) {
    await storage.setItem(clipBoxKey(fileId), JSON.stringify(clipBox));
  } else {
    await storage.removeItem(clipBoxKey(fileId));
  }
}

export async function loadClipBox(fileId: string): Promise<ClipBox | null> {
  const raw = await storage.getItem(clipBoxKey(fileId));
  if (!raw) return null;
  return JSON.parse(raw);
}

// ── Compositions ─────────────────────────────────────────────────────

const COMPOSITIONS_KEY = 'compositions';

function compMetaKey(id: string): string {
  return `comp_meta_${id}`;
}

function compThumbKey(id: string): string {
  return `comp_thumb_${id}`;
}

export async function saveCompositionList(entries: CompositionEntry[]): Promise<void> {
  await storage.setItem(COMPOSITIONS_KEY, JSON.stringify(entries));
}

export async function loadCompositionList(): Promise<CompositionEntry[]> {
  const raw = await storage.getItem(COMPOSITIONS_KEY);
  if (!raw) return [];
  return JSON.parse(raw);
}

// Eagerly prefetch the composition list so it's ready before the screen mounts
let _prefetchedList: Promise<CompositionEntry[]> | null = null;

export function prefetchCompositionList(): void {
  if (!_prefetchedList) {
    _prefetchedList = loadCompositionList();
  }
}

export function getPrefetchedCompositionList(): Promise<CompositionEntry[]> {
  if (_prefetchedList) {
    const p = _prefetchedList;
    _prefetchedList = null;
    return p;
  }
  return loadCompositionList();
}

interface CompMeta {
  name: string;
  figures: CompositionFigure[];
  groups?: GroupNode[];
  /** SVG scene nodes (lines, arcs, and joined paths). */
  svgObjects?: SVGObject[];
  /** Reference-image scene nodes; absent on compositions saved before
   *  images existed. Pixel bytes are stored separately by `imageId` in
   *  binary keys (see `imgBlobKey`) so the JSON stays small and a
   *  duplicate node doesn't multiply storage. */
  images?: ImageObject[];
  /** Text scene nodes (v29+); absent on compositions saved before text
   *  existed. JSON-safe as-is (no Maps / binary payloads). */
  texts?: TextObject[];
  /** Canvas background paint (v29+); absent = renderer default. */
  background?: Paint;
  /** Paint island scene nodes (v52+): each object's SCALAR fields only —
   *  the tile bytes live in their own binary key per object (see
   *  `pntBlobKey`), so the debounced autosave never re-stringifies
   *  megabytes of raster into this JSON. Older saves' retired global
   *  `canvasPaint` layer is deliberately ignored on load (breaking
   *  change: the layer model was replaced by these scene objects). */
  paintObjects?: unknown[];
  /** Inline tile-pattern scene nodes (v54+); absent on older saves.
   *  JSON-safe as-is (plain cell-state objects, no Maps / binary). */
  patternObjects?: PatternObject[];
  /** Unified back→front paint order across every scene-object kind.
   *  Absent on older saves; the loader derives it from the kind arrays in
   *  the legacy fixed paint order. */
  sceneOrder?: string[];
  /** Last RGB color picked in the figure editor / line color picker. */
  lastChosenColor?: RGBColor;
  /** Custom colors saved with this composition; populated as the user picks
   *  non-default colors via the composer's color tool. Absent on older saves. */
  customColors?: RGBColor[];
  camera: Camera;
  /** Composition snap grid level — unbounded integer. */
  gridLevel?: number;
  /** The snap grid's lattice. Written only for a page of triangles: absent
   *  is squares, so a page of squares saves the meta it always did. */
  gridKind?: GridKind;
  strokeScale?: number;
  gridIntensity?: number;
  /** Canvas-level painting symmetry + the frame it mirrors within (world
   *  cells). Absent on older saves and while symmetry is off. */
  symmetry?: PatternSymmetry;
  symmetryFrame?: { cellX: number; cellY: number; cellWidth: number; cellHeight: number };
  /** Host-data chunks (format v70+), the bytes as base64 per key. Carried
   *  as they are, so a composition that comes in from another host's
   *  `.tile` and goes out again keeps what that host put in it. Absent
   *  when there are none. */
  hostChunks?: Record<string, string>;
}

/**
 * Drop every session-lifetime cache this module keeps: the composition-meta
 * write-through cache, the paint-tile skip cache, and the set of image blob
 * keys already known to be stored. Also clears the asset store's byte caches
 * and storage's key set.
 *
 * For a caller that empties the underlying store out from under us — the
 * developer "reset app" wipe. Each of these caches answers a question about
 * what IS stored ("do I already have this blob?", "have these tiles
 * changed?"), and a wipe makes every answer wrong in the direction that
 * loses data: the next save would skip writing bytes the store no longer
 * holds, and the page would come back without its photos.
 */
export function resetPersistenceCaches(): void {
  const w = globalThis as any;
  w.__facetCompMetaCache = undefined;
  w.__facetPaintBlobCache = undefined;
  w.__facetImageBlobPresent = undefined;
  purgeImageAssets();
  storage.resetKeyCache?.();
}

/** Storage key for an image's raw bytes — see imageAssetStore, which owns
 *  the key shape, the byte-budgeted cache in front of it, and the janitor
 *  that collects it (sweepImageAssets). Keyed by `imageId` only (not by
 *  composition id) so duplicates and cross-composition uses share the same
 *  blob — which is also why nothing here deletes one by name. */
const imgBlobKey = imageAssetKey;

/** Storage key for a paint island's packed tile bytes. Keyed by the paint
 *  object's own id — unlike image blobs the bytes are MUTABLE (every stroke
 *  swaps the tile array), so they are never shared across objects and a
 *  duplicate must copy under a fresh id. Collected by the same janitor as
 *  imgblob_ (imageAssetStore's sweepImageAssets), rather than a second one
 *  of its own. */
function pntBlobKey(paintId: string): string {
  return `pntblob_${paintId}`;
}

// ── Paint tile pack (binary form of PaintObject.tiles) ─────────────
//
// Little-endian: u8 version(1), u16 tileCount, then per tile
// f32 x, f32 y, f32 widthCells, u16 cols, u16 rows, cols×rows×4 rgba.
// Tile blend is not stored: island tiles are always 'normal' (brush blend
// modes bake destructively at stamp time — see canvasPaint.ts).

const PAINT_TILE_PACK_VERSION = 1;

function packPaintTiles(tiles: readonly CanvasPaintIsland[]): Uint8Array {
  let size = 1 + 2;
  for (const t of tiles) size += 4 * 3 + 2 + 2 + t.overlay.rgba.length;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let pos = 0;
  view.setUint8(pos, PAINT_TILE_PACK_VERSION); pos += 1;
  view.setUint16(pos, tiles.length, true); pos += 2;
  for (const t of tiles) {
    view.setFloat32(pos, t.x, true); pos += 4;
    view.setFloat32(pos, t.y, true); pos += 4;
    view.setFloat32(pos, t.widthCells, true); pos += 4;
    view.setUint16(pos, t.overlay.cols, true); pos += 2;
    view.setUint16(pos, t.overlay.rows, true); pos += 2;
    out.set(t.overlay.rgba, pos); pos += t.overlay.rgba.length;
  }
  return out;
}

function unpackPaintTiles(bytes: Uint8Array): CanvasPaintIsland[] | undefined {
  if (bytes.length < 3) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const version = view.getUint8(pos); pos += 1;
  if (version !== PAINT_TILE_PACK_VERSION) return undefined;
  const count = view.getUint16(pos, true); pos += 2;
  const tiles: CanvasPaintIsland[] = [];
  for (let i = 0; i < count; i++) {
    if (pos + 16 > bytes.length) return undefined;
    const x = view.getFloat32(pos, true); pos += 4;
    const y = view.getFloat32(pos, true); pos += 4;
    const widthCells = view.getFloat32(pos, true); pos += 4;
    const cols = view.getUint16(pos, true); pos += 2;
    const rows = view.getUint16(pos, true); pos += 2;
    const len = cols * rows * 4;
    if (cols <= 0 || rows <= 0 || pos + len > bytes.length) return undefined;
    tiles.push({
      x, y, widthCells,
      overlay: { cols, rows, rgba: bytes.slice(pos, pos + len), blend: 'normal' },
    });
    pos += len;
  }
  return tiles;
}

// Skip-if-unchanged cache for paint blob writes: paintId → the tiles array
// reference last written. Commits swap the array (tiles are
// immutable-by-convention), so reference equality is exactly "bytes
// unchanged" — the debounced autosave then skips untouched islands.
// globalThis-hosted for the same chunk-duplication reason as the meta cache.
function _getPaintBlobCache(): Map<string, readonly CanvasPaintIsland[]> {
  const w = globalThis as any;
  if (!w.__facetPaintBlobCache) w.__facetPaintBlobCache = new Map<string, readonly CanvasPaintIsland[]>();
  return w.__facetPaintBlobCache;
}

// Which image blob keys this session has already seen in storage. Image
// bytes are IMMUTABLE per imageId (a new id is minted for new bytes), so
// "present" is a fact that never goes back on itself and one answer serves
// the rest of the session. globalThis-hosted, like the caches above.
function _getImageBlobPresent(): Set<string> {
  const w = globalThis as any;
  if (!w.__facetImageBlobPresent) w.__facetImageBlobPresent = new Set<string>();
  return w.__facetImageBlobPresent;
}

/** A paint object's JSON-safe meta form: scalar fields only, tiles omitted
 *  (they go to the object's own binary key). */
function serializePaintForMeta(p: PaintObject): unknown {
  const { tiles: _tiles, ...scalar } = p;
  return scalar;
}

/** Revive one paint object's scalar fields from meta. Tiles are hydrated
 *  separately (loadCompositionState); anything structurally unusable →
 *  undefined so the object is dropped rather than poisoning the scene. */
function migratePaintObjectMeta(v: any): Omit<PaintObject, 'tiles'> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  if (typeof v.id !== 'string' || !v.id.startsWith('pnt_')) return undefined;
  const nums = [v.cellX, v.cellY, v.cellWidth, v.cellHeight];
  if (!nums.every((n: any) => Number.isFinite(n))) return undefined;
  return v as Omit<PaintObject, 'tiles'>;
}

/** Revive pattern objects from meta. Structurally unusable records are
 *  dropped rather than poisoning the scene; cells arrays are clamped to
 *  cols×rows and non-object entries become empty cells. */
function sanitizePatternObjects(raw: unknown): PatternObject[] {
  if (!Array.isArray(raw)) return [];
  const out: PatternObject[] = [];
  for (const v of raw as any[]) {
    if (!v || typeof v !== 'object') continue;
    if (typeof v.id !== 'string' || !v.id.startsWith('pat_')) continue;
    const nums = [v.cellX, v.cellY, v.cellWidth, v.cellHeight];
    if (!nums.every((n: any) => Number.isFinite(n))) continue;
    const cols = Math.floor(v.cols), rows = Math.floor(v.rows);
    if (!(cols >= 1 && cols <= 16 && rows >= 1 && rows <= 16)) continue;
    const cells: CellState[] = new Array(cols * rows).fill(null);
    if (Array.isArray(v.cells)) {
      for (let i = 0; i < Math.min(v.cells.length, cells.length); i++) {
        const c = v.cells[i];
        if (c && typeof c === 'object' && (c.type === 'sprite' || c.type === 'color')) cells[i] = c;
      }
    }
    out.push({ ...v, cols, rows, cells });
  }
  return out;
}

/** Legacy format with layers — used for migration */
interface CompMetaLegacy {
  name: string;
  layers?: { id: string; name: string; level: number; visible: boolean; order: number; figures: any[] }[];
  activeLayerId?: string;
  camera: Camera;
}

// Write-through cache so a load that races an in-flight save always sees
// the latest composition metadata (the IndexedDB write is async).
// An entry lives only while its save is in flight: once the write has
// landed the store answers the same, and a page's JSON kept here for the
// rest of the session is the page twice (a grown fractal page's is some
// 38 million characters, about 38 MB of script heap on the phone, in
// DrawBots' fractal device pass of 2026-12-22). A write that fails
// keeps its entry, so a load still sees what was meant to be stored.
// Stored on `globalThis` to guarantee a single shared instance even when
// the module is duplicated across lazy-loaded chunks.
function _getCompMetaCache(): Map<string, string> {
  const w = globalThis as any;
  if (!w.__facetCompMetaCache) w.__facetCompMetaCache = new Map<string, string>();
  return w.__facetCompMetaCache;
}

/** `SVGObject.segmentOverrides` is a `Map`, which `JSON.stringify` silently
 *  flattens to `{}` — that both loses the sparse per-copy paint AND produces a
 *  non-Map that crashes the paint/render loop (`.get`/`.size`) on reload. The
 *  routine composition save/load uses JSON (only import/export bundles go
 *  through the Map-aware binary format), so the Map must be converted here.
 *  Serialize it as a JSON-safe entries array; `migrateSegmentOverrides`
 *  rebuilds the Map on load. Objects without overrides pass through untouched.
 *  The color tool's `paintOverlay` has the same problem with its Uint8Array
 *  texels (stringify turns it into a bloated index→byte object whose
 *  `.subarray` crashes the PNG encoder on reload) — same treatment, via
 *  {@link serializePaintOverlayForMeta} / {@link migratePaintOverlay}. */
function serializeSVGForMeta(svg: SVGObject): SVGObject {
  let out = svg;
  if (out.segmentOverrides) {
    if (out.segmentOverrides.size > 0) {
      out = { ...out, segmentOverrides: Array.from(out.segmentOverrides.entries()) as any };
    } else {
      // Drop an empty Map so it doesn't serialize as a stray `{}`.
      const { segmentOverrides: _omit, ...rest } = out;
      out = rest as SVGObject;
    }
  }
  if (out.paintOverlay) {
    out = { ...out, paintOverlay: serializePaintOverlayForMeta(out.paintOverlay) as any };
  }
  return out;
}

/** The image half of the same rule: only `paintOverlay` needs converting. */
function serializeImageForMeta(img: ImageObject): ImageObject {
  return img.paintOverlay
    ? { ...img, paintOverlay: serializePaintOverlayForMeta(img.paintOverlay) as any }
    : img;
}

/** JSON-safe paint overlay: the RGBA texels ride as base64 (a third the size
 *  of JSON.stringify's index→byte object form, and unambiguous to revive). */
function serializePaintOverlayForMeta(po: ImagePaintOverlay): unknown {
  return { cols: po.cols, rows: po.rows, blend: po.blend, rgba: toBase64(po.rgba) };
}

/** JSON-safe host chunks: base64 per key, or undefined when there are none
 *  so an ordinary record gains no field. */
function serializeHostChunksForMeta(
  chunks: Record<string, Uint8Array> | undefined,
): Record<string, string> | undefined {
  if (!chunks) return undefined;
  const keys = Object.keys(chunks);
  if (keys.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const k of keys) out[k] = toBase64(chunks[k]);
  return out;
}

/** The host chunks a record holds, or undefined when it has none worth the
 *  field. Anything that is not a base64 string under a key is dropped,
 *  never thrown on: the record is still a composition without it. */
function migrateHostChunks(v: unknown): Record<string, Uint8Array> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, Uint8Array> = {};
  let any = false;
  for (const [k, s] of Object.entries(v as Record<string, unknown>)) {
    if (typeof s !== 'string') continue;
    out[k] = fromBase64(s);
    any = true;
  }
  return any ? out : undefined;
}

/** Revive a paint overlay from its JSON form. New saves store base64 texels;
 *  saves from the window before this converter existed stored the Uint8Array
 *  flattened to an index→byte object — those revive too, rather than
 *  crashing the render on reopen. Anything unrecognized → undefined, so the
 *  field is always a real overlay (Uint8Array texels of the exact grid
 *  size) or absent. */
function migratePaintOverlay(v: any): ImagePaintOverlay | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const cols = Number(v.cols);
  const rows = Number(v.rows);
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols <= 0 || rows <= 0) return undefined;
  const len = cols * rows * 4;
  let rgba: Uint8Array | undefined;
  if (typeof v.rgba === 'string') {
    rgba = fromBase64(v.rgba);
  } else if (v.rgba instanceof Uint8Array) {
    rgba = v.rgba;
  } else if (v.rgba && typeof v.rgba === 'object') {
    rgba = new Uint8Array(len);
    for (const [k, val] of Object.entries(v.rgba)) {
      const i = Number(k);
      if (Number.isInteger(i) && i >= 0 && i < len && typeof val === 'number') rgba[i] = val & 0xff;
    }
  }
  if (!rgba) return undefined;
  if (rgba.length !== len) {
    const fixed = new Uint8Array(len);
    fixed.set(rgba.subarray(0, Math.min(len, rgba.length)));
    rgba = fixed;
  }
  const blend: BlendMode = typeof v.blend === 'string' ? (v.blend as BlendMode) : 'normal';
  return { cols, rows, blend, rgba };
}


/** Rebuild the sparse per-copy paint Map from its JSON form. New saves store an
 *  entries array (`[[key, {r,g,b}], …]`); older buggy saves stored the Map
 *  flattened to a plain object (data already lost — those yield no overrides).
 *  Anything unrecognized → undefined, so the field is always a Map or absent
 *  and never a non-Map that would crash `.get`/`.size`. */
function migrateSegmentOverrides(v: any): Map<number, RGBColor> | undefined {
  if (!v) return undefined;
  const m = new Map<number, RGBColor>();
  const add = (k: any, val: any) => {
    const nk = Number(k);
    if (Number.isFinite(nk) && val && typeof val === 'object'
        && typeof val.r === 'number' && typeof val.g === 'number' && typeof val.b === 'number') {
      m.set(nk >>> 0, { r: val.r, g: val.g, b: val.b });
    }
  };
  if (Array.isArray(v)) {
    for (const e of v) if (Array.isArray(e) && e.length === 2) add(e[0], e[1]);
  } else if (typeof v === 'object') {
    for (const [k, val] of Object.entries(v)) add(k, val);
  }
  return m.size > 0 ? m : undefined;
}

/**
 * Options for the composition JSON save/load pair. They MUST be passed
 * consistently to both — `saveCompositionState` and `loadCompositionState`
 * each normalize independently, so opting one out alone accomplishes nothing.
 */
export interface CompositionIOOptions {
  /**
   * Rescale + recenter content into the canonical 32×32 L0 box (default true).
   *
   * That is right for a free-floating composition (the tile editor's model:
   * the artwork IS the document, so its absolute placement carries no
   * meaning). It is WRONG for a PAGE-ANCHORED composition, where coordinates
   * are positions on a fixed page: normalization power-of-2 upscales any
   * content smaller than the canonical box and re-anchors it to the snapped
   * grid origin, which moves objects relative to the page they were placed
   * on. A journal page holding one small drawing would come back 4× larger
   * and half off the page. Pass `false` for those and store page coordinates
   * verbatim.
   */
  normalize?: boolean;
  /**
   * Bake every figure the imported bundle carries the file for into the
   * SVGObject that draws the same thing
   * (figureToPaths.bakeFiguresToSVGObjects), under the figure's own id,
   * and store neither the figure nor its file. For a host whose canvas has
   * no figure render path: the shared editor draws svgObjects, images,
   * texts, paint and patterns, and a `CompositionFigure` nowhere
   * (CanvasSurface's renderNode), so a Facet `.tile` imported there listed
   * its letters in the outline over an empty canvas (2026-10-29). A figure
   * the bundle has no file for (an atlas sprite) stays a figure. Read by
   * importCompositionBundle only; the editor's PAGE_IO sets it.
   */
  bakeFigures?: boolean;
}

export async function saveCompositionState(
  state: CompositionState,
  opts?: CompositionIOOptions,
): Promise<void> {
  // The blobs go in before the record that references them, so for the
  // length of this call there are bytes in the store that nothing points at.
  // Hold the janitor off that window (imageAssetStore).
  const release = holdImageAssets();
  try {
    await writeCompositionState(state, opts);
  } finally {
    release();
  }
}

async function writeCompositionState(
  state: CompositionState,
  opts?: CompositionIOOptions,
): Promise<void> {
  // Persist image bytes alongside the JSON meta. Each unique imageId
  // gets its own binary key so duplicate ImageObjects don't double-store.
  // Bytes are immutable per imageId, so we skip the write when the key
  // already exists (saves IDB churn during high-frequency autosave).
  const images = state.images ?? [];
  const blobs = state.imageBlobs ?? {};
  if (images.length > 0) {
    const seen = new Set<string>();
    const present = _getImageBlobPresent();
    // Persist the display blob and, when present, the higher-res original —
    // both live in `imageBlobs` under distinct ids and each gets its own
    // binary key so the original survives reload and export stays full-res.
    //
    // The skip asks whether the KEY is there, never what is under it. It
    // used to fetch the stored blob and compare its length, which pulled
    // every image's bytes back out of IndexedDB on every debounced autosave
    // — and that means the export original too, which is the big one: a
    // single phone photo keeps a ~3.4 MB original beside its ~340 KB
    // display copy (ORIGINAL_MAX_EDGE_PX 4096 vs MAX_EDGE_PX 1024), so a
    // page with three photos read some 11 MB per save, for an answer of
    // "unchanged" every time. That is the "very slow to edit once there are
    // several images" report: the cost scaled with the photos on the page
    // and with nothing else.
    for (const img of images) {
      for (const id of [img.imageId, img.originalImageId]) {
        if (id == null || seen.has(id)) continue;
        seen.add(id);
        const bytes = blobs[id];
        if (!bytes) continue;
        if (present.has(id)) continue;
        if (!(await storage.hasBinary(imgBlobKey(id)))) {
          await storage.setBinary(imgBlobKey(id), bytes);
        }
        present.add(id);
        // The editor holds these bytes already; hand them to the cache so
        // the reload that follows a save is not a read (imageAssetStore).
        rememberImageAsset(id, bytes, id === img.imageId ? 'display' : 'original');
      }
    }
  }

  // Persist paint island tile bytes, one binary key per object. Unlike
  // image bytes these are mutable, but commits swap the whole tiles array,
  // so a reference-equality cache is exactly "unchanged since last write" —
  // the debounced autosave then rewrites only islands the user painted.
  const paintObjects = state.paintObjects ?? [];
  if (paintObjects.length > 0) {
    const cache = _getPaintBlobCache();
    for (const p of paintObjects) {
      if (cache.get(p.id) === p.tiles) continue;
      await storage.setBinary(pntBlobKey(p.id), packPaintTiles(p.tiles));
      cache.set(p.id, p.tiles);
    }
  }

  // Normalize content into the canonical 32×32 L0 box before serializing
  // (unless the caller opted out — see CompositionIOOptions.normalize).
  // Power-of-2 scaling preserves grid alignment; gridLevel is bumped by k and
  // strokeScale by s so visual content is preserved across the transform.
  // The in-memory state is NOT mutated — the caller keeps its working camera
  // and (possibly drifted) content. On next load the disk copy comes back
  // canonical.
  const input = {
    figures: state.figures,
    svgObjects: state.svgObjects,
    images,
    texts: state.texts,
    paintObjects,
    patternObjects: state.patternObjects,
    groups: state.groups,
    gridLevel: state.gridLevel,
    strokeScale: state.strokeScale,
    background: state.background,
  };
  // A page-anchored caller opts out: coordinates go to disk exactly as the
  // page holds them (and `scale === 1 && k === 0` keeps the camera below).
  const normalized = opts?.normalize === false
    ? { ...input, scale: 1, k: 0 }
    : normalizeComposition(input);

  const meta: CompMeta = {
    name: state.name,
    figures: normalized.figures,
    groups: normalized.groups,
    svgObjects: normalized.svgObjects.length > 0 ? normalized.svgObjects.map(serializeSVGForMeta) : undefined,
    images: normalized.images && normalized.images.length > 0
      ? normalized.images.map(serializeImageForMeta)
      : undefined,
    texts: normalized.texts && normalized.texts.length > 0 ? normalized.texts : undefined,
    background: normalized.background,
    paintObjects: normalized.paintObjects && normalized.paintObjects.length > 0
      ? normalized.paintObjects.map(serializePaintForMeta)
      : undefined,
    patternObjects: normalized.patternObjects && normalized.patternObjects.length > 0
      ? normalized.patternObjects
      : undefined,
    sceneOrder: state.sceneOrder.length > 0 ? state.sceneOrder : undefined,
    lastChosenColor: state.lastChosenColor,
    customColors: state.customColors.length > 0 ? state.customColors : undefined,
    // Camera on disk references the normalized coordinate space. We write
    // a placeholder; the editor reframes content when the viewport is set.
    camera: normalized.scale === 1 && normalized.k === 0 ? state.camera : { offsetX: 0, offsetY: 0, zoom: 1 },
    gridLevel: normalized.gridLevel,
    // JSON drops an undefined field, so squares writes none.
    gridKind: state.gridKind === 'triangles' ? 'triangles' : undefined,
    strokeScale: normalized.strokeScale,
    gridIntensity: state.gridIntensity,
    // Canvas symmetry rides the meta like gridLevel: view-adjacent state,
    // saved with the next edit rather than through an op. The frame is in
    // page coordinates, so like the camera it survives only saves whose
    // geometry does (a normalization rescale would strand it).
    symmetry: state.symmetry,
    symmetryFrame: normalized.scale === 1 && normalized.k === 0 ? state.symmetryFrame : undefined,
    hostChunks: serializeHostChunksForMeta(state.hostChunks),
  };
  const json = JSON.stringify(meta);
  const key = compMetaKey(state.id);
  const cache = _getCompMetaCache();
  cache.set(key, json);
  await storage.setItem(key, json);
  // Landed. A later save that has replaced the entry is still in flight,
  // and its own landing lets it go.
  if (cache.get(key) === json) cache.delete(key);
}

export async function loadCompositionState(
  id: string,
  opts?: CompositionIOOptions,
): Promise<Partial<CompositionState> | null> {
  const cached = _getCompMetaCache().get(compMetaKey(id));
  const raw = cached ?? await storage.getItem(compMetaKey(id));
  if (!raw) return null;
  const parsed: CompMeta & CompMetaLegacy = JSON.parse(raw);

  // Migration: legacy layer-based format
  if (parsed.layers && !parsed.figures) {
    const figures: CompositionFigure[] = parsed.layers.flatMap((l) =>
      l.figures.map((f: any) => ({
        ...f,
        resolutionX: 2,
        resolutionY: 2,
        cellWidth: f.cellWidth ?? 2,
        cellHeight: f.cellHeight ?? 2,
      }))
    );
    return {
      name: parsed.name,
      figures,
      camera: parsed.camera,
      gridLevel: parsed.gridLevel,
      strokeScale: normalizeStrokeScale(undefined),
      gridIntensity: 0.3,
    };
  }

  // Migration: sourceFileId/liveContentHash/detachedHash → fileId
  const figures = (parsed.figures ?? []).map((f: any) => {
    if (f.sourceFileId && !f.fileId) {
      const migrated = { ...f, fileId: f.sourceFileId };
      delete migrated.sourceFileId;
      delete migrated.liveContentHash;
      delete migrated.detachedHash;
      // Update figureKey prefix from live_ to file_
      if (typeof migrated.figureKey === 'string' && migrated.figureKey.startsWith('live_')) {
        migrated.figureKey = 'file_' + migrated.figureKey.slice(5);
      }
      return migrated;
    }
    return f;
  });

  // Migration: arc segments saved before the discriminated union default
  // to `kind: 'arc'`. Same for `localSegments` / `identitySegments` if
  // populated. New saves naturally include `kind` via JSON.stringify.
  const migrateSegment = (seg: any): any =>
    seg && typeof seg === 'object' && !seg.kind ? { kind: 'arc', ...seg } : seg;
  // A non-array `segments` value would crash later spread/iterate sites
  // ("object is not iterable"); coerce to [] on load. Optional-array
  // fields (`localSegments` / `identitySegments`) likewise coerce — if
  // present but malformed, drop to undefined so callers see "no
  // identity / no local snapshot" rather than a poisoned shape.
  const migrateSegArray = (v: any): PathSegment[] =>
    Array.isArray(v) ? v.map(migrateSegment) : [];
  const migrateOptSegArray = (v: any): PathSegment[] | undefined =>
    v === undefined ? undefined : (Array.isArray(v) ? v.map(migrateSegment) : undefined);
  const migrateSubpaths = (v: any): SVGSubpath[] | undefined => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v)) return undefined;
    return v.map((sub: any) => ({ ...sub, segments: migrateSegArray(sub?.segments) }));
  };
  const svgObjects: SVGObject[] = (parsed.svgObjects ?? []).map((s: any) => ({
    ...s,
    segments: migrateSegArray(s.segments),
    localSegments: migrateOptSegArray(s.localSegments),
    identitySegments: migrateOptSegArray(s.identitySegments),
    subpaths: migrateSubpaths(s.subpaths),
    segmentOverrides: migrateSegmentOverrides(s.segmentOverrides),
    paintOverlay: migratePaintOverlay(s.paintOverlay),
  }));

  // Hydrate image blobs from their binary keys. Missing keys (corrupt
  // storage / partial copy) are silently skipped — the renderer will
  // log a warning and skip those wrappers, which is preferable to
  // throwing during composition open.
  //
  // DISPLAY copies only. The export master beside each one is ten times the
  // bytes (~3.4 MB against ~340 KB for a phone photo) and the canvas never
  // draws it — it renders the display copy. Hydrating both pinned ~3.79 MB
  // per photo in the WebView's heap for the whole editing session, 91 % of
  // it idle, and re-read every byte of it on each of the five to seven loads
  // a journal tick used to do. Masters load on demand, on the export path
  // alone (compositionExport's loadExportMasters), and are dropped as soon
  // as the raster is encoded.
  const images: ImageObject[] = (parsed.images ?? []).map((img: any) => ({
    ...img,
    paintOverlay: migratePaintOverlay(img.paintOverlay),
  }));
  const imageBlobs = images.length > 0
    ? await loadImageAssets(images.map((img) => img.imageId))
    : {};

  // Hydrate paint island tiles from their per-object binary keys. A missing
  // or unreadable blob drops the object (an island with no tiles has nothing
  // to show and violates the never-empty invariant) — same corrupt-storage
  // tolerance as missing image blobs. The stored contentRect is trusted when
  // sane; otherwise it is re-derived from the tiles' ink bounds.
  const paintBlobCache = _getPaintBlobCache();
  const paintObjects: PaintObject[] = [];
  for (const raw of parsed.paintObjects ?? []) {
    const scalar = migratePaintObjectMeta(raw);
    if (!scalar) continue;
    const bytes = await storage.getBinary(pntBlobKey(scalar.id));
    const tiles = bytes ? normalizeCanvasPaintIslands(unpackPaintTiles(bytes)) : undefined;
    if (!tiles || tiles.length === 0) continue;
    const contentOk = [scalar.contentX, scalar.contentY, scalar.contentW, scalar.contentH]
      .every((n) => Number.isFinite(n)) && scalar.contentW > 0 && scalar.contentH > 0;
    const rect = contentOk ? null : paintTilesContentRect(tiles);
    if (!contentOk && !rect) continue;
    const p: PaintObject = contentOk
      ? { ...scalar, tiles }
      : { ...scalar, tiles, contentX: rect!.x, contentY: rect!.y, contentW: rect!.w, contentH: rect!.h };
    paintObjects.push(p);
    paintBlobCache.set(p.id, p.tiles);
  }

  // Migration: pre-normalization (legacy) JSON records may have content
  // outside the canonical 32×32 L0 box. Normalize idempotently — content
  // already in canonical position passes through unchanged (scale=1, k=0).
  // Skipped for a page-anchored caller (CompositionIOOptions.normalize):
  // there the stored coordinates ARE page coordinates, and re-anchoring them
  // to the content bbox would move objects around the page on every open.
  const groups = parsed.groups ?? [];
  const texts: TextObject[] = parsed.texts ?? [];
  const patternObjects = sanitizePatternObjects(parsed.patternObjects);
  // A fade is an ADJUSTMENT to the colours an object draws in, not a
  // property standing over them (engine/fadeBake.ts). Files written while
  // it WAS stored still carry the pair; spend it here, once, so nothing
  // past a load sees a fade outranking a colour — which is what left the
  // Stroke page setting a colour the screen never showed.
  const faded = bakeStoredFades({ svgObjects, images, texts, patternObjects });
  const normalizeInput = {
    figures,
    svgObjects: faded.svgObjects,
    images: faded.images,
    texts: faded.texts,
    paintObjects,
    patternObjects: faded.patternObjects,
    groups,
    gridLevel: parsed.gridLevel ?? 1,
    strokeScale: normalizeStrokeScale(parsed.strokeScale),
    background: parsed.background,
  };
  const r = opts?.normalize === false
    ? { ...normalizeInput, scale: 1, k: 0 }
    : normalizeComposition(normalizeInput);

  return {
    name: parsed.name,
    figures: r.figures,
    groups: r.groups,
    svgObjects: r.svgObjects,
    images: r.images ?? [],
    imageBlobs,
    texts: r.texts ?? [],
    background: r.background,
    paintObjects: r.paintObjects ?? [],
    patternObjects: r.patternObjects ?? [],
    sceneOrder: parsed.sceneOrder
      ? repairSceneOrder({ figures: r.figures, svgObjects: r.svgObjects, images: r.images ?? [], texts: r.texts ?? [], paintObjects: r.paintObjects ?? [], patternObjects: r.patternObjects ?? [], sceneOrder: parsed.sceneOrder })
      : deriveSceneOrderFromKindArrays({ figures: r.figures, svgObjects: r.svgObjects, images: r.images ?? [], texts: r.texts ?? [], paintObjects: r.paintObjects ?? [], patternObjects: r.patternObjects ?? [] }),
    lastChosenColor: parsed.lastChosenColor ?? { r: 255, g: 255, b: 255 },
    customColors: parsed.customColors ?? [],
    // Camera placeholder when content was rescaled — the editor frames
    // content after the viewport is known. For idempotent loads (already
    // canonical), keep the stored camera.
    camera: r.scale === 1 && r.k === 0 ? parsed.camera : { offsetX: 0, offsetY: 0, zoom: 1 },
    gridLevel: r.gridLevel,
    // Anything but the one kind there is besides squares reads as squares.
    gridKind: parsed.gridKind === 'triangles' ? 'triangles' : undefined,
    strokeScale: r.strokeScale,
    gridIntensity: parsed.gridIntensity ?? 0.5,
    // The symmetry frame is page coordinates: a normalization rescale
    // would leave it pointing at the wrong spot, so it survives only
    // idempotent loads (same guard as the camera above).
    symmetry: parsed.symmetry,
    symmetryFrame: r.scale === 1 && r.k === 0 ? parsed.symmetryFrame : undefined,
    hostChunks: migrateHostChunks(parsed.hostChunks),
  };
}

export async function saveCompositionThumbnail(id: string, dataUri: string): Promise<void> {
  await storage.setItem(compThumbKey(id), dataUri);
}

/**
 * Remove a composition's record and thumbnail — and then let the janitor
 * take its pixel bytes.
 *
 * The blobs are NOT deleted by name here, and deliberately: an image blob is
 * addressed by its own bytes and shared across every node, page and
 * composition that draws the same photo (imageAssetStore), so "this
 * composition referenced it" is not "nobody does". Mark-and-sweep answers
 * that; deleting by name would take the photo out from under whoever else
 * was using it.
 *
 * The sweep is fired, not awaited: deleting a page must not wait on a scan
 * of every composition, and a sweep that does not get to run today runs on
 * the next app foreground.
 */
export async function deleteCompositionData(id: string): Promise<void> {
  _getCompMetaCache().delete(compMetaKey(id));
  await storage.multiRemove([compMetaKey(id), compThumbKey(id)]);
  void sweepImageAssets().catch(() => {});
}

export async function duplicateCompositionData(
  sourceId: string,
  newId: string,
  newName: string,
): Promise<string | null> {
  const raw = await storage.getItem(compMetaKey(sourceId));
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  parsed.name = newName;

  // Figures belong to the composition they live in. Deep-clone every
  // referenced figure file so the duplicate has independent storage.
  const figures: CompositionFigure[] = Array.isArray(parsed.figures) ? parsed.figures : [];
  const sourceFileIds: string[] = [];
  const seen = new Set<string>();
  for (const fig of figures) {
    if (fig?.fileId && !seen.has(fig.fileId)) {
      seen.add(fig.fileId);
      sourceFileIds.push(fig.fileId);
    }
  }

  if (sourceFileIds.length > 0) {
    const filesRaw = await storage.getItem(FILES_KEY);
    const filesList: { id: string; name: string }[] = filesRaw ? JSON.parse(filesRaw) : [];
    const nameByFileId = new Map<string, string>();
    for (const entry of filesList) nameByFileId.set(entry.id, entry.name);

    const embeddedFiles: { id: string; name: string; widthL0: number; heightL0: number; data: Uint8Array }[] = [];
    for (const oldId of sourceFileIds) {
      const data = await storage.getBinary(metaKey(oldId));
      if (!data) continue;
      const fileMeta = deserializeFile(data);
      const fallbackName = figures.find(f => f.fileId === oldId)?.name ?? 'Figure';
      embeddedFiles.push({
        id: oldId,
        name: nameByFileId.get(oldId) ?? fallbackName,
        widthL0: fileMeta.widthL0 ?? 32,
        heightL0: fileMeta.heightL0 ?? 32,
        data,
      });
    }

    if (embeddedFiles.length > 0) {
      const idRemap = await importEmbeddedFigureFiles(embeddedFiles);
      parsed.figures = figures.map(fig => {
        if (!fig?.fileId) return fig;
        const newFileId = idRemap.get(fig.fileId);
        if (!newFileId) return fig;
        const oldFileId = fig.fileId;
        return {
          ...fig,
          fileId: newFileId,
          figureKey: typeof fig.figureKey === 'string'
            ? fig.figureKey.replace(oldFileId, newFileId)
            : fig.figureKey,
        };
      });
    }
  }

  // Paint islands: re-mint each object's id and copy its tile blob under
  // the fresh key. Unlike image blobs (immutable, shareable by design),
  // tile bytes are mutable — if the duplicate kept the source ids, the
  // first stroke in either composition would overwrite the other's paint.
  if (Array.isArray(parsed.paintObjects) && parsed.paintObjects.length > 0) {
    const remapped: any[] = [];
    const idRemap = new Map<string, string>();
    for (const p of parsed.paintObjects) {
      if (!p || typeof p !== 'object' || typeof p.id !== 'string') continue;
      const freshId = mintPaintObjectId();
      idRemap.set(p.id, freshId);
      const bytes = await storage.getBinary(pntBlobKey(p.id));
      if (!bytes) continue;
      await storage.setBinary(pntBlobKey(freshId), bytes);
      remapped.push({ ...p, id: freshId });
    }
    parsed.paintObjects = remapped.length > 0 ? remapped : undefined;
    if (Array.isArray(parsed.sceneOrder)) {
      parsed.sceneOrder = parsed.sceneOrder.map((id: string) => idRemap.get(id) ?? id);
    }
  }

  await storage.setItem(compMetaKey(newId), JSON.stringify(parsed));
  const thumb = await storage.getItem(compThumbKey(sourceId));
  if (thumb) {
    await storage.setItem(compThumbKey(newId), thumb);
  }
  return thumb;
}

// ── Thumbnail Line Width ───────────────────────────────────────────

const THUMBNAIL_LINE_WIDTH_KEY = 'app_thumb_line_width';
/** Default thumbnail composition stroke target — 0.4× the previous
 *  hardcoded 8 px so existing tiles look less bloated. */
export const DEFAULT_THUMBNAIL_LINE_WIDTH = 3.2;

export async function saveThumbnailLineWidth(px: number): Promise<void> {
  await storage.setItem(THUMBNAIL_LINE_WIDTH_KEY, JSON.stringify(px));
}

export async function loadThumbnailLineWidth(): Promise<number> {
  const raw = await storage.getItem(THUMBNAIL_LINE_WIDTH_KEY);
  if (!raw) return DEFAULT_THUMBNAIL_LINE_WIDTH;
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_THUMBNAIL_LINE_WIDTH;
}

// ── Show Dimensions ─────────────────────────────────────────────────

const SHOW_DIMENSIONS_KEY = 'app_show_dimensions';

export async function saveShowDimensions(enabled: boolean): Promise<void> {
  await storage.setItem(SHOW_DIMENSIONS_KEY, JSON.stringify(enabled));
}

export async function loadShowDimensions(): Promise<boolean> {
  const raw = await storage.getItem(SHOW_DIMENSIONS_KEY);
  if (!raw) return true;
  return JSON.parse(raw) === true;
}

// ── Grid Snap ──────────────────────────────────────────────────────

const GRID_SNAP_KEY = 'app_grid_snap';

export async function saveGridSnap(enabled: boolean): Promise<void> {
  await storage.setItem(GRID_SNAP_KEY, JSON.stringify(enabled));
}

/** null when the user has never set the toggle — the caller (gridSnapStore)
 *  then falls back to whatever default the open format asks for. */
export async function loadGridSnap(): Promise<boolean | null> {
  const raw = await storage.getItem(GRID_SNAP_KEY);
  if (!raw) return null;
  return JSON.parse(raw) === true;
}

// ── Grid Weight ────────────────────────────────────────────────────

const GRID_WEIGHT_KEY = 'app_grid_weight';

export async function saveGridWeight(value: number): Promise<void> {
  await storage.setItem(GRID_WEIGHT_KEY, JSON.stringify(value));
}

/** null when nothing is stored, so the store keeps its own default rather
 *  than treating an absent value as 0 (an invisible grid). */
export async function loadGridWeight(): Promise<number | null> {
  const raw = await storage.getItem(GRID_WEIGHT_KEY);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
}

// ── Show Touches ───────────────────────────────────────────────────

const SHOW_TOUCHES_KEY = 'app_show_touches';

export async function saveShowTouches(enabled: boolean): Promise<void> {
  await storage.setItem(SHOW_TOUCHES_KEY, JSON.stringify(enabled));
}

export async function loadShowTouches(): Promise<boolean> {
  const raw = await storage.getItem(SHOW_TOUCHES_KEY);
  if (!raw) return false;
  return JSON.parse(raw) === true;
}

// ── File Removal ──────────────────────────────────────────────────

const FILES_KEY = 'files';

export async function removeFileEntry(fileId: string): Promise<void> {
  const filesRaw = await storage.getItem(FILES_KEY);
  if (filesRaw) {
    const files: { id: string; name: string }[] = JSON.parse(filesRaw);
    const updated = files.filter(f => f.id !== fileId);
    await storage.setItem(FILES_KEY, JSON.stringify(updated));
  }
  await storage.removeItem(metaKey(fileId));
  await storage.removeItem(`thumb_${fileId}`);
}

// ── File Export / Import ────────────────────────────────────────────

export async function exportFileData(
  fileId: string,
): Promise<{ name: string; meta: FileMeta; thumbnail?: string } | null> {
  const bytes = await storage.getBinary(metaKey(fileId));
  if (!bytes) return null;

  const meta: FileMeta = deserializeFile(bytes);

  // Read file name from files list
  const filesRaw = await storage.getItem(FILES_KEY);
  let name = 'Untitled';
  if (filesRaw) {
    const files: { id: string; name: string }[] = JSON.parse(filesRaw);
    const entry = files.find((f) => f.id === fileId);
    if (entry) name = entry.name;
  }

  // Read thumbnail
  const thumb = await storage.getItem(`thumb_${fileId}`);

  const result: { name: string; meta: FileMeta; thumbnail?: string } = { name, meta };
  if (thumb) result.thumbnail = thumb;
  return result;
}

export async function importFileData(data: {
  name: string;
  meta: FileMeta;
  thumbnail?: string;
  skipBake?: boolean;
}): Promise<string> {
  const id = Date.now().toString() + '_' + Math.random().toString(36).slice(2, 8);

  // Save file meta as binary
  const layerMetas: LayerMeta[] = data.meta.layers;
  const importBytes = serializeFile(
    layerMetas,
    data.meta.activeLayerId,
    data.meta.widthL0 ?? 32,
    data.meta.heightL0 ?? 32,
    id,
    data.meta.originL0X ?? 0,
    data.meta.originL0Y ?? 0,
    data.meta.clipBox,
  );
  logToNative('log', 'import', `setBinary meta start: id=${id} bytes=${importBytes.byteLength}`);
  await storage.setBinary(metaKey(id), importBytes);
  logToNative('log', 'import', `setBinary meta end: id=${id}`);

  // Mirror clipBox into the sidecar key so runtime readers (bake, SVG
  // cache, composition load) see it without a second binary parse.
  await saveClipBox(id, data.meta.clipBox ?? null);

  // Save thumbnail if present
  if (data.thumbnail) {
    logToNative('log', 'import', `setItem thumb start: id=${id} len=${data.thumbnail.length}`);
    await storage.setItem(`thumb_${id}`, data.thumbnail);
    logToNative('log', 'import', `setItem thumb end: id=${id}`);
  }

  // Add to files list
  logToNative('log', 'import', `files-list read start: id=${id}`);
  const filesRaw = await storage.getItem(FILES_KEY);
  const files: { id: string; name: string }[] = filesRaw ? JSON.parse(filesRaw) : [];
  files.unshift({ id, name: data.name });
  await storage.setItem(FILES_KEY, JSON.stringify(files));
  logToNative('log', 'import', `files-list write end: id=${id} total=${files.length}`);

  // Bake imported file so its figure is immediately available in compositions.
  // Awaited so callers can reload the baked-figure index and see the new entry.
  // Callers that already have a usable baked artifact to copy (e.g. duplicate)
  // can pass skipBake to avoid the slow rasterization here.
  if (!data.skipBake) {
    const layers = metaToLayers(data.meta);
    logToNative('log', 'import', `bake start: id=${id} layers=${layers.length}`);
    await bakeFile(id, layers, data.meta.widthL0, data.meta.heightL0);
    logToNative('log', 'import', `bake end: id=${id}`);
  }

  return id;
}

// ── SVG Export ───────────────────────────────────────────────────────

export async function exportFileAsSVG(fileId: string): Promise<string | null> {
  const fileState = await loadFileState(fileId);
  if (!fileState) return null;

  // Read file name from files list
  const filesRaw = await storage.getItem(FILES_KEY);
  let name = 'Untitled';
  if (filesRaw) {
    const files: { id: string; name: string }[] = JSON.parse(filesRaw);
    const entry = files.find((f) => f.id === fileId);
    if (entry) name = entry.name;
  }

  const fileConfig: FileConfig = {
    id: fileId,
    name,
    widthL0: fileState.widthL0,
    heightL0: fileState.heightL0,
  };

  return exportToSVG(fileState.layers, fileConfig);
}

// ── PNG Export ──────────────────────────────────────────────────────

export async function exportFileAsPNG(fileId: string, maxSize: number = 1024): Promise<{ dataUri: string; name: string } | null> {
  const fileState = await loadFileState(fileId);
  if (!fileState) return null;

  const filesRaw = await storage.getItem(FILES_KEY);
  let name = 'Untitled';
  if (filesRaw) {
    const files: { id: string; name: string }[] = JSON.parse(filesRaw);
    const entry = files.find((f) => f.id === fileId);
    if (entry) name = entry.name;
  }

  const fileConfig: FileConfig = {
    id: fileId,
    name,
    widthL0: fileState.widthL0,
    heightL0: fileState.heightL0,
  };

  const svg = exportToSVG(fileState.layers, fileConfig);
  const { svgToThumbnailDataUri } = await import('./thumbnail');
  const dataUri = await svgToThumbnailDataUri(svg, fileState.widthL0, fileState.heightL0, maxSize, () => false);
  if (!dataUri) return null;
  return { dataUri, name };
}

// ── Composition Bundle Export / Import ─────────────────────────────

/** One asset a split bundle names but does not carry — see
 *  {@link exportCompositionBundleSplit}. */
export interface BundleAssetRef {
  assetId: string;
  byteLength: number;
}

/** A composition packed WITHOUT its pixels, and the assets it names. */
export interface SplitCompositionBundle {
  /** The document alone: a Haiku page's ~340 KB becomes well under 50 KB,
   *  and a pure-vector page is byte-for-byte what it always was. */
  bytes: Uint8Array;
  /** Every asset the document references, display copies and masters
   *  alike, in the order the document names them. */
  assets: BundleAssetRef[];
}

/**
 * Pack a composition into `.tile` bytes. `opts` are the load-side
 * CompositionIOOptions: a page-anchored consumer passes `{ normalize: false }`
 * so the file holds the page as saved, rather than a copy the default
 * normalization has upscaled into the canonical box (see
 * importCompositionBundle for the other side of that trip).
 *
 * This is the MONOLITHIC form: every copy of every photo inside one file.
 * That is the right shape for a file a person is handed — one
 * self-contained thing they can save, mail, or open on a machine that has
 * never seen the account. For SYNC, where the document and its pixels
 * travel separately, see {@link exportCompositionBundleSplit}.
 *
 * `hostChunks` are the caller's own host-data chunks (format v70+), laid
 * over the ones the composition already carries: a host that keeps its
 * record outside the composition hands it in here, and a key it writes
 * replaces a stale copy of the same key.
 */
export async function exportCompositionBundle(
  compId: string,
  opts?: CompositionIOOptions,
  hostChunks?: Record<string, Uint8Array>,
): Promise<Uint8Array | null> {
  return (await packCompositionBundle(compId, opts, false, hostChunks))?.bytes ?? null;
}

/**
 * Pack a composition WITHOUT its pixels, and say which assets it needs.
 *
 * The fix for "a page over the share cap never reaches anyone in editable
 * form". The document and the photos shared one 4 MB cap, so the third photo
 * on a page silently cost the page its editability everywhere — the owner's
 * other devices could not open it and no friend could import it. Split, the
 * document trivially fits and each asset goes up on its own, once, skipped
 * whenever the far side already has it (which, with content-addressed ids,
 * is a hash comparison). Re-editing a page's TEXT then re-sends a ~50 KB
 * document rather than megabytes of unchanged JPEG.
 *
 * Null when there is nothing to pack, as {@link exportCompositionBundle}.
 */
export async function exportCompositionBundleSplit(
  compId: string,
  opts?: CompositionIOOptions,
  hostChunks?: Record<string, Uint8Array>,
): Promise<SplitCompositionBundle | null> {
  return packCompositionBundle(compId, opts, true, hostChunks);
}

async function packCompositionBundle(
  compId: string,
  opts: CompositionIOOptions | undefined,
  omitImageBytes: boolean,
  hostChunks?: Record<string, Uint8Array>,
): Promise<SplitCompositionBundle | null> {
  const { serializeComposition } = await import('./compositionBinaryFormat');
  const { compressTile } = await import('./tileIO');

  const partial = await loadCompositionState(compId, opts);
  if (!partial || !partial.figures) return null;

  const figures = partial.figures;

  // Both forms need every copy of every photo — the monolithic one to embed
  // the bytes, the split one to record their LENGTHS — and a loaded
  // composition holds display copies only. Pull the export masters back
  // (imageAssetStore); nothing else in the session wants them, so they are
  // dropped again once the pack is done.
  const images = partial.images ?? [];
  const imageBlobs = {
    ...partial.imageBlobs,
    ...await loadImageAssets(images.map((i) => i.originalImageId), 'original'),
  };

  // Gather unique file IDs
  const figureFileIds = new Set<string>();
  for (const fig of figures) {
    if (fig.fileId) figureFileIds.add(fig.fileId);
  }

  // Load embedded files
  const filesRaw = await storage.getItem(FILES_KEY);
  const filesList: { id: string; name: string; widthL0?: number; heightL0?: number }[] = filesRaw ? JSON.parse(filesRaw) : [];

  const embeddedFiles: { id: string; name: string; widthL0: number; heightL0: number; data: Uint8Array }[] = [];
  for (const fileId of figureFileIds) {
    const fcetData = await storage.getBinary(metaKey(fileId));
    if (!fcetData) continue;
    const entry = filesList.find(f => f.id === fileId);
    const fileMeta = deserializeFile(fcetData);
    embeddedFiles.push({
      id: fileId,
      name: entry?.name ?? 'Untitled',
      widthL0: fileMeta.widthL0 ?? 32,
      heightL0: fileMeta.heightL0 ?? 32,
      data: fcetData,
    });
  }

  const payload = serializeComposition(
    {
      name: partial.name ?? 'Untitled',
      gridLevel: partial.gridLevel ?? 1,
      strokeScale: normalizeStrokeScale(partial.strokeScale),
      gridIntensity: partial.gridIntensity ?? 0.5,
      camera: partial.camera ?? { offsetX: 0, offsetY: 0, zoom: 1 },
      figures,
      groups: partial.groups ?? [],
      svgObjects: partial.svgObjects ?? [],
      // Bundle reference images and their bytes inline so the .tile
      // file is self-contained — same model as embedded figure files.
      images,
      imageBlobs,
      texts: partial.texts ?? [],
      background: partial.background,
      paintObjects: partial.paintObjects ?? [],
      patternObjects: partial.patternObjects ?? [],
      sceneOrder: partial.sceneOrder,
      customColors: partial.customColors ?? [],
      // The stored chunks, with the caller's laid over them (v70+).
      hostChunks: { ...partial.hostChunks, ...hostChunks },
    },
    embeddedFiles,
    { omitImageBytes },
  );

  purgeImageAssets('original');
  // The asset list is the blob map the pack just walked — the same ids, in
  // the same order the document names them.
  const assets: BundleAssetRef[] = [];
  const seen = new Set<string>();
  for (const img of images) {
    for (const id of [img.imageId, img.originalImageId]) {
      if (id == null || seen.has(id)) continue;
      seen.add(id);
      const bytes = imageBlobs[id];
      if (bytes) assets.push({ assetId: id, byteLength: bytes.length });
    }
  }
  return { bytes: await compressTile(payload), assets };
}

/**
 * The bytes a SPLIT document's asset references resolve to.
 *
 * Local first: an id IS its bytes (imageAssetStore's contentImageId), so a
 * photo this device already holds from another page — or from an earlier
 * import of this very page — is already the right bytes, and asking the
 * network for it again would be asking for something we can prove we have.
 * Only the genuine misses are fetched, and in parallel: a page of eight
 * photos should cost one round trip, not eight in a row.
 *
 * A fetch that fails or returns nothing is dropped rather than thrown: the
 * page is still worth filing, everything else on it still draws, and the
 * next import of the same page picks the asset up.
 */
async function resolveBundleAssets(
  refs: { imageId: string }[] | undefined,
  fetchAsset: ((assetId: string) => Promise<Uint8Array | null>) | undefined,
): Promise<Record<string, Uint8Array>> {
  if (!refs || refs.length === 0) return {};
  const ids = Array.from(new Set(refs.map((r) => r.imageId)));
  const held = await loadImageAssets(ids);
  const missing = ids.filter((id) => !held[id]);
  if (missing.length === 0 || !fetchAsset) return held;
  const fetched = await Promise.all(missing.map(async (id) => {
    try {
      return [id, await fetchAsset(id)] as const;
    } catch {
      return [id, null] as const;
    }
  }));
  const out = { ...held };
  for (const [id, bytes] of fetched) {
    if (bytes && bytes.length > 0) out[id] = bytes;
  }
  return out;
}

/**
 * Unpack a `.tile` bundle into a NEW composition and return its id. `opts`
 * are the save-side CompositionIOOptions: a page-anchored consumer passes
 * `{ normalize: false }` so the page lands in storage exactly as the file
 * holds it — the default normalization would power-of-2 upscale and
 * re-centre any page whose content is smaller than the canonical box, which
 * is how a small drawing synced from another device came back twice its
 * size and off its spot. The consumer must then load with the same option.
 *
 * A SPLIT document (v60, exportCompositionBundleSplit) names its pixels
 * instead of carrying them. Each id is resolved against this device's own
 * asset store first — with content-addressed ids, a photo already here from
 * another page is already the right bytes — and `fetchAsset` is asked only
 * for what is genuinely missing, in parallel. An asset that cannot be
 * fetched leaves its node without pixels rather than failing the import: the
 * page is filed, everything else on it draws, and the picture the page
 * shares still shows it.
 */
/**
 * A host's look at the chunks a bundle carries (format v70+) before the
 * composition is saved. It takes what it recognises — the bytes are its
 * own to keep wherever its records live — and returns what should stay on
 * the composition: the chunks of hosts it knows nothing about, which the
 * store then carries so they survive a trip through it. Returning nothing
 * keeps them all.
 */
export type HostChunkTaker = (
  chunks: Record<string, Uint8Array>,
) => Record<string, Uint8Array> | undefined | void;

export async function importCompositionBundle(
  data: Uint8Array,
  fileName?: string,
  entryFields?: Partial<CompositionEntry>,
  opts?: CompositionIOOptions,
  fetchAsset?: (assetId: string) => Promise<Uint8Array | null>,
  takeHostChunks?: HostChunkTaker,
): Promise<string> {
  const { deserializeComposition } = await import('./compositionBinaryFormat');
  const { decompressTile } = await import('./tileIO');

  const payload = await decompressTile(data);
  const { meta, embeddedFiles } = deserializeComposition(payload);
  const resolvedAssets = await resolveBundleAssets(meta.imageAssetRefs, fetchAsset);

  // Use file name (sans extension) if provided, otherwise fall back to embedded name
  const compName = fileName
    ? fileName.replace(/\.(tile|json)$/i, '')
    : meta.name;

  // A host whose canvas draws no figures takes them as svgs (bakeFigures):
  // each embedded file's art is read from the bundle's bytes, never stored
  // and never thumbnail-baked, and every figure it backs becomes the
  // SVGObject that draws the same thing. Only a file a figure still names
  // afterwards (one the bake left alone) goes into storage.
  let figures = meta.figures;
  let bakedSVGs: SVGObject[] = [];
  let filesToStore = embeddedFiles;
  if (opts?.bakeFigures) {
    // Dynamic on purpose, like the format import above: figureToPaths
    // reaches svgFigureCache, which imports this module, so a static import
    // here would close a cycle at load time.
    const { bakeFiguresToSVGObjects } = await import('./figureToPaths');
    const { figureSVGFromLayers } = await import('./svgFigureBuilders');
    // Only the files a figure names are read — a file nothing places has
    // nothing to bake — and each one's art is held only until the bake.
    const named = new Set(meta.figures.map((f) => f.fileId));
    const svgByFileId = new Map<string, CachedFigureSVG>();
    for (const ef of embeddedFiles) {
      if (!named.has(ef.id)) continue;
      const fileMeta = deserializeFile(ef.data);
      svgByFileId.set(ef.id, figureSVGFromLayers(metaToLayersLite(fileMeta), {
        id: ef.id,
        name: ef.name,
        widthL0: fileMeta.widthL0 ?? ef.widthL0,
        heightL0: fileMeta.heightL0 ?? ef.heightL0,
        originL0X: fileMeta.originL0X ?? 0,
        originL0Y: fileMeta.originL0Y ?? 0,
        clipBox: fileMeta.clipBox ?? undefined,
      }));
    }
    const baked = bakeFiguresToSVGObjects(meta.figures, svgByFileId, normalizeStrokeScale(meta.strokeScale));
    figures = baked.figures;
    bakedSVGs = baked.svgObjects;
    const stillNamed = new Set(figures.map((f) => f.fileId));
    filesToStore = embeddedFiles.filter((ef) => stillNamed.has(ef.id));
  }

  // Import embedded files with new IDs (sequential to avoid OOM)
  const idRemap = await importEmbeddedFigureFiles(filesToStore);

  // Remap figure references
  const remappedFigures = figures.map(fig => {
    const updated = { ...fig };
    if (updated.fileId && idRemap.has(updated.fileId)) {
      const oldId = updated.fileId;
      const newId = idRemap.get(oldId)!;
      updated.fileId = newId;
      updated.figureKey = updated.figureKey.replace(oldId, newId);
    }
    return updated;
  });

  // Create new composition
  const compId = Date.now().toString();
  const svgObjects: SVGObject[] = [...(meta.svgObjects ?? []), ...bakedSVGs];
  const images = meta.images ?? [];
  const texts = meta.texts ?? [];
  // Re-mint paint island ids: their tile bytes land in per-id binary keys
  // on save, and an imported copy keeping the source ids would share (and
  // later clobber) an existing composition's paint blobs.
  const importedPaints = (meta.paintObjects ?? []).map((p) => ({ ...p, id: mintPaintObjectId() }));
  const paintIdRemap = new Map((meta.paintObjects ?? []).map((p, i) => [p.id, importedPaints[i].id]));
  const patternObjects = meta.patternObjects ?? [];
  // Host-data chunks (v70+): the host takes its own, the rest stay with
  // the composition.
  let hostChunks = meta.hostChunks;
  if (hostChunks && takeHostChunks) hostChunks = takeHostChunks(hostChunks) ?? hostChunks;
  const compState: CompositionState = {
    id: compId,
    name: compName,
    figures: remappedFigures,
    svgObjects,
    images,
    imageBlobs: { ...meta.imageBlobs, ...resolvedAssets },
    texts,
    paintObjects: importedPaints,
    patternObjects,
    background: meta.background,
    hostChunks: hostChunks && Object.keys(hostChunks).length > 0 ? hostChunks : undefined,
    lineDraft: null,
    arcDraft: null,
    editingLineId: null,
    selectedVertexIndex: null,
    lastChosenColor: { r: 255, g: 255, b: 255 },
    customColors: meta.customColors ?? [],
    groups: meta.groups ?? [],
    // v11+ bundles carry sceneOrder; older bundles get it derived from
    // the kind arrays in the legacy fixed paint order so the loaded
    // composition is visually identical to the source. Bundles saved by
    // a buggy version may have a partial sceneOrder — `repairSceneOrder`
    // backfills any missing ids so the loaded scene matches the data.
    sceneOrder: meta.sceneOrder
      ? repairSceneOrder({
          figures: remappedFigures, svgObjects, images, texts, paintObjects: importedPaints, patternObjects,
          sceneOrder: meta.sceneOrder.map((id) => paintIdRemap.get(id) ?? id),
        })
      : deriveSceneOrderFromKindArrays({ figures: remappedFigures, svgObjects, images, texts, paintObjects: importedPaints, patternObjects }),
    gridLevel: meta.gridLevel,
    strokeScale: meta.strokeScale,
    gridIntensity: meta.gridIntensity ?? 0.5,
    camera: meta.camera,
    viewport: makeViewport(0, 0),
    selectedFigureIds: new Set<string>(),
    activeFigureKey: null,
    compTool: 'place',
    createRegion: null,
    renderGeneration: 0,
  };
  await saveCompositionState(compState, opts);

  // Add to composition list
  const compList = await loadCompositionList();
  compList.unshift({ id: compId, name: compName, ...entryFields });
  await saveCompositionList(compList);

  return compId;
}

/**
 * Import embedded figure files into storage with new IDs and bake each one.
 * Returns a map from old file IDs to new file IDs. Sequential to avoid OOM.
 */
export async function importEmbeddedFigureFiles(
  embeddedFiles: { id: string; name: string; widthL0: number; heightL0: number; data: Uint8Array }[],
): Promise<Map<string, string>> {
  const idRemap = new Map<string, string>();
  const baseTime = Date.now();

  const filesRaw = await storage.getItem(FILES_KEY);
  const filesList: { id: string; name: string }[] = filesRaw ? JSON.parse(filesRaw) : [];

  for (let i = 0; i < embeddedFiles.length; i++) {
    const ef = embeddedFiles[i];
    const newId = (baseTime + i).toString();
    idRemap.set(ef.id, newId);

    await storage.setBinary(metaKey(newId), ef.data);
    filesList.unshift({ id: newId, name: ef.name });

    const fileMeta = deserializeFile(ef.data);
    // Mirror any clipBox from the embedded binary into the sidecar so
    // bake (and other runtime readers) see it for the new ID.
    await saveClipBox(newId, fileMeta.clipBox ?? null);
    const layers = metaToLayersLite(fileMeta);
    await bakeFile(newId, layers, ef.widthL0, ef.heightL0);
  }

  await storage.setItem(FILES_KEY, JSON.stringify(filesList));
  return idRemap;
}

// ── SVG Design Storage ─────────────────────────────────────────────

const SVG_DESIGNS_KEY = 'svg_designs';

function svgDesignKey(id: string): string {
  return `svg_design_${id}`;
}

export async function loadSVGDesignList(): Promise<{ id: string; name: string }[]> {
  const raw = await storage.getItem(SVG_DESIGNS_KEY);
  if (!raw) return [];
  return JSON.parse(raw);
}

export async function loadSVGDesign(id: string): Promise<SVGDesignTemplate | null> {
  const raw = await storage.getItem(svgDesignKey(id));
  if (!raw) return null;
  return JSON.parse(raw);
}

export async function saveSVGDesign(design: SVGDesignTemplate): Promise<void> {
  await storage.setItem(svgDesignKey(design.id), JSON.stringify(design));
  const list = await loadSVGDesignList();
  if (!list.some(e => e.id === design.id)) {
    list.push({ id: design.id, name: design.name });
    await storage.setItem(SVG_DESIGNS_KEY, JSON.stringify(list));
  }
}

export async function deleteSVGDesign(id: string): Promise<void> {
  await storage.removeItem(svgDesignKey(id));
  const list = await loadSVGDesignList();
  const filtered = list.filter(e => e.id !== id);
  await storage.setItem(SVG_DESIGNS_KEY, JSON.stringify(filtered));
}

export async function renameSVGDesign(id: string, name: string): Promise<void> {
  const design = await loadSVGDesign(id);
  if (!design) return;
  design.name = name;
  await storage.setItem(svgDesignKey(id), JSON.stringify(design));
  const list = await loadSVGDesignList();
  const entry = list.find(e => e.id === id);
  if (entry) {
    entry.name = name;
    await storage.setItem(SVG_DESIGNS_KEY, JSON.stringify(list));
  }
}

