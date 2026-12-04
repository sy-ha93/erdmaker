/**
 * The timers the watcher and the signal collector run on. The browser's are
 * given in the app; unit tests give a fake clock they move by hand
 * (`src/testing/clock.ts`).
 */
export interface Clock {
  setTimeout(callback: () => void, ms: number): number;
  clearTimeout(id: number): void;
  /** Milliseconds, as `Date.now()`. */
  now(): number;
}

/** Something that dispatches events by name: the document or the window. */
export interface Listenable {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** What the watcher and the collector read of the document. */
export interface VisibleDocument extends Listenable {
  readonly visibilityState: DocumentVisibilityState;
}
