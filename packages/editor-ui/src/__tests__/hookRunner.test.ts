// The hook runner every hook test runs on (hookRunner.test-utils), held to
// the rules its header says it models: a hook test passing on it is only
// worth what these are.

jest.mock('react', () => jest.requireActual('./hookRunner.test-utils').fakeReact());

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { packageSourcesWhere } from '@/engine/__tests__/sourceFiles.test-utils';
import { runHook } from './hookRunner.test-utils';

describe('runHook, under the documented hook rules', () => {
  it('keeps a state and a ref across renders, and a setter called outside a render settles on flush', () => {
    let set!: (n: number) => void;
    const run = runHook(() => {
      const [n, setN] = useState(() => 1);
      set = setN;
      const ref = useRef({ renders: 0 });
      ref.current.renders += 1;
      return { n, ref: ref.current };
    }, null);
    const first = run.result();
    set(2);
    expect(run.result().n).toBe(1);
    expect(run.flush().n).toBe(2);
    expect(run.result().ref).toBe(first.ref);
    expect(first.ref.renders).toBe(2);
  });

  it('an update that leaves the state Object.is the same is no render', () => {
    let renders = 0;
    let set!: (n: number) => void;
    const run = runHook(() => {
      renders += 1;
      const [n, setN] = useState(NaN);
      set = setN;
      return n;
    }, null);
    set(NaN);
    run.flush();
    expect(renders).toBe(1);
  });

  it('useMemo and useCallback recompute only when a dep changed', () => {
    let makes = 0;
    const run = runHook((k: number) => ({
      memo: useMemo(() => { makes += 1; return { k }; }, [k]),
      fn: useCallback(() => k, [k]),
    }), 1 as number);
    const a = run.result();
    expect(run.rerender(1)).toEqual(a);
    expect(run.result().memo).toBe(a.memo);
    expect(run.result().fn).toBe(a.fn);
    expect(run.rerender(2).memo).not.toBe(a.memo);
    expect(run.result().fn()).toBe(2);
    expect(makes).toBe(2);
  });

  it('effects run after the render, every cleanup of it before any body, and all cleanups on unmount', () => {
    const log: string[] = [];
    const run = runHook((k: number) => {
      log.push(`render ${k}`);
      useEffect(() => { log.push(`a ${k}`); return () => { log.push(`a off ${k}`); }; }, [k]);
      useEffect(() => { log.push(`b ${k}`); return () => { log.push(`b off ${k}`); }; }, [k]);
      useEffect(() => { log.push('once'); }, []);
    }, 1 as number);
    run.rerender(2);
    run.unmount();
    expect(log).toEqual([
      'render 1', 'a 1', 'b 1', 'once',
      'render 2', 'a off 1', 'b off 1', 'a 2', 'b 2',
      'a off 2', 'b off 2',
    ]);
  });

  it('a state an effect sets re-renders before the result is read', () => {
    const run = runHook((k: number) => {
      const [seen, setSeen] = useState(0);
      useEffect(() => { setSeen(k); }, [k]);
      return seen;
    }, 3 as number);
    expect(run.result()).toBe(3);
    expect(run.rerender(4)).toBe(4);
  });

  it('refuses a setter called inside another setter’s updater (DrawBots report c445057b)', () => {
    const run = runHook(() => {
      const [on, setOn] = useState(true);
      const [, setOther] = useState(0);
      return { on, nested: () => setOn((was) => { setOther(1); return !was; }), plain: () => setOn((was) => !was) };
    }, null);
    expect(() => run.result().nested()).toThrow('inside another setter’s updater');
    // The refusal leaves the runner usable: the next updater runs.
    expect(() => run.result().plain()).not.toThrow();
    expect(run.flush().on).toBe(false);
  });

  it('refuses a hook called outside a render', () => {
    expect(() => useRef(0)).toThrow('hook called outside a render');
  });
});

it('is the one fake React in the engine’s tests: every suite that mocks react takes this one', () => {
  // A suite may add what its module reaches for besides the hooks (a memo,
  // a store), as DrawBots' sticker viewer test does, but it starts from
  // fakeReact(): two suites that wrote their own had already drifted
  // (DrawBots report f63c0f2b).
  const MOCK = /jest\.(?:do)?[mM]ock\(\s*['"]react['"]/g;
  const own = packageSourcesWhere(
    (src) => [...src.matchAll(MOCK)].some((m) => !src.slice(m.index, m.index + 300).includes('hookRunner.test-utils')),
    { tests: true },
  ).filter((f) => f !== 'editor-ui/src/__tests__/hookRunner.test-utils.ts'); // its own usage note
  expect(own).toEqual([]);
});
