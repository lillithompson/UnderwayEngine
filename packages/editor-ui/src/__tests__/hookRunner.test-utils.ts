// A HOOK, RUN WITHOUT A RENDERER. The engine's suites and every app's are
// node-only (jest.config.js: nothing that imports react-native can be
// rendered there), so a hook's lifecycle — what its effects do when a prop
// changes identity mid-flight, what a state update during an await lands
// on — has had no test but a source pin. This is the smallest React that
// can answer those questions: the hook rules as React documents them, and
// nothing else.
//
// It is the ONE fake React for every hook test, the engine's and the
// apps' (an app's suite reaches it as
// `@/editor-ui/__tests__/hookRunner.test-utils`): a hook's behaviour under
// test is the same whichever suite drives it. A test that hand-writes a
// `useRef` or a `useEffect` of its own drifts from this one — two engine
// suites had, and their two fakes already differed (DrawBots report
// f63c0f2b). Its own rules are pinned by hookRunner.test.ts beside it.
//
//  · a render runs the hook once, top to bottom, its hooks taken in order;
//  · useState / useRef keep their slot across renders; useMemo and
//    useCallback recompute only when a dep changed (Object.is);
//  · an effect whose deps changed (or that has none) runs AFTER the render,
//    its previous cleanup first — every cleanup of the render before any
//    body of it, as React orders them;
//  · a state update re-renders, synchronously here, once the current
//    render's effects have run; an update that leaves the state Object.is
//    the same is no render at all;
//  · an updater (`set((prev) => next)`) is pure: a setter called while one
//    runs throws here, where React only warns of it in development — it
//    runs every updater twice under StrictMode, so a setter inside one
//    runs twice too (report c445057b).
//
// Use it by mocking 'react' with {@link fakeReact} in the test that drives
// the hook, and driving the hook with {@link runHook}.

type EffectSlot = { kind: 'effect'; deps: unknown[] | undefined; body: () => void | (() => void); cleanup: (() => void) | void; pending: boolean };
type StateSlot = { kind: 'state'; value: unknown };
type RefSlot = { kind: 'ref'; ref: { current: unknown } };
type MemoSlot = { kind: 'memo'; deps: unknown[] | undefined; value: unknown };
type Slot = EffectSlot | StateSlot | RefSlot | MemoSlot;

interface Fiber {
  slots: Slot[];
  cursor: number;
  dirty: boolean;
  rendering: boolean;
}

let fiber: Fiber | null = null;

/** Whether an updater is running now: a setter called then is refused. */
let inUpdater = false;

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (prev === undefined || next === undefined) return true;
  if (prev.length !== next.length) return true;
  return prev.some((d, i) => !Object.is(d, next[i]));
}

function slot<T extends Slot>(make: () => T): T {
  if (fiber === null || !fiber.rendering) throw new Error('hook called outside a render');
  const f = fiber;
  const i = f.cursor++;
  if (f.slots[i] === undefined) f.slots[i] = make();
  return f.slots[i] as T;
}

/** What `jest.mock('react', () => fakeReact())` hands the hook under test:
 *  the hooks it may call. Anything else React exports is absent on purpose
 *  — a hook reaching for it has wandered past what this can model. */
export function fakeReact() {
  return {
    __esModule: true,
    useState<S>(init: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void] {
      const s = slot<StateSlot>(() => ({ kind: 'state', value: typeof init === 'function' ? (init as () => S)() : init }));
      const f = fiber!;
      const set = (next: S | ((prev: S) => S)) => {
        if (inUpdater) throw new Error('a state setter called inside another setter’s updater: an updater must be pure');
        let value: S;
        if (typeof next === 'function') {
          inUpdater = true;
          try {
            value = (next as (prev: S) => S)(s.value as S);
          } finally {
            inUpdater = false;
          }
        } else {
          value = next;
        }
        if (Object.is(value, s.value)) return;
        s.value = value;
        f.dirty = true;
      };
      return [s.value as S, set];
    },
    useRef<T>(init: T): { current: T } {
      return slot<RefSlot>(() => ({ kind: 'ref', ref: { current: init } })).ref as { current: T };
    },
    useMemo<T>(make: () => T, deps: unknown[] | undefined): T {
      const s = slot<MemoSlot>(() => ({ kind: 'memo', deps: undefined, value: undefined }));
      if (s.deps === undefined || depsChanged(s.deps, deps)) {
        s.value = make();
        s.deps = deps;
      }
      return s.value as T;
    },
    useCallback<F>(fn: F, deps: unknown[] | undefined): F {
      const s = slot<MemoSlot>(() => ({ kind: 'memo', deps: undefined, value: undefined }));
      if (s.deps === undefined || depsChanged(s.deps, deps)) {
        s.value = fn;
        s.deps = deps;
      }
      return s.value as F;
    },
    useEffect: effect,
    // The same slot and the same timing: every effect here runs straight
    // after its render and a state it sets re-renders before `result` is
    // read — which is a LAYOUT effect's contract (nothing is shown between
    // the two renders), so one implementation serves both names.
    useLayoutEffect: effect,
  };
}

function effect(body: () => void | (() => void), deps: unknown[] | undefined): void {
  const s = slot<EffectSlot>(() => ({ kind: 'effect', deps: undefined, body, cleanup: undefined, pending: true }));
  if (s.deps === undefined || depsChanged(s.deps, deps)) {
    s.body = body;
    s.deps = deps;
    s.pending = true;
  }
}

/** A hook under test: render it, re-render it with new props, read what it
 *  returned last, and take it down. Every render flushes its effects and
 *  any renders the effects (or setters called from outside) asked for
 *  before it answers, so what `result` holds is what a committed screen
 *  would show. */
export function runHook<P, R>(hook: (props: P) => R, initial: P): {
  result: () => R;
  rerender: (props: P) => R;
  /** Settle the renders any state updates outside a render asked for —
   *  a promise's continuation calling a setter, say. */
  flush: () => R;
  unmount: () => void;
} {
  const f: Fiber = { slots: [], cursor: 0, dirty: false, rendering: false };
  let props = initial;
  let last: R;
  const renderOnce = () => {
    const prev = fiber;
    fiber = f;
    f.rendering = true;
    f.cursor = 0;
    f.dirty = false;
    try {
      last = hook(props);
    } finally {
      f.rendering = false;
      fiber = prev;
    }
    const due = f.slots.filter((s): s is EffectSlot => s.kind === 'effect' && s.pending);
    for (const e of due) { if (e.cleanup) e.cleanup(); e.cleanup = undefined; }
    for (const e of due) { e.pending = false; e.cleanup = e.body(); }
  };
  const settle = () => {
    let guard = 0;
    do {
      renderOnce();
      if (++guard > 50) throw new Error('render loop');
    } while (f.dirty);
    return last;
  };
  settle();
  return {
    result: () => last,
    rerender: (next: P) => { props = next; return settle(); },
    flush: () => (f.dirty ? settle() : last),
    unmount: () => {
      for (const s of f.slots) if (s.kind === 'effect' && s.cleanup) s.cleanup();
      f.slots = [];
    },
  };
}
