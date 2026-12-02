import { createListeners } from '../listeners';
import { packageSourcesWhere } from './sourceFiles.test-utils';

// The one listener set (listeners.ts): who a telling reaches, and that it
// allocates nothing per telling. DrawBots report 2a696885 found stores
// writing it by hand (twenty-five, the engine's and the app's), some copying the set before telling it and
// some not, so a listener that left during a telling was told in one
// store and skipped in the next.

describe('createListeners', () => {
  it('tells every listener the value, in the order they subscribed', () => {
    const listeners = createListeners<number>();
    const heard: string[] = [];
    listeners.subscribe((v) => heard.push(`a${v}`));
    listeners.subscribe((v) => heard.push(`b${v}`));
    listeners.notify(1);
    listeners.notify(2);
    expect(heard).toEqual(['a1', 'b1', 'a2', 'b2']);
  });

  it('a store of no value is told with no argument', () => {
    const listeners = createListeners();
    const heard = jest.fn();
    listeners.subscribe(heard);
    listeners.notify();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('the unsubscribe takes the listener out, and a second call is harmless', () => {
    const listeners = createListeners();
    const a = jest.fn();
    const b = jest.fn();
    const leaveA = listeners.subscribe(a);
    listeners.subscribe(b);
    leaveA();
    leaveA();
    listeners.notify();
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(1);
  });

  it('a listener added twice is one listener', () => {
    const listeners = createListeners();
    const a = jest.fn();
    const leave = listeners.subscribe(a);
    listeners.subscribe(a);
    listeners.notify();
    expect(a).toHaveBeenCalledTimes(1);
    leave();
    expect(listeners.size).toBe(0);
  });

  it('one that leaves during a telling, before its turn, is not told', () => {
    const listeners = createListeners();
    const later = jest.fn();
    let leaveLater = () => {};
    listeners.subscribe(() => leaveLater());
    leaveLater = listeners.subscribe(later);
    listeners.notify();
    expect(later).not.toHaveBeenCalled();
  });

  it('one that leaves in its own call is told that once and no more', () => {
    const listeners = createListeners();
    const after = jest.fn();
    let calls = 0;
    const leave = listeners.subscribe(() => { calls += 1; leave(); });
    listeners.subscribe(after);
    listeners.notify();
    listeners.notify();
    expect(calls).toBe(1);
    expect(after).toHaveBeenCalledTimes(2);
  });

  it('one that joins during a telling is told by the next, not by it', () => {
    const listeners = createListeners();
    const joiner = jest.fn();
    let joined = false;
    listeners.subscribe(() => {
      if (joined) return;
      joined = true;
      listeners.subscribe(joiner);
    });
    listeners.notify();
    expect(joiner).not.toHaveBeenCalled();
    listeners.notify();
    expect(joiner).toHaveBeenCalledTimes(1);
  });

  it('one that leaves and joins again in its own call is told once a telling, not forever', () => {
    const listeners = createListeners();
    let calls = 0;
    let leave = () => {};
    const again = () => {
      calls += 1;
      leave();
      leave = listeners.subscribe(again);
    };
    leave = listeners.subscribe(again);
    listeners.notify();
    expect(calls).toBe(1);
    listeners.notify();
    expect(calls).toBe(2);
  });

  it('a telling that comes in during another runs whole inside it', () => {
    const listeners = createListeners<number>();
    const heard: string[] = [];
    listeners.subscribe((v) => {
      heard.push(`a${v}`);
      if (v === 1) listeners.notify(2);
    });
    listeners.subscribe((v) => heard.push(`b${v}`));
    listeners.notify(1);
    expect(heard).toEqual(['a1', 'a2', 'b2', 'b1']);
  });

  it('clear takes every listener out', () => {
    const listeners = createListeners();
    const a = jest.fn();
    listeners.subscribe(a);
    listeners.clear();
    listeners.notify();
    expect(a).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it('allocates nothing per telling while nobody joins or leaves: the order is made once', () => {
    // A store told at frame rate (DrawBots' lit card, the run store) must
    // not make an array a telling. The array the listeners are told from is
    // made on the first telling after the set changes, and only then.
    const listeners = createListeners();
    listeners.subscribe(() => {});
    listeners.subscribe(() => {});
    const from = jest.spyOn(Array, 'from');
    try {
      for (let i = 0; i < 1000; i++) listeners.notify();
      expect(from).toHaveBeenCalledTimes(1);
      const leave = listeners.subscribe(() => {});
      listeners.notify();
      listeners.notify();
      expect(from).toHaveBeenCalledTimes(2);
      leave();
      listeners.notify();
      expect(from).toHaveBeenCalledTimes(3);
    } finally {
      from.mockRestore();
    }
  });

  it('no package source writes a listener set of its own but the ones named here', () => {
    // A hand-made `new Set<() => void>()` (or of a `…Listener`) is a store
    // keeping its own listeners. Each one left has a reason:
    //   - bake.ts and thumbnail.ts: an on/off pair told two values, not a
    //     subscribe that returns its unsubscribe.
    //   - dynamicSampleStore.ts and newManifestSet.ts: they catch round each
    //     listener so a throw does not stop the rest.
    //   - webBridge.ts: one set per window, shared by every bundle the page
    //     loads, kept on the window itself.
    const HAND_MADE = /new Set<\s*(\([^)]*\)\s*=>\s*void|\w*Listener)\s*>\s*\(\s*\)/;
    expect(packageSourcesWhere((src) => HAND_MADE.test(src)).sort()).toEqual([
      'engine/src/bake.ts',
      'engine/src/dynamicSamples/dynamicSampleStore.ts',
      'engine/src/dynamicSamples/newManifestSet.ts',
      'engine/src/listeners.ts',
      'engine/src/thumbnail.ts',
      'shell/src/bridge/webBridge.ts',
    ]);
  });
});
