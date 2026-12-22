import type { OutlineObject } from '../adapter';

// Pure scene-outline TREE math (no react-native), unit-tested in node.
//
// The outline is a Figma-style tree: containers (groups/frames) are their own
// rows, with their contents shown indented BELOW them. Every row — leaf or
// group — is an `OutlineObject` keyed by id, and nesting is expressed purely by
// `parentGroupId` (a leaf's immediate group, or a group's own parent group).
// A group row has `kind === 'group'`; groups are NOT present in `sceneOrder`
// (only leaves are), so a group's display position is derived from its leaves.
//
// Display order is top→bottom = front→back, the reverse of the engine's
// back→front `sceneOrder` — same convention the old flat block list used.

export interface OutlineTreeNode {
  id: string;
  isGroup: boolean;
  /** Container chrome (a frame's clip-rect boundary): part of the tree/order
   *  but never shown as a row. */
  chrome: boolean;
  /** Drawn over the scene, not in `sceneOrder` (OutlineObject.overlayRank):
   *  part of the tree, never part of a serialized order. */
  overlay: boolean;
  /** An overlay's `overlayRank`: what a lifted row is shown against
   *  (`displayRoots`). */
  rank?: number;
  /** A ROOT shown among the overlays (OutlineObject.overRank) — a scene
   *  leaf, or a group of nothing but such leaves: its rank there. In the
   *  TREE it stands where the paint order has it, so a serialized order
   *  is unchanged by it; only the rows (`flattenTree`) lift it. */
  lift?: number;
  /** Children in display order (top→bottom). Empty for leaves. */
  children: OutlineTreeNode[];
}

/** One visible row after applying collapse state. */
export interface FlatOutlineRow {
  id: string;
  /** Nesting depth from the roots (0 = top level). Drives indentation. */
  depth: number;
  isGroup: boolean;
  hasChildren: boolean;
}

/**
 * Build the outline forest from the normalized objects + back→front
 * `sceneOrder`. Roots are objects with no `parentGroupId`; a group's children
 * are objects whose `parentGroupId` is that group's id. Siblings are ordered
 * by their front-most position (largest `sceneOrder` index first = top), where
 * a leaf's position is its own index and a group's is the max index over its
 * leaf descendants (groups cluster contiguously, so any in-range representative
 * orders them correctly against sibling leaves). Objects referencing a missing
 * parent are treated as roots; stale ids are ignored.
 */
export function computeOutlineTree(
  objects: ReadonlyMap<string, OutlineObject>,
  sceneOrder: readonly string[],
): OutlineTreeNode[] {
  const leafIndex = new Map<string, number>();
  sceneOrder.forEach((id, i) => leafIndex.set(id, i));

  // Direct children (ids) per parent group, plus the root set.
  const childrenOf = new Map<string, string[]>();
  const roots: string[] = [];
  for (const obj of objects.values()) {
    const pid = obj.parentGroupId;
    if (pid !== undefined && objects.has(pid)) {
      const list = childrenOf.get(pid);
      if (list) list.push(obj.id);
      else childrenOf.set(pid, [obj.id]);
    } else {
      roots.push(obj.id);
    }
  }

  // Front-most position of a node (memoized): leaf → its index; group → max
  // over descendant leaves (−1 when it has none, so empty groups sink). An
  // overlay ranks above the whole scene — a leaf, or a group of overlays
  // alone, which is an overlay row itself and stands where its rank puts
  // it — but does not lift the scene group it is in: that group sits where
  // its scene leaves put it, with its overlays on top of it, so it holds
  // its place when a bot joins it.
  const overlayPos = (obj: OutlineObject) => sceneOrder.length + (obj.overlayRank ?? 0);
  const frontPos = new Map<string, number>();
  const computeFrontPos = (id: string): number => {
    const cached = frontPos.get(id);
    if (cached !== undefined) return cached;
    frontPos.set(id, -1); // cycle guard
    const obj = objects.get(id);
    let pos: number;
    if (obj && obj.overlayRank !== undefined) {
      pos = overlayPos(obj);
    } else if (obj && obj.kind === 'group') {
      let max = -1;
      for (const childId of childrenOf.get(id) ?? []) {
        if (objects.get(childId)?.overlayRank !== undefined) continue;
        max = Math.max(max, computeFrontPos(childId));
      }
      pos = max;
    } else {
      pos = leafIndex.get(id) ?? -1;
    }
    frontPos.set(id, pos);
    return pos;
  };

  const buildNode = (id: string): OutlineTreeNode => {
    const obj = objects.get(id);
    const isGroup = obj?.kind === 'group';
    const childIds = isGroup ? (childrenOf.get(id) ?? []).slice() : [];
    childIds.sort((a, b) => computeFrontPos(b) - computeFrontPos(a));
    const node: OutlineTreeNode = {
      id, isGroup, chrome: !!obj?.chrome, overlay: obj?.overlayRank !== undefined, children: childIds.map(buildNode),
    };
    if (obj?.overlayRank !== undefined) node.rank = obj.overlayRank;
    return node;
  };

  // The rank a ROOT is lifted to among the overlays (OutlineObject.overRank),
  // or undefined: a scene leaf's own; a group's when every scene leaf under
  // it has one (the highest of them — a trail folded into a group of its
  // colours is one row, lifted whole), overlays riding it aside. A group
  // holding anything else stays where the paint order has it, and so does
  // everything in it.
  const liftOf = (id: string): number | undefined => {
    const obj = objects.get(id);
    if (!obj || obj.overlayRank !== undefined) return undefined;
    if (obj.kind !== 'group') return obj.overRank;
    let rank: number | undefined;
    for (const childId of childrenOf.get(id) ?? []) {
      if (objects.get(childId)?.overlayRank !== undefined) continue;
      const r = liftOf(childId);
      if (r === undefined) return undefined;
      rank = rank === undefined ? r : Math.max(rank, r);
    }
    return rank;
  };

  roots.sort((a, b) => computeFrontPos(b) - computeFrontPos(a));
  return roots.map((id) => {
    const node = buildNode(id);
    const lift = liftOf(id);
    if (lift !== undefined) node.lift = lift;
    return node;
  });
}

/** The ids of every lifted root and of everything under one: the rows
 *  whose place in the outline is the host's, and so do not drag. */
export function liftedIds(roots: readonly OutlineTreeNode[]): Set<string> {
  const ids = new Set<string>();
  const walk = (node: OutlineTreeNode) => { ids.add(node.id); node.children.forEach(walk); };
  for (const root of roots) if (root.lift !== undefined) walk(root);
  return ids;
}

/**
 * The roots in the order their ROWS are shown: the tree's own, with each
 * lifted root (`OutlineTreeNode.lift`) taken out of the scene rows and set
 * among the overlay rows at its rank — below every overlay ranked at or
 * above it, above the rest — lifted roots of one rank in the paint
 * order's own order. The same array when nothing is lifted.
 */
export function displayRoots(roots: readonly OutlineTreeNode[]): readonly OutlineTreeNode[] {
  if (!roots.some((r) => r.lift !== undefined)) return roots;
  // Stable, so equal ranks keep the tree's (front-first) order.
  const lifted = roots.filter((r) => r.lift !== undefined).sort((a, b) => b.lift! - a.lift!);
  const out: OutlineTreeNode[] = [];
  let k = 0;
  for (const root of roots) {
    if (root.lift !== undefined) continue;
    const above = root.overlay ? root.rank ?? 0 : -Infinity;
    while (k < lifted.length && lifted[k].lift! > above) out.push(lifted[k++]);
    out.push(root);
  }
  while (k < lifted.length) out.push(lifted[k++]);
  return out;
}

/**
 * Flatten the tree to visible rows in display order, omitting the descendants
 * of any group whose id is in `collapsed`. A lifted leaf's row stands among
 * the overlays' (`displayRoots`).
 */
export function flattenTree(
  roots: readonly OutlineTreeNode[],
  collapsed: ReadonlySet<string>,
): FlatOutlineRow[] {
  const rows: FlatOutlineRow[] = [];
  const walk = (node: OutlineTreeNode, depth: number) => {
    if (node.chrome) return; // container chrome — never a row
    // Only non-chrome children count toward the expand/collapse affordance.
    const visibleChildren = node.children.filter((c) => !c.chrome);
    const hasChildren = visibleChildren.length > 0;
    rows.push({ id: node.id, depth, isGroup: node.isGroup, hasChildren });
    if (node.isGroup && hasChildren && !collapsed.has(node.id)) {
      for (const child of visibleChildren) walk(child, depth + 1);
    }
  };
  for (const root of displayRoots(roots)) walk(root, 0);
  return rows;
}

/**
 * Which groups are CLOSED, given the set the reader has opened.
 *
 * A group starts closed. A group is made to put things away, and one that
 * springs open with its contents spread down the outline undoes the
 * tidying in the same breath as it is done — so the panel remembers what
 * has been OPENED rather than what has been closed, and a group nobody has
 * opened yet (a group just made, above all) is simply not in that set.
 *
 * That way there is no moment at which a new group is drawn open: the
 * default falls out of the state's shape rather than being corrected after
 * the fact. A group the reader opens stays open for as long as the outline
 * lives, and one they close goes back to closed — the remembering is the
 * `expanded` set, and this is only the reading of it {@link flattenTree}
 * wants.
 *
 * Leaves are never in the result: only a group can be closed.
 */
export function collapsedGroups(
  roots: readonly OutlineTreeNode[],
  expanded: ReadonlySet<string>,
): Set<string> {
  const closed = new Set<string>();
  const walk = (node: OutlineTreeNode) => {
    if (node.isGroup && !expanded.has(node.id)) closed.add(node.id);
    for (const child of node.children) walk(child);
  };
  for (const root of roots) walk(root);
  return closed;
}

/**
 * Serialize the (full, collapse-independent) tree back to a back→front
 * `sceneOrder` of leaf ids. Groups are not emitted (they aren't in sceneOrder),
 * and neither are overlays (they never were).
 * Contiguous by construction: each group's leaves form one run.
 */
export function treeToSceneOrder(roots: readonly OutlineTreeNode[]): string[] {
  const displayLeaves: string[] = []; // top→bottom = front→back
  const walk = (node: OutlineTreeNode) => {
    if (node.isGroup) {
      for (const child of node.children) walk(child);
    } else if (!node.overlay) {
      displayLeaves.push(node.id);
    }
  };
  for (const root of roots) walk(root);
  displayLeaves.reverse(); // → back→front
  return displayLeaves;
}

/**
 * A back→front order as the tree wants it: itself, or turned about where the
 * rows are listed first placed first (`SceneOutlineModel.firstAtTop`), and an
 * order the tree gave back, turned about again. Its own inverse. A group's
 * leaves are one run either way.
 */
export function orderForTree(sceneOrder: readonly string[], firstAtTop: boolean | undefined): readonly string[] {
  return firstAtTop ? [...sceneOrder].reverse() : sceneOrder;
}

/** Whether `id` is inside a group that wears a chip (`OutlineObject.chip`):
 *  what the chip names is the group, and this is part of it. */
export function insideChipped(objects: ReadonlyMap<string, OutlineObject>, id: string): boolean {
  const seen = new Set<string>([id]); // cycle guard
  let up = objects.get(id)?.parentGroupId;
  while (up !== undefined && !seen.has(up)) {
    seen.add(up);
    const group = objects.get(up);
    if (group?.chip) return true;
    up = group?.parentGroupId;
  }
  return false;
}

/**
 * Move `draggedId` (with its whole subtree) under `parentId` (null = top
 * level), inserted before the direct child `beforeId` (null = append last),
 * and return the resulting back→front `sceneOrder`. Pure: operates on a clone.
 * A no-op (dragged id absent) returns the tree's current order.
 */
export function reparentToSceneOrder(
  roots: readonly OutlineTreeNode[],
  draggedId: string,
  parentId: string | null,
  beforeId: string | null,
): string[] {
  const clone = (n: OutlineTreeNode): OutlineTreeNode => ({ ...n, children: n.children.map(clone) });
  const newRoots = roots.map(clone);

  let dragged: OutlineTreeNode | null = null;
  const detach = (list: OutlineTreeNode[]): boolean => {
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === draggedId) { dragged = list[i]; list.splice(i, 1); return true; }
      if (detach(list[i].children)) return true;
    }
    return false;
  };
  detach(newRoots);
  if (!dragged) return treeToSceneOrder(newRoots);

  let target: OutlineTreeNode[] = newRoots;
  if (parentId !== null) {
    const find = (list: OutlineTreeNode[]): OutlineTreeNode | null => {
      for (const n of list) {
        if (n.id === parentId) return n;
        const r = find(n.children);
        if (r) return r;
      }
      return null;
    };
    const parentNode = find(newRoots);
    if (parentNode) target = parentNode.children;
  }
  const idx = beforeId ? target.findIndex((n) => n.id === beforeId) : -1;
  if (idx >= 0) target.splice(idx, 0, dragged);
  else target.push(dragged);

  return treeToSceneOrder(newRoots);
}
