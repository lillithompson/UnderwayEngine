/**
 * The listener set every out-of-React store keeps: `subscribe` returns the
 * unsubscribe, `notify` tells them. The engine's one, which its stores and
 * an app's (DrawBots' run store, lit card, caches) keep instead of a
 * `new Set<() => void>()` and a loop of their own. Twenty-five of them
 * wrote it by hand until DrawBots report 2a696885, and they differed on
 * whether to copy the set before telling it, so a listener that left while
 * the others were told was told in one store and not in the next.
 *
 * The one choice, made here: a telling reaches the listeners that were
 * subscribed when it began AND are still subscribed when their turn comes.
 *   - One that leaves during a telling, before its turn, is not told:
 *     leaving is asking not to be told (a component unmounted by an
 *     earlier listener's render must not hear the store again).
 *   - One that joins during a telling is not told by it: it reads the
 *     store as it subscribes, so it has the value already, and a listener
 *     that leaves and joins again in its own call cannot be told forever.
 *
 * And it allocates nothing per telling, which a store told at frame rate
 * needs (CLAUDE.md "Simulation layer", rule 2): the listeners are told
 * from an array kept beside the set, made again only on the first telling
 * after the set has changed, at the cadence things subscribe and leave
 * (a mount, an unmount), never at the cadence they are told. A telling
 * that comes in while another is under way (a listener that sets the store
 * again) runs whole, inside it, as a loop over the set's own did.
 *
 * A listener that throws stops the telling there, as a loop's did; a store
 * that must tell the rest past a throw catches round its listeners itself.
 */

export interface Listeners<T = void> {
  /** Adds `listener` (once, however often it is added) and returns the
   *  function that takes it out again. */
  subscribe(listener: (value: T) => void): () => void;
  /** Tells every listener `value`, in the order they subscribed. */
  notify(value: T): void;
  /** How many are subscribed. */
  readonly size: number;
  /** Takes every listener out (a store's test reset). */
  clear(): void;
}

export function createListeners<T = void>(): Listeners<T> {
  const set = new Set<(value: T) => void>();
  // The set as an array, for a telling; null once the set has changed
  // since it was made. A telling under way holds the one it began with.
  let order: ((value: T) => void)[] | null = null;
  return {
    subscribe(listener) {
      if (!set.has(listener)) {
        set.add(listener);
        order = null;
      }
      return () => {
        if (set.delete(listener)) order = null;
      };
    },
    notify(value) {
      if (set.size === 0) return;
      const told = order ??= Array.from(set);
      for (let i = 0; i < told.length; i++) {
        const listener = told[i];
        if (set.has(listener)) listener(value);
      }
    },
    get size() {
      return set.size;
    },
    clear() {
      set.clear();
      order = null;
    },
  };
}
