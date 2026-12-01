import { toBase64 } from '../pngcodec';

// pngcodec's toBase64 is the engine's one byte-to-base64 encoder: every
// export the shell hands native (webBridge.shareBinaryFile) goes through it,
// as do persistence, thumbnails and data URIs. It has to say exactly what
// the platform's btoa says, padding included, at every length mod 3 and at
// a size past its 8192-character join chunk.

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
