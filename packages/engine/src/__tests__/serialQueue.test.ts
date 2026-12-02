import { createSerialQueue } from '../serialQueue';

// The one serial queue: the image pool and DrawBots' demo sync run through
// it. What each runs is theirs to test; this is the order and the failures.

/** A promise and the hands that settle it. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('each call answers what its own work answered', async () => {
  const serial = createSerialQueue();
  await expect(Promise.all([serial(() => 1), serial(async () => 'two')])).resolves.toEqual([1, 'two']);
});

test('work runs one at a time, in the order it was queued', async () => {
  const serial = createSerialQueue();
  const log: string[] = [];
  const first = deferred<void>();
  const a = serial(async () => { log.push('a starts'); await first.promise; log.push('a ends'); });
  const b = serial(() => { log.push('b runs'); });
  await Promise.resolve();
  await Promise.resolve();
  expect(log).toEqual(['a starts']);
  first.resolve();
  await Promise.all([a, b]);
  expect(log).toEqual(['a starts', 'a ends', 'b runs']);
});

test('nothing runs in the caller’s turn: work waits for the queue even when it is empty', () => {
  const serial = createSerialQueue();
  const work = jest.fn();
  void serial(work);
  expect(work).not.toHaveBeenCalled();
});

test('a rejection reaches its own caller, and the calls behind it still run', async () => {
  const serial = createSerialQueue();
  const failing = serial(async () => { throw new Error('no'); });
  const next = serial(() => 'still runs');
  await expect(failing).rejects.toThrow('no');
  await expect(next).resolves.toBe('still runs');
});

test('so does a synchronous throw', async () => {
  const serial = createSerialQueue();
  const failing = serial(() => { throw new Error('at once'); });
  await expect(failing).rejects.toThrow('at once');
  await expect(serial(() => 2)).resolves.toBe(2);
});

test('a call behind a failure waits for it to settle before it starts', async () => {
  const serial = createSerialQueue();
  const log: string[] = [];
  const gate = deferred<void>();
  const failing = serial(async () => { await gate.promise; log.push('a fails'); throw new Error('a'); });
  const after = serial(() => { log.push('b runs'); });
  await Promise.resolve();
  expect(log).toEqual([]);
  gate.resolve();
  await failing.catch(() => undefined);
  await after;
  expect(log).toEqual(['a fails', 'b runs']);
});

test('two queues are independent: one held does not hold the other', async () => {
  const held = createSerialQueue();
  const free = createSerialQueue();
  const gate = deferred<void>();
  void held(() => gate.promise);
  await expect(free(() => 'free')).resolves.toBe('free');
  gate.resolve();
});
