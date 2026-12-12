import type { PathSegment } from '@/engine/types';
import type { SVGSubtype } from '@/engine/svgStroke';
import type { DraftFill } from './editorSession';
import type { GestureHooks } from './components/canvasHooks';

// The DRAFT IN FLIGHT as a host sees it (`GestureHooks.previewDraft`): a
// freehand stroke, a line, an arc or a polygon being drawn, handed on each
// time the canvas writes its own preview of it, and ended once.
//
// CanvasSurface calls this beside its canvas Symmetry preview, which is
// handed the same segments, so the host's view and the mirrors under the
// finger are one draft. What is here is the bookkeeping the surface would
// otherwise spread over its draft code: whether a host draft is live, so
// the end goes out exactly once, and the width the commit will land at,
// worked out only when a host is listening.
//
// Per pointer move, so nothing here allocates: the segments go over as the
// surface's own array, and a surface whose host set no hook pays one read
// of the hook and nothing else.

/** What the surface tells the relay about its draft preview. */
export interface DraftRelay {
  /**
   * The surface wrote its preview of a draft: hand the host the same
   * segments (world cells), the ink (a CSS colour) and the fill, with the
   * width the commit will land at for a draft of `subtype`. Empty segments
   * are no draft, and end one that was live.
   */
  show(
    segments: ReadonlyArray<PathSegment>, stroke: string, subtype: SVGSubtype, fill: DraftFill | null,
  ): void;
  /** The surface cleared its draft preview: end the host's, once. */
  end(): void;
}

/**
 * A relay from the surface's draft preview to the host's hook.
 *
 * `hook` is read on every call, never kept, so a host that hands the
 * surface new hooks between renders is the one called. `widthCells` is the
 * width in world cells a draft of that subtype commits at, asked only when
 * there is a hook to hand it to.
 */
export function relayDraft(
  hook: () => GestureHooks['previewDraft'],
  widthCells: (subtype: SVGSubtype) => number,
): DraftRelay {
  let live = false;
  const end = (): void => {
    if (!live) return;
    live = false;
    hook()?.(null, '', 0, null);
  };
  return {
    show(segments, stroke, subtype, fill) {
      if (segments.length === 0) {
        end();
        return;
      }
      const preview = hook();
      if (!preview) {
        // No host listening, or one that let go mid-draft: there is no one
        // to end it for, so a hook set later starts clean.
        live = false;
        return;
      }
      live = true;
      preview(segments, stroke, widthCells(subtype), fill);
    },
    end,
  };
}
