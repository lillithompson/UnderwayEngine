import { loadShowTouches, saveShowTouches } from './persistence';
import { createListeners } from './listeners';

let value = false;
const listeners = createListeners();
let loaded = false;

export function subscribe(listener: () => void): () => void {
  const leave = listeners.subscribe(listener);
  if (!loaded) {
    loaded = true;
    loadShowTouches().then(stored => {
      if (stored !== value) {
        value = stored;
        listeners.notify();
      }
    });
  }
  return leave;
}

export function getSnapshot(): boolean {
  return value;
}

export function setShowTouches(next: boolean): void {
  if (value === next) return;
  value = next;
  listeners.notify();
  saveShowTouches(next);
}
