/**
 * Let a canvas's backing store go now, not at the next garbage collection.
 *
 * A canvas holds its pixels (an IOSurface on iOS) for as long as the
 * element lives, and WebKit is slow to reclaim one even after the element
 * is dropped. Sizing it to 0 × 0 frees the store at once and leaves the
 * element usable: the next caller sizes it again before drawing. Both
 * sides, always — a canvas with one side zeroed holds no pixels today, but
 * the two writes are the release, and a site that writes one is the drift
 * this helper exists to stop.
 *
 * Only for a canvas nothing draws into until it is sized again: a pooled
 * scratch canvas between calls, a cache's surface it is done with. A
 * canvas on screen, or one a frame loop still blits from, would go blank.
 *
 * Structural, so an OffscreenCanvas and a test's fake take it as well.
 */
export interface ReleasableCanvas {
  width: number;
  height: number;
}

export function releaseCanvas(canvas: ReleasableCanvas): void {
  canvas.width = 0;
  canvas.height = 0;
}
