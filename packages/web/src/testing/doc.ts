import type { Listenable, VisibleDocument } from '../state/clock';

/** An event target a test fires by hand and counts the listeners of. */
export interface FakeTarget extends Listenable {
  /** Calls every listener of `type`, in the order they were added. */
  fire(type: string): void;
  /** How many listeners are added and not removed, of all types. */
  listeners(): number;
}

/** A document whose visibility the test sets. */
export interface FakeDocument extends FakeTarget, VisibleDocument {
  /** Sets the visibility and fires `visibilitychange`. */
  setVisibility(state: DocumentVisibilityState): void;
}

function createTarget(): FakeTarget {
  const added = new Map<string, (() => void)[]>();
  return {
    addEventListener(type, listener) {
      const list = added.get(type) ?? [];
      if (!list.includes(listener)) list.push(listener);
      added.set(type, list);
    },
    removeEventListener(type, listener) {
      const list = added.get(type) ?? [];
      added.set(
        type,
        list.filter((item) => item !== listener),
      );
    },
    fire(type) {
      for (const listener of [...(added.get(type) ?? [])]) listener();
    },
    listeners() {
      let count = 0;
      for (const list of added.values()) count += list.length;
      return count;
    },
  };
}

/** A window standing in for `focus` and the other window events. */
export function createFakeWindow(): FakeTarget {
  return createTarget();
}

export function createFakeDocument(
  visibility: DocumentVisibilityState = 'visible',
): FakeDocument {
  const target = createTarget();
  let state = visibility;
  return {
    ...target,
    get visibilityState() {
      return state;
    },
    setVisibility(next) {
      state = next;
      target.fire('visibilitychange');
    },
  };
}
