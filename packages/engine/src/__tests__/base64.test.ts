import { fromBase64, toBase64 } from '../pngcodec';

// pngcodec's toBase64 and fromBase64 are the engine's one byte-to-base64
// encoder and its one decoder, and the apps' too (DrawBots reports 13046fb0
// and 86055840 took out the copies): every export the shell hands native
// (webBridge.shareBinaryFile) and every binary import it hands the page go
// through them, as do persistence, thumbnails and data URIs. The encoder has
// to say exactly what the platform's btoa says, padding included, at every
// length mod 3 and past its 8192-character join chunk; the decoder has to
// read back what atob reads.

/** btoa over a binary string, the reference. */
function reference(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** Every byte value, in an order that is not just a ramp. */
function sample(n: number): Uint8Array {
  const out = new Uint8Array(n);
  let s = 12345;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    out[i] = s >>> 24;
  }
  return out;
}

describe('toBase64', () => {
  it.each([0, 1, 2, 3, 4, 5])('says what btoa says for %i bytes', (n) => {
    const bytes = sample(n);
    expect(toBase64(bytes)).toBe(reference(bytes));
  });

  it('says what btoa says for 1 MB, across its join chunks', () => {
    const bytes = sample(1024 * 1024);
    const out = toBase64(bytes);
    expect(out.length).toBe(Math.ceil(bytes.length / 3) * 4);
    expect(out).toBe(Buffer.from(bytes).toString('base64'));
  });

  it('encodes every byte value', () => {
    const all = new Uint8Array(256);
    for (let i = 0; i < 256; i++) all[i] = i;
    expect(toBase64(all)).toBe(reference(all));
  });

  it('reads a view at its own offset, not its buffer from the start', () => {
    const bytes = sample(64);
    const view = bytes.subarray(7, 40);
    expect(toBase64(view)).toBe(reference(view.slice()));
  });
});

describe('fromBase64', () => {
  it.each([0, 1, 2, 3, 4, 5])('reads back %i bytes, as atob does', (n) => {
    const bytes = sample(n);
    const b64 = reference(bytes);
    expect(fromBase64(b64)).toEqual(bytes);
    expect(fromBase64(b64)).toEqual(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  });

  it('is the inverse of toBase64 for 1 MB', () => {
    const bytes = sample(1024 * 1024);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  it('reads every byte value', () => {
    const all = new Uint8Array(256);
    for (let i = 0; i < 256; i++) all[i] = i;
    expect(fromBase64(reference(all))).toEqual(all);
  });

  it('reads unpadded input to the same bytes', () => {
    for (const n of [1, 2, 4, 5]) {
      const bytes = sample(n);
      expect(fromBase64(reference(bytes).replace(/=+$/, ''))).toEqual(bytes);
    }
  });
});
