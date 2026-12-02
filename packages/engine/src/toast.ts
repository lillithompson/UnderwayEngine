import { createListeners } from './listeners';

const listeners = createListeners<string>();

export function showToast(message: string): void {
  listeners.notify(message);
}

export function subscribeToast(fn: (message: string) => void): () => void {
  return listeners.subscribe(fn);
}
