/**
 * Whole-number counts over the positions 0 … size − 1, with the sum of
 * the counts before a position and the search for the position at which
 * that sum reaches a rank, each in log time: a Fenwick (binary indexed)
 * tree.
 *
 * For an edit of many ids to one list that asks, id by id, how many of
 * the others stand before it: the scene order a delete of many leaves
 * (`buildRemoveObjectOps`) and the one an undo of it splices them back
 * into (`insertManyIntoSceneOrder`). K of them over a list of N then cost
 * K log N, where a copy or a scan of the list per id cost K × N.
 */
export class PositionCounts {
  private readonly tree: Int32Array;
  /** The highest power of two within `size`: where `find`'s walk starts. */
  private readonly top: number;

  /** `size` positions, each counting `fill`. */
  constructor(readonly size: number, fill = 0) {
    this.tree = new Int32Array(size + 1);
    if (fill !== 0) {
      // Built in one pass: each cell passes its range's total up to the
      // cell whose range holds it.
      for (let i = 1; i <= size; i++) {
        this.tree[i] += fill;
        const up = i + (i & -i);
        if (up <= size) this.tree[up] += this.tree[i];
      }
    }
    let top = 1;
    while (top * 2 <= size) top *= 2;
    this.top = top;
  }

  /** Add `delta` to the count at position `i`. */
  add(i: number, delta: number): void {
    for (let j = i + 1; j <= this.size; j += j & -j) this.tree[j] += delta;
  }

  /** The sum of the counts at positions 0 … i − 1. */
  before(i: number): number {
    let n = 0;
    for (let j = i; j > 0; j -= j & -j) n += this.tree[j];
    return n;
  }

  /**
   * The position at which the running sum of the counts first reaches
   * `rank` (from 1): with counts of 0 and 1, the rank-th position that
   * counts 1. Asks for no negative count; `size` when the counts total
   * less than `rank`.
   */
  find(rank: number): number {
    let pos = 0;
    for (let step = this.top; step > 0; step >>= 1) {
      const next = pos + step;
      if (next <= this.size && this.tree[next] < rank) {
        pos = next;
        rank -= this.tree[next];
      }
    }
    return pos;
  }
}
