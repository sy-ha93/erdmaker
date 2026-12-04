/**
 * The folder and model generations (FR-08, decision 28, appendix I). A piece
 * of work holds the generations it started in and, after each await, asks
 * here whether they are still the current ones before it touches the state,
 * the notices or the memory. A newer choice always wins; older work is
 * dropped quietly.
 */

/** The generations a piece of work started in. */
export interface Held {
  readonly folder: number;
  readonly model: number;
}

/** How held generations stand against the current ones. */
export type Standing = 'current' | 'model-changed' | 'folder-changed';

export interface Generations {
  /** The current generations. */
  current(): Held;
  /** A new folder: both generations rise (FR-08). */
  nextFolder(): Held;
  /** A model chosen in the same folder: the model generation rises. */
  nextModel(): Held;
  standing(held: Held): Standing;
  /** Whether work holding `held` may still write: both generations are current. */
  isCurrent(held: Held): boolean;
  /** Whether work that cares for the folder only (watch, gathering, memory) may still act. */
  isCurrentFolder(held: Pick<Held, 'folder'>): boolean;
  /** Ends every generation: from now on nothing held is current. */
  close(): void;
}

export function createGenerations(onChange: (held: Held) => void): Generations {
  let folder = 0;
  let model = 0;
  let closed = false;
  const current = (): Held => ({ folder, model });
  const standing = (held: Held): Standing => {
    if (closed || held.folder !== folder) return 'folder-changed';
    return held.model === model ? 'current' : 'model-changed';
  };
  return {
    current,
    nextFolder() {
      folder += 1;
      model += 1;
      onChange(current());
      return current();
    },
    nextModel() {
      model += 1;
      onChange(current());
      return current();
    },
    standing,
    isCurrent: (held) => standing(held) === 'current',
    isCurrentFolder: (held) => !closed && held.folder === folder,
    close() {
      closed = true;
    },
  };
}
