/**
 * Web-side bridge for communicating with the native shell.
 *
 * When running inside the native WebView, uses postMessage.
 * When running in a normal browser, falls back to standard web APIs.
 *
 * This file is imported by the web app code (engine/components/app).
 */

import type { NativeToWebMessage } from './protocol';
import { DIAGNOSTICS } from '../profiling';

declare global {
  interface Window {
    __FACET_NATIVE_SHELL?: boolean;
    __facetBridgeHandler?: (msg: NativeToWebMessage) => void;
    ReactNativeWebView?: {
      postMessage(data: string): void;
    };
  }
}

/** Returns true if the app is running inside the native WebView shell. */
export function isInWebView(): boolean {
  return typeof window !== 'undefined' && window.__FACET_NATIVE_SHELL === true;
}

/** Send a message to the native shell. No-op if not in WebView. */
function postToNative(message: object): void {
  if (window.ReactNativeWebView) {
    window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }
}

/**
 * Wait for a SHARE_RESULT message from native after posting a SHARE_FILE —
 * with no clock. The share sheet is the user's for as long as they hold it:
 * picking a Google Drive folder and uploading a page of photos over
 * cellular runs well past the 30 s this used to allow, and when the clock
 * won it reported `timeout` (a failure) for an export that then landed
 * (CozyJournal bug report 943b3694). Native answers every SHARE_FILE
 * exactly once, success or failure, when the sheet is dismissed
 * (nativeBridge handleShareFile wraps the whole act in one try/catch, and
 * expo-sharing is patched to settle on every completion — patches/ in the
 * app, bug report e3825177), so the sheet's dismissal is the only honest
 * end.
 */
function awaitShareResult(): Promise<{ success: boolean; error?: string }> {
  return new Promise((resolve) => {
    const off = onNativeMessage((msg) => {
      if (msg.type !== 'SHARE_RESULT') return;
      off();
      resolve(msg.payload);
    });
  });
}

/**
 * How long a browser download's object URL outlives the click. Safari on
 * iPad/iPhone does not fetch the URL when the anchor is clicked: it first
 * asks "Do you want to download …?", and reads the blob only once that is
 * answered. Revoking straight after the click — which every desktop browser
 * tolerates, having already started the fetch — left iOS a dead URL, so a
 * `.tile` export from the web build there saved nothing (DrawBots bug
 * report 21e7214d). A minute covers the prompt; the blob is one file's
 * bytes, freed when the timer fires (or the page goes).
 */
export const DOWNLOAD_URL_LIFETIME_MS = 60_000;

/** Save `blob` as `filename` through a synthetic download anchor — the
 *  plain-browser half of every share/save below. */
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  // Attached for the click: older WebKit ignores a click on a detached anchor.
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

/**
 * Share/export a file. In WebView, sends to native for share sheet and waits
 * for the SHARE_RESULT round-trip so callers can surface failures.
 * In browser, triggers a download.
 */
export function shareFile(
  data: string,
  filename: string,
  mimeType: string,
  uti?: string,
): Promise<{ success: boolean; error?: string }> {
  if (isInWebView()) {
    const promise = awaitShareResult();
    postToNative({
      type: 'SHARE_FILE',
      payload: { data, filename, mimeType, uti },
    });
    return promise;
  }
  return (async () => {
    const isBase64 = (mimeType.startsWith('image/') && !mimeType.includes('svg')) || filename.endsWith('.png');
    let blob: Blob;
    if (isBase64) {
      const byteString = atob(data);
      const ab = new ArrayBuffer(byteString.length);
      const ia = new Uint8Array(ab);
      for (let i = 0; i < byteString.length; i++) ia[i] = byteString.charCodeAt(i);
      blob = new Blob([ab], { type: mimeType });
    } else {
      blob = new Blob([data], { type: mimeType });
    }
    downloadBlob(blob, filename);
    return { success: true };
  })();
}

/**
 * Save an image to the camera roll. In WebView, sends to native for MediaLibrary save.
 * On mobile web, uses Web Share API to present the share sheet with "Save Image".
 * On desktop, triggers a file download.
 *
 * `mimeType` labels the Blob/File handed to the share sheet or download; it
 * defaults to PNG for the original callers. Pass the real type when the bytes
 * aren't PNG (e.g. 'image/jpeg') — a mislabelled File is what the share sheet
 * names and saves.
 */
export function savePngToCameraRoll(
  base64Data: string,
  filename: string,
  mimeType: string = 'image/png',
): Promise<{ success: boolean; error?: string }> {
  if (isInWebView()) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (result: { success: boolean; error?: string }) => {
        if (done) return;
        done = true;
        off();
        resolve(result);
      };
      const off = onNativeMessage((msg) => {
        if (msg.type === 'CAMERA_ROLL_RESULT') finish(msg.payload);
      });

      postToNative({
        type: 'SAVE_TO_CAMERA_ROLL',
        payload: { data: base64Data, filename },
      });

      setTimeout(() => finish({ success: false, error: 'timeout' }), 30000);
    });
  } else {
    return (async () => {
      const byteString = atob(base64Data);
      const ab = new ArrayBuffer(byteString.length);
      const ia = new Uint8Array(ab);
      for (let i = 0; i < byteString.length; i++) ia[i] = byteString.charCodeAt(i);
      const blob = new Blob([ab], { type: mimeType });

      if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0
          && navigator.share && navigator.canShare) {
        const file = new File([blob], filename, { type: mimeType });
        if (navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ files: [file] });
            return { success: true };
          } catch {
            return { success: false, error: 'cancelled' };
          }
        }
      }

      downloadBlob(blob, filename);
      return { success: true };
    })();
  }
}

/**
 * Import a file. In WebView, asks native to open document picker.
 * In browser, opens a file input.
 * Returns a promise that resolves with the file content, or null if cancelled.
 */
export function importFile(accept: string): Promise<{ name: string; content: string } | null> {
  if (isInWebView()) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (result: { name: string; content: string } | null) => {
        if (done) return;
        done = true;
        off();
        resolve(result);
      };
      const off = onNativeMessage((msg) => {
        if (msg.type === 'FILE_IMPORTED') {
          finish({ name: msg.payload.name, content: msg.payload.content });
        }
      });

      postToNative({
        type: 'IMPORT_FILE',
        payload: { accept },
      });

      // Timeout: if no response in 60s, resolve null.
      setTimeout(() => finish(null), 60000);
    });
  } else {
    // Browser fallback: use file input
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) { resolve(null); return; }
        const content = await file.text();
        resolve({ name: file.name, content });
      };
      // Handle cancel (focus returns without change)
      input.addEventListener('cancel', () => resolve(null));
      input.click();
    });
  }
}

/**
 * Share/export a binary file. In WebView, base64-encodes and sends to native,
 * then awaits the SHARE_RESULT round-trip.
 * In browser, triggers a download from the raw Uint8Array.
 */
export function shareBinaryFile(
  data: Uint8Array,
  filename: string,
  mimeType: string,
  uti?: string,
): Promise<{ success: boolean; error?: string }> {
  if (isInWebView()) {
    const promise = awaitShareResult();
    let binary = '';
    for (let i = 0; i < data.length; i++) binary += String.fromCharCode(data[i]);
    const b64 = btoa(binary);
    postToNative({
      type: 'SHARE_FILE',
      payload: { data: b64, filename, mimeType, uti },
    });
    return promise;
  }
  return (async () => {
    const blob = new Blob([data as BlobPart], { type: mimeType });
    downloadBlob(blob, filename);
    return { success: true };
  })();
}

/**
 * Tagged result for importBinaryFile. `cancelled` keeps the silent-return
 * UX users expect from picker-cancel; `error` carries a stage breadcrumb so
 * the caller can surface a useful toast instead of swallowing failures.
 */
export type ImportBinaryFileResult =
  | { status: 'ok'; name: string; data: Uint8Array }
  | { status: 'error'; error: string; stage?: string }
  | { status: 'cancelled' };

/**
 * Import a binary file. In WebView, asks native for base64-encoded content.
 * In browser, reads the file as ArrayBuffer.
 */
export function importBinaryFile(accept: string): Promise<ImportBinaryFileResult> {
  if (isInWebView()) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (result: ImportBinaryFileResult) => {
        if (done) return;
        done = true;
        off();
        resolve(result);
      };
      const off = onNativeMessage((msg) => {
        if (msg.type === 'BINARY_FILE_IMPORTED') {
          const b64 = msg.payload.data;
          const binary = atob(b64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          finish({ status: 'ok', name: msg.payload.name, data: bytes });
        } else if (msg.type === 'BINARY_FILE_IMPORT_FAILED') {
          logToNative('warn', 'importBinaryFile', `received FAIL stage=${msg.payload.stage} error=${msg.payload.error}`);
          finish({ status: 'error', error: msg.payload.error, stage: msg.payload.stage });
        }
      });

      postToNative({
        type: 'IMPORT_BINARY_FILE',
        payload: { accept },
      });

      // 60 s safety net. Native-side now sends explicit
      // BINARY_FILE_IMPORT_FAILED on every failure path, so this only
      // fires when the user cancels (no native message at all on cancel)
      // or takes a long time browsing photos. Treating it as cancel
      // matches the prior silent UX for both cases.
      setTimeout(() => finish({ status: 'cancelled' }), 60000);
    });
  } else {
    return new Promise((resolve) => {
      const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const extensions = accept.split(',').map(s => s.trim()).filter(s => s.startsWith('.')).map(s => s.toLowerCase());
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = isIOS ? 'application/octet-stream' : accept;
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) { resolve({ status: 'cancelled' }); return; }
        if (isIOS && extensions.length > 0) {
          const name = file.name.toLowerCase();
          if (!extensions.some(ext => name.endsWith(ext))) { resolve({ status: 'cancelled' }); return; }
        }
        const buffer = await file.arrayBuffer();
        resolve({ status: 'ok', name: file.name, data: new Uint8Array(buffer) });
      };
      input.addEventListener('cancel', () => resolve({ status: 'cancelled' }));
      input.click();
    });
  }
}

/**
 * Trigger a native haptic impact. No-op outside the WebView shell.
 */
export function triggerHaptic(style: 'light' | 'medium' | 'heavy' | 'selection'): void {
  if (isInWebView()) {
    postToNative({ type: 'HAPTIC_FEEDBACK', payload: { style } });
  }
}

/**
 * Play a short sound effect by id. In the WebView shell, routes to native via
 * the bridge (expo-audio). In a plain browser dev server, falls back to
 * HTMLAudioElement so dev sessions hear feedback too.
 */
export function playSoundEffect(sound: 'click' | 'longPress' | 'swipe', volume: number = 1): void {
  if (isInWebView()) {
    postToNative({ type: 'AUDIO_FEEDBACK', payload: { sound, volume } });
    return;
  }
  playSoundWeb(sound, volume);
}

// Cached HTMLAudioElement per sound id. Reused so each press is gesture-cheap
// and so we don't pay decode cost more than once.
const webAudioPlayers = new Map<string, HTMLAudioElement>();

function getWebSoundUrl(sound: string): string | null {
  // Metro returns either a string URL or an object with `uri` for static
  // assets on web — handle both shapes.
  let mod: unknown;
  try {
    switch (sound) {
      case 'click':
        mod = require('../assets/sounds/click.wav');
        break;
      case 'longPress':
        mod = require('../assets/sounds/longPress.wav');
        break;
      case 'swipe':
        mod = require('../assets/sounds/swipe.wav');
        break;
      default:
        return null;
    }
  } catch {
    return null;
  }
  if (typeof mod === 'string') return mod;
  if (mod && typeof (mod as { uri?: unknown }).uri === 'string') {
    return (mod as { uri: string }).uri;
  }
  return null;
}

function playSoundWeb(sound: string, volume: number): void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  try {
    let player = webAudioPlayers.get(sound);
    if (!player) {
      const url = getWebSoundUrl(sound);
      if (!url) {
        console.warn('[audio] web: no URL for sound', sound);
        return;
      }
      player = new Audio(url);
      webAudioPlayers.set(sound, player);
    }
    player.volume = Math.max(0, Math.min(1, volume));
    player.currentTime = 0;
    void player.play().catch((e) => {
      console.warn('[audio] web play() rejected:', e);
    });
  } catch (e) {
    console.warn('[audio] web play failed:', e);
  }
}

/**
 * Signal that the web app has finished loading.
 */
export function signalReady(): void {
  if (isInWebView()) {
    postToNative({ type: 'READY' });
  }
}

/**
 * Ask the host which page this one is for (ROUTE_REQUEST). Sent by a page
 * loaded without its query — the bundle is fetched and parsed while the
 * host works out what to open — and answered with NAVIGATE_TO, which
 * {@link onNavigateTo} delivers. No-op outside the WebView, where the URL
 * is the whole answer.
 */
export function requestRoute(): void {
  if (isInWebView()) {
    postToNative({ type: 'ROUTE_REQUEST' });
  }
}

/**
 * Register a handler for "show this query instead" (NAVIGATE_TO) — the
 * answer to {@link requestRoute}, and how a host re-points a WebView it is
 * keeping rather than rebuilding. Returns the unsubscribe.
 */
export function onNavigateTo(handler: (search: string) => void): () => void {
  return onNativeMessage((msg) => {
    if (msg.type === 'NAVIGATE_TO' && typeof msg.payload?.search === 'string') {
      handler(msg.payload.search);
    }
  });
}

/**
 * Post an app-defined event to the native shell (APP_EVENT). The shell is
 * app-agnostic about `kind`/`data`; the native side handles them via
 * `setAppEventHandler` (nativeBridge). No-op outside the WebView.
 */
export function postAppEvent(kind: string, data?: unknown): void {
  if (isInWebView()) {
    postToNative({ type: 'APP_EVENT', payload: { kind, data } });
  }
}

/**
 * Forward a log line to the native side so it appears in the Xcode console.
 * No-op in non-WebView environments (browser's own console is already visible).
 */
export function logToNative(
  level: 'log' | 'warn' | 'error',
  tag: string,
  text: string,
): void {
  if (isInWebView()) {
    postToNative({ type: 'LOG', payload: { level, tag, text } });
  }
}

/**
 * Register a handler for one kind of app-defined event from native — the
 * `reply` leg of `postAppEvent` (nativeBridge's AppEventReply). Returns the
 * unsubscribe. Other kinds, and every other message, pass through untouched.
 */
export function onAppEvent(kind: string, handler: (data: unknown) => void): () => void {
  return onNativeMessage((msg) => {
    if (msg.type === 'APP_EVENT' && msg.payload.kind === kind) handler(msg.payload.data);
  });
}

type NativeListener = (msg: NativeToWebMessage) => void;

/** One window's listeners, and the single function the native side calls
 *  (`window.__facetBridgeHandler`) that hands each message to all of them.
 *  `foreign` is a handler someone else had installed before the first
 *  listener here; it keeps receiving every message, and is put back when
 *  the last listener goes. */
interface BridgeRegistry {
  listeners: Set<NativeListener>;
  dispatch: NativeListener;
  foreign?: NativeListener;
}

/** Per window object, so a fresh window (a test's, a reloaded page's)
 *  starts with no listeners. */
const registries = new WeakMap<object, BridgeRegistry>();

/**
 * Register a handler for messages from native. Returns the unsubscribe,
 * which removes THIS handler and nothing else, however many were added
 * or removed since.
 *
 * It used to CHAIN: each registration wrapped the handler it found, and
 * its unsubscribe put that handler back. Any two waits that overlapped
 * out of order broke it — a reply listener registered before a share and
 * removed while the share sheet was open restored the handler from
 * before the share, unlinking the share's wait, and the SHARE_RESULT
 * that arrived later reached nobody: the export screen sat on
 * "Packing this page…" until the app was killed (CozyJournal bug report
 * e3825177). A set has no order to get wrong.
 */
export function onNativeMessage(handler: NativeListener): () => void {
  let reg = registries.get(window);
  if (!reg || window.__facetBridgeHandler !== reg.dispatch) {
    const listeners = new Set<NativeListener>();
    const created: BridgeRegistry = {
      listeners,
      foreign: window.__facetBridgeHandler,
      dispatch: (msg) => {
        // A snapshot: a listener may unsubscribe (or subscribe another)
        // while it handles this message.
        for (const l of [...listeners]) l(msg);
        created.foreign?.(msg);
      },
    };
    reg = created;
    registries.set(window, reg);
    window.__facetBridgeHandler = reg.dispatch;
  }
  const own = reg;
  // A wrapper per registration, so the same function registered twice is
  // two entries and each unsubscribe removes its own.
  const entry: NativeListener = (msg) => handler(msg);
  own.listeners.add(entry);
  return () => {
    if (!own.listeners.delete(entry) || own.listeners.size > 0) return;
    if (window.__facetBridgeHandler === own.dispatch) {
      window.__facetBridgeHandler = own.foreign;
      registries.delete(window);
    }
  };
}

/**
 * Apply safe area insets as CSS custom properties on the document root.
 * Call this when receiving SAFE_AREA_INSETS from native.
 */
export function applySafeAreaInsets(insets: { top: number; bottom: number; left: number; right: number }): void {
  const root = document.documentElement;
  root.style.setProperty('--sat', `${insets.top}px`);
  root.style.setProperty('--sab', `${insets.bottom}px`);
  root.style.setProperty('--sal', `${insets.left}px`);
  root.style.setProperty('--sar', `${insets.right}px`);
}

/**
 * Put the image pipeline's cost counters (docs/image_refactor.md §5) within
 * reach of a real device.
 *
 * The counters answer questions an Instruments trace cannot: it sees a JS
 * heap as anonymous malloc blocks, so "bytes this tick re-read" and "decodes
 * this tick" are invisible to it however long you record. In Jest they are
 * asserted directly; on a phone there was no way to read them at all, which
 * left the budgets pinned against fakes and never against hardware.
 *
 * Two ways in, because the two debugging situations differ:
 *   - `window.__perf` for a Safari Web Inspector attached to the WebView,
 *     where you can reset, edit the page, and read back interactively.
 *   - `__perf.log()` for a device with no inspector attached — the line goes
 *     to native and lands in the Xcode console beside everything else.
 *
 * Gated on DIAGNOSTICS. The counters carry no data about the user, but a
 * shipping build has no reason to hand a page script a diagnostic surface —
 * and the dynamic import below is one more chunk fetch at boot, in an app
 * whose cold-start chunk fetches have failed before (the AsyncRequireError
 * recovery path exists for exactly that).
 *
 * Installed at module load rather than from initBridge, because initBridge
 * has no caller — every web entry reaches this module for its own import
 * (isInWebView, postAppEvent, signalReady...) and never for the init. Hanging
 * the handle off initBridge meant it was never installed on a device, while a
 * test that called initBridge directly passed anyway.
 */
function installPerfCounterHandle(): void {
  void import('@/engine/debug/perfCounters')
    .then((m) => {
      (window as unknown as { __perf?: unknown }).__perf = {
        read: () => m.readPerfCounters(),
        /** Zero them, so the next read covers one tick and not the session. */
        reset: () => { m.resetPerfCounters(); return 'perf counters zeroed'; },
        /** What `fn` alone cost — the same delta the tests assert on. */
        delta: m.perfDelta,
        /** Dump to the Xcode console; returns the counters for the console too. */
        log: (reason = 'manual') => {
          const c = m.readPerfCounters();
          logToNative('log', 'perf', `${reason} — ${m.formatPerfCounters(c)}`);
          return c;
        },
      };
    })
    .catch(() => {
      // A chunk-load failure here must not take the bridge down with it:
      // this is a diagnostic, and the app boots fine without it.
    });
}

// Guarded, so importing this module outside the shell (plain web, a test)
// installs nothing. __FACET_NATIVE_SHELL is set by the WebView's
// injectedJavaScriptBeforeContentLoaded, which runs before any page script,
// so it is already true by the time this line does.
if (isInWebView() && DIAGNOSTICS) installPerfCounterHandle();

let bridgeInitialized = false;

/** The window event an APP_STATE message is re-broadcast as, its detail
 *  the message's payload (`{ state: 'active' | 'background' }`). */
export const APP_STATE_EVENT = 'facet:appstate';

/** The window event a MEMORY_WARNING message is re-broadcast as (no
 *  detail): iOS is short of memory, and the page may let go of what it
 *  can make again (DrawBots report 02c92cea). */
export const MEMORY_WARNING_EVENT = 'facet:memorywarning';

/**
 * Initialize the bridge: register native-message handlers, install the global
 * error/recovery handlers, and arm a fallback splash-dismiss timer. The app's
 * first screen is expected to call signalReady() itself within
 * a few hundred ms of mounting; the timer here is a safety net so the native
 * splash is never stuck if mounting/hydration/storage stalls.
 *
 * Idempotent, and self-installing (see the call below the definition).
 * It had NO caller at all, and three things silently did not happen:
 *
 *  - Native pings for liveness after a long background and reloads the
 *    WebView if no pong comes within WATCHDOG_MS. Nothing ponged, so the
 *    app reloaded itself every time it was reopened more than five minutes
 *    after being backgrounded — a false positive every single time, for the
 *    one bug the probe exists to catch.
 *  - SAFE_AREA_INSETS arrived on every READY and were never applied.
 *  - The window error/unhandledrejection handlers were never installed, so
 *    the AsyncRequireError recovery path could not run and no uncaught
 *    error reached the native log.
 *
 * Idempotency matters because every onNativeMessage registration hears
 * every message: a second call would pong twice and dispatch every
 * app-state event twice.
 */
export function initBridge(): void {
  if (!isInWebView() || bridgeInitialized) return;
  bridgeInitialized = true;

  installGlobalErrorHandlers();

  onNativeMessage((msg) => {
    if (msg.type === 'SAFE_AREA_INSETS') {
      applySafeAreaInsets(msg.payload);
    } else if (msg.type === 'APP_STATE') {
      // Re-broadcast as a window-level CustomEvent so any component (e.g.,
      // the figure editor's Canvas) can subscribe without coupling to this
      // module. Native AppState is more reliable than visibilitychange
      // inside WKWebView for the figure-editor WebGL recovery path.
      try {
        window.dispatchEvent(new CustomEvent(APP_STATE_EVENT, { detail: msg.payload }));
      } catch {
        // CustomEvent unavailable in some old envs — ignore.
      }
    } else if (msg.type === 'MEMORY_WARNING') {
      // The same way, for the same reason: what a page can let go of is
      // its own business, and a page that keeps nothing simply does not
      // listen (DrawBots report 02c92cea).
      try {
        window.dispatchEvent(new CustomEvent(MEMORY_WARNING_EVENT));
      } catch {
        // CustomEvent unavailable in some old envs — ignore.
      }
    } else if (msg.type === 'RESUME_HEALTH_PING') {
      // Pong from inside a requestAnimationFrame callback. The point is not
      // the postMessage itself (JS is alive even on a dead surface) but that
      // the paint loop has actually ticked. If the WKWebView surface was
      // evicted during suspension, rAF will not deliver in time and the
      // native-side watchdog will reload us.
      const { nonce } = msg.payload;
      requestAnimationFrame(() => {
        postToNative({ type: 'RESUME_HEALTH_PONG', payload: { nonce } });
      });
    }
  });

  // Splash-dismiss fallback. Native onMessage handles READY idempotently, so
  // calling signalReady() twice (here + the first screen) is harmless.
  // Picked at 4 s — long enough that the normal first-screen rAF path always
  // wins on a healthy launch, short enough that a stalled first paint is not
  // a permanent splash.
  setTimeout(signalReady, 4000);
}

// Self-installing, for the same reason the perf handle is: every web entry
// reaches this module for its own imports and none of them called the init.
// Leaving that to a caller is what broke it, and a second entry point added
// later would break it again.
if (isInWebView()) initBridge();

/** For tests: forget that the bridge was initialized. */
export function __resetBridgeInitForTest(): void {
  bridgeInitialized = false;
}

// AsyncRequireError recovery. Metro caches the rejected promise from a failed
// chunk fetch, so any subsequent `import()` of the same module keeps returning
// that rejection within the JS session. The only escape is a hard reload.
//
// On cold-install iPhones the failing chunk (e.g. the 26 MB CompositionEditor
// bundle) is also missing from iOS's file cache, so a naive reload right after
// the failure tends to fail again with NSURLErrorDomain -1004 — the loopback
// socket / GCDWebServer accept loop is still in the bad state that caused the
// original chunk-fetch failure. So before reloading we (1) poll the server
// origin until it actually responds, and (2) warm-fetch the failing chunk via
// raw `fetch()` — which bypasses Metro's poisoned AsyncRequire cache and
// commits the bytes to iOS's file cache for the post-reload retry.
//
// `sessionStorage` survives `window.location.reload()` but not app kill, which
// is exactly the lifetime we need: cap retries within a single launch, then
// fall through to ErrorBoundary so the user can see the real error.
//
const RECOVERY_KEY = 'facet:asyncRequireRecovery';
const MAX_RECOVERIES = 2;
let recoveryInFlight = false;

function isAsyncRequireError(msg: string): boolean {
  return msg.includes('AsyncRequireError')
    || (msg.includes('Loading module') && msg.includes('localhost:'));
}

function extractChunkUrl(msg: string): string | null {
  const m = msg.match(/https?:\/\/[^\s)'"]+\.js/);
  return m ? m[0] : null;
}

async function pollServerHealthy(serverOrigin: string, maxMs: number): Promise<boolean> {
  const deadline = Date.now() + maxMs;
  let delay = 200;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(serverOrigin + '/index.html', { cache: 'reload' });
      if (r.ok) return true;
    } catch {
      // server still unreachable — keep polling
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 2, 1500);
  }
  return false;
}

async function warmChunk(chunkUrl: string): Promise<boolean> {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(chunkUrl, { cache: 'reload' });
      if (r.ok) {
        // Drain the body so iOS commits the file to its page cache before reload.
        await r.arrayBuffer();
        return true;
      }
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * (i + 1)));
  }
  return false;
}

// Parallel raw-fetch probe of the failing chunk URL.
// We want to know which bucket the failure falls into:
//   • TypeError / network error → loopback socket / GCDWebServer accept loop
//     never received the request (cross-reference with native [server] log:
//     no matching line means socket race).
//   • non-2xx status → file-path or 404 (cross-reference with [server] log
//     showing the same status).
//   • 200 OK but content-length mismatches arrayBuffer().byteLength → mid-
//     stream truncation (gzip pipeline / WKWebView memory pressure).
//   • 200 OK with full bytes → server delivered fine; AsyncRequire's own
//     module evaluation rejected (parse error, runtime exception in the
//     module). Different fix entirely — look at the chunk's eval output.
async function probeChunk(chunkUrl: string): Promise<void> {
  const start = Date.now();
  try {
    const r = await fetch(chunkUrl, { cache: 'reload' });
    // headers may be absent on minimal mock Responses; keep the probe robust.
    let cl: string | null = null;
    try { cl = r.headers?.get?.('content-length') ?? null; } catch { cl = null; }
    let bodyBytes = -1;
    let bodyError: string | null = null;
    try {
      const buf = await r.arrayBuffer();
      bodyBytes = buf.byteLength;
    } catch (e) {
      bodyError = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    }
    const elapsed = Date.now() - start;
    logToNative('warn', 'asyncRequireRecovery.probe',
      `status=${r.status ?? '?'} content-length=${cl ?? '?'} body=${bodyBytes}b bodyError=${bodyError ?? 'none'} ${elapsed}ms`);
  } catch (e) {
    const elapsed = Date.now() - start;
    const name = e instanceof Error ? e.name : 'unknown';
    const message = e instanceof Error ? e.message : String(e);
    logToNative('warn', 'asyncRequireRecovery.probe',
      `network-error name=${name} msg=${message} ${elapsed}ms`);
  }
}

async function recoverFromAsyncRequireFailure(msg: string): Promise<void> {
  if (recoveryInFlight) return;
  if (!isAsyncRequireError(msg)) return;
  recoveryInFlight = true;

  let count = 0;
  try {
    count = Number(sessionStorage.getItem(RECOVERY_KEY) ?? '0');
  } catch {
    // sessionStorage unavailable — treat as first attempt and skip the loop guard
  }

  if (count >= MAX_RECOVERIES) {
    logToNative('error', 'asyncRequireRecovery', `giving up after ${count} attempts`);
    try { sessionStorage.removeItem(RECOVERY_KEY); } catch {}
    return; // Let ErrorBoundary surface the original error.
  }

  try { sessionStorage.setItem(RECOVERY_KEY, String(count + 1)); } catch {}

  const chunkUrl = extractChunkUrl(msg);
  const origin = chunkUrl
    ? new URL(chunkUrl).origin
    : (typeof window !== 'undefined' ? window.location.origin : '');

  logToNative('warn', 'asyncRequireRecovery', `attempt ${count + 1}, chunk=${chunkUrl ?? '?'}`);

  // Probe the failing chunk independently. Do this BEFORE
  // pollServerHealthy so the very first network event after the failure is
  // captured, not whatever pollServerHealthy's `/index.html` fetch turns up.
  if (chunkUrl) {
    await probeChunk(chunkUrl);
  }

  const serverOk = await pollServerHealthy(origin, 5000);
  logToNative('warn', 'asyncRequireRecovery', `server healthy=${serverOk}`);

  if (chunkUrl && serverOk) {
    const warm = await warmChunk(chunkUrl);
    logToNative('warn', 'asyncRequireRecovery', `chunk warm=${warm}`);
  }

  window.location.reload();
}

/**
 * Reset the AsyncRequire recovery counter. Call after a successful boot so the
 * next failure starts with a fresh budget. Safe to call from any environment.
 */
export function clearAsyncRequireRecoveryCounter(): void {
  try { sessionStorage.removeItem(RECOVERY_KEY); } catch {}
}

// Internal hooks for unit testing. Not part of the public API.
export const __asyncRequireInternals = {
  isAsyncRequireError,
  extractChunkUrl,
  recoverFromAsyncRequireFailure,
  resetForTest(): void { recoveryInFlight = false; },
  RECOVERY_KEY,
  MAX_RECOVERIES,
};

/**
 * Forward uncaught errors and unhandled promise rejections to the native console.
 * Also flushes the diagnostic ring buffer so the failure has a timeline attached.
 */
function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (e) => {
    const err = e.error;
    const msg = err?.stack || err?.message || e.message || 'unknown error';
    logToNative('error', 'window.error', String(msg));
    void recoverFromAsyncRequireFailure(String(msg));
  });

  window.addEventListener('unhandledrejection', (e) => {
    const reason: unknown = e.reason;
    const msg = reason instanceof Error
      ? (reason.stack || reason.message)
      : safeStringify(reason);
    logToNative('error', 'unhandledrejection', String(msg));
    void recoverFromAsyncRequireFailure(String(msg));
  });
}

function safeStringify(v: unknown): string {
  try { return typeof v === 'string' ? v : JSON.stringify(v); } catch { return '[unserializable]'; }
}
