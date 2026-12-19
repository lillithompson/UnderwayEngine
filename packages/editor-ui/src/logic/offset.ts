import type { OffsetCopiesSpec } from '../adapter';
import { COPIES_MAX, COPIES_MIN } from './transform';

// The Offset page's ranges and its opening proposal (components/
// OffsetBar.tsx): rings laid a fixed distance off a shape's edge, each the
// same distance past the one before. The Copies page's arrangement
// (logic/transform.ts), with a distance where that has a move, a turn and a
// scale.

/** Rings: the Copies page's count, from none. */
export const RINGS_MIN = COPIES_MIN;
export const RINGS_MAX = COPIES_MAX;
/** How far apart the rings stand, in cells; a page is 32 across. The
 *  slider moves in tenths, so neighbouring settings share rings. */
export const RING_GAP_MIN = 0.1;
export const RING_GAP_MAX = 8;

/** What a fresh page proposes: no rings yet, a cell apart, outside. */
export const DEFAULT_OFFSET: OffsetCopiesSpec = {
  count: 0, side: 'outside', distance: 1, finalFade: 0, finalOpacity: 1,
};

/** What the page remembers between openings: every setting the user has
 *  moved but the count, for the reason StickyCopies has none. */
export type StickyOffset = Partial<Omit<OffsetCopiesSpec, 'count'>>;

/** Fold a change the user just made into what the page remembers. */
export function rememberedOffset(sticky: StickyOffset, patch: Partial<OffsetCopiesSpec>): StickyOffset {
  const { count: _count, ...rest } = patch;
  return { ...sticky, ...rest };
}

/** A distance on the slider's tenths and inside its range. */
export function ringGap(cells: number): number {
  return Math.min(RING_GAP_MAX, Math.max(RING_GAP_MIN, Math.round(cells * 10) / 10));
}

/** A remembered Offset page read back from storage, or null when it is not
 *  one. Only known keys with sound values survive. */
export function parseStickyOffset(raw: unknown): StickyOffset | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  return {
    ...(r.side === 'inside' || r.side === 'outside' ? { side: r.side } : null),
    ...(num(r.distance) ? { distance: ringGap(r.distance) } : null),
    ...(num(r.finalFade) ? { finalFade: clamp01(r.finalFade) } : null),
    ...(num(r.finalOpacity) ? { finalOpacity: clamp01(r.finalOpacity) } : null),
  };
}

/** The opening draft for an object whose ink is known: the run ends where
 *  the object stands, with what the page remembers laid over it
 *  (copiesSeededFrom's rule). */
export function offsetSeededFrom(
  ink?: { opacity?: number; fade?: number }, sticky?: StickyOffset,
): OffsetCopiesSpec {
  return {
    ...DEFAULT_OFFSET,
    finalFade: clamp01(ink?.fade ?? DEFAULT_OFFSET.finalFade),
    finalOpacity: clamp01(ink?.opacity ?? DEFAULT_OFFSET.finalOpacity),
    ...sticky,
  };
}

/** The draft as this object can take it: a path with no inside is offset
 *  outside, whatever the page remembers from the last shape. */
export function offsetFor(spec: OffsetCopiesSpec, encloses: boolean): OffsetCopiesSpec {
  return encloses || spec.side === 'outside' ? spec : { ...spec, side: 'outside' };
}

/** The line under the count where fewer rings fit than were asked for, or
 *  null: an inside runs out at the middle of the shape. */
export function ringsFitNote(asked: number, fit: number | undefined): string | null {
  if (fit === undefined || fit >= asked) return null;
  return fit === 0 ? 'None fit inside at this distance.' : `Only ${fit} fit${fit === 1 ? 's' : ''} inside at this distance.`;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
