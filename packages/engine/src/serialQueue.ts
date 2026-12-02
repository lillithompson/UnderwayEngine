/**
 * One call at a time: a queue that runs each piece of work after every
 * piece queued before it has settled, whatever became of that one. The
 * engine's one hand-made promise chain of that kind — the image pool's
 * (imagePool.ts) and an app's own (DrawBots' demo sync,
 * web/demos/demoSync.ts) run through it — so a fix to how the queue
 * starts, settles or survives a failure reaches every one of them.
 *
 * A call's promise settles as its work does: a throw or a rejection
 * reaches that caller and no other. The queue itself never rejects, so a
 * failure does not stall, or fail, the calls behind it.
 *
 * One queue per thing being kept to one user at a time: a module keeps
 * one for its life, or a factory one per thing it makes.
 */
export type SerialQueue = <T>(work: () => T | Promise<T>) => Promise<T>;

export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(work: () => T | Promise<T>): Promise<T> => {
    // `tail` never rejects (below), so `work` runs once it settles, and a
    // synchronous throw from `work` becomes this call's rejection.
    const run = tail.then(work);
    tail = run.catch(() => undefined);
    return run;
  };
}
