import { readFileSync } from 'fs';
import { join } from 'path';
import { importBinaryFile } from '../webBridge';
import type { NativeToWebMessage } from '../protocol';

// A binary import in the WebView: native posts the picked file as base64,
// and the bridge hands the page its bytes. Decoded by the engine's
// fromBase64 (DrawBots report 86055840), which fills one Uint8Array of the
// final length where an atob and a charCodeAt loop held a binary string of
// the whole file beside it.

type W = {
  window?: {
    __FACET_NATIVE_SHELL?: boolean;
    __facetBridgeHandler?: (msg: NativeToWebMessage) => void;
    ReactNativeWebView?: { postMessage(data: string): void };
  };
};

const posted: string[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  posted.length = 0;
  (globalThis as W).window = {
    __FACET_NATIVE_SHELL: true,
    ReactNativeWebView: { postMessage: (d) => { posted.push(d); } },
  };
});
afterEach(() => {
  jest.useRealTimers();
  delete (globalThis as W).window;
});

test('an imported binary file reaches the page as the bytes native encoded', async () => {
  const bytes = new Uint8Array(3 * 8192 + 1);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 151 + 7) & 0xff;
  const p = importBinaryFile('.tile');
  expect(JSON.parse(posted[0]).type).toBe('IMPORT_BINARY_FILE');
  (globalThis as W).window!.__facetBridgeHandler!({
    type: 'BINARY_FILE_IMPORTED',
    payload: { name: 'page.tile', data: Buffer.from(bytes).toString('base64') },
  } as NativeToWebMessage);
  const result = await p;
  expect(result).toEqual({ status: 'ok', name: 'page.tile', data: bytes });
});

test('the bridge keeps no base64 codec of its own', () => {
  const src = readFileSync(join(__dirname, '..', 'webBridge.ts'), 'utf8');
  expect(src).toMatch(/^import \{ fromBase64, toBase64 \} from '@\/engine\/pngcodec';$/m);
  expect(src).not.toMatch(/\batob\(|\bbtoa\(|charCodeAt|fromCharCode/);
});
