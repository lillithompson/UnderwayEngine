import { readFileSync } from 'fs';
import { join } from 'path';

// iOS's memory warning reaches the page (DrawBots report 02c92cea): the
// shell listened for AppState 'change' alone, so nothing told the page the
// system was short of memory and the WebView never shed a cache before
// jetsam took it. WebViewShell pulls in react-native and cannot be
// imported here, so this reads the source, as
// webViewShellRecoveryEvent.test.ts does. What the page does with it is
// the page's (each app's own); the bridge's half is webBridge.init.test.ts.

const SRC = readFileSync(join(__dirname, '..', 'WebViewShell.tsx'), 'utf8');

/** The app-state effect: from its listener to its dependency list. */
function appStateEffect(): string {
  const start = SRC.indexOf("const sub = AppState.addEventListener('change'");
  const end = SRC.indexOf('}, [webReady, sendToWeb, clearWatchdog]);', start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return SRC.slice(start, end);
}

describe('WebViewShell memory warning', () => {
  it('listens for AppState memoryWarning and sends the page MEMORY_WARNING, with no payload', () => {
    const effect = appStateEffect();
    expect(effect).toContain("const memory = AppState.addEventListener('memoryWarning', () => {");
    expect(effect).toContain("sendToWeb({ type: 'MEMORY_WARNING' });");
    expect(effect).toContain("console.log('[webViewShell] memory warning');");
  });

  it('is subscribed and let go with the app-state listener: only once the page is ready, removed on cleanup', () => {
    const effect = appStateEffect();
    // The effect returns before either listener while the page is not
    // ready, as it always did for the app state.
    const before = SRC.slice(SRC.lastIndexOf('useEffect(() => {', SRC.indexOf(effect)), SRC.indexOf(effect));
    expect(before).toContain('if (!webReady) return;');
    expect(effect).toContain('sub.remove();');
    expect(effect).toContain('memory.remove();');
  });

  it('is in the protocol, native to web', () => {
    const protocol = readFileSync(join(__dirname, '..', '..', 'bridge', 'protocol.ts'), 'utf8');
    expect(protocol).toContain("type: 'MEMORY_WARNING';");
    expect(protocol).toMatch(/export type NativeToWebMessage =[^;]*\| MemoryWarningMessage/);
  });
});
