import type { Clock } from './clock';
import type { KeyValueStore } from './kv';

/** The key of the opened folder in the store (appendix C). */
export const FOLDER_KEY = 'folder';
/** The key of what is remembered of that folder. */
export const STATE_KEY = 'state';
/** How long after a change the memory is written (FR-08). */
export const MEMORY_DELAY = 500;

/** The opened folder as remembered (appendix C). */
export type RememberedFolder =
  | { kind: 'picked'; name: string; handle: FileSystemDirectoryHandle }
  | { kind: 'opfs'; name: string };

export type Names = 'logical' | 'physical';
export type Level = 'entity' | 'key' | 'attribute';

export interface TabDisplay {
  names?: Names;
  level?: Level;
}

/** What is remembered of one model (appendix C). */
export interface RememberedModel {
  name?: string;
  tabs: string[];
  activeTab?: string;
  schemaFilter?: string | null;
  display?: Record<string, TabDisplay>;
}

/** What is remembered of the opened folder (appendix C). */
export interface RememberedState {
  version: 1;
  lastModel?: string;
  rightPanelWidth?: number;
  /** Only `false` is written: the panel is open unless closed. */
  rightPanelOpen?: boolean;
  /** The stopped merge the screen wrote: Git waits for the commit, not for this app. */
  mergeDone?: string;
  models: Record<string, RememberedModel>;
}

export const emptyState = (): RememberedState => ({ version: 1, models: {} });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isOptional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value);

const NAMES = new Set<unknown>(['logical', 'physical']);
const LEVELS = new Set<unknown>(['entity', 'key', 'attribute']);

function isTabDisplay(value: unknown): value is TabDisplay {
  return (
    isRecord(value) &&
    isOptional(value.names, (v) => NAMES.has(v)) &&
    isOptional(value.level, (v) => LEVELS.has(v))
  );
}

function isRememberedModel(value: unknown): value is RememberedModel {
  return (
    isRecord(value) &&
    isOptional(value.name, isString) &&
    Array.isArray(value.tabs) &&
    value.tabs.every(isString) &&
    isOptional(value.activeTab, isString) &&
    isOptional(value.schemaFilter, (v) => v === null || isString(v)) &&
    isOptional(
      value.display,
      (v) => isRecord(v) && Object.values(v).every(isTabDisplay),
    )
  );
}

/**
 * The remembered state read back, or `undefined` when it is not version 1 or
 * not shaped as appendix C says: then the app starts from nothing.
 */
export function parseRememberedState(
  value: unknown,
): RememberedState | undefined {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !isOptional(value.lastModel, isString) ||
    !isOptional(
      value.rightPanelWidth,
      (v) => typeof v === 'number' && Number.isFinite(v),
    ) ||
    !isOptional(value.rightPanelOpen, (v) => typeof v === 'boolean') ||
    !isOptional(value.mergeDone, isString) ||
    !isRecord(value.models) ||
    !Object.values(value.models).every(isRememberedModel)
  ) {
    return undefined;
  }
  return value as unknown as RememberedState;
}

/** The remembered folder read back, or `undefined` when it is not shaped as one. */
export function parseRememberedFolder(
  value: unknown,
): RememberedFolder | undefined {
  if (!isRecord(value) || !isString(value.name)) return undefined;
  if (value.kind === 'opfs') return { kind: 'opfs', name: value.name };
  if (
    value.kind === 'picked' &&
    isRecord(value.handle) &&
    value.handle.kind === 'directory'
  ) {
    return value as unknown as RememberedFolder;
  }
  return undefined;
}

/** Reads a key, taking a refusing store for an empty one (appendix C). */
export async function readMemory(
  kv: KeyValueStore,
  key: string,
): Promise<unknown> {
  try {
    return await kv.get(key);
  } catch {
    return undefined;
  }
}

/** What the writer puts, read at the moment it writes. */
export interface MemorySnapshot {
  folder: RememberedFolder;
  state: RememberedState;
}

export interface MemoryWriter {
  /**
   * Writes what `read` gives 500 ms after the last call, unless the folder
   * generation has moved on by then (FR-08).
   */
  schedule(folder: number): void;
  /** Drops a write not yet made: another folder was opened. */
  discard(): void;
  /**
   * A write of the current folder is waiting or under way (`whenIdle()`
   * waits for it); one left of an older folder is not (appendix I.1).
   */
  busy(): boolean;
  stop(): void;
}

export interface MemoryWriterDeps {
  kv: KeyValueStore;
  clock: Clock;
  /** The current folder generation. */
  folderGeneration(): number;
  /** What to write now, or `undefined` for nothing. */
  read(): MemorySnapshot | undefined;
  /** Told when a write ends or is dropped. */
  onSettled(): void;
}

/**
 * Writes the memory 500 ms after the last change (FR-08), one write at a time
 * for each folder generation. A write holds the folder generation it was asked
 * in and checks it right before each `put`: one asked for an older folder
 * never writes again. A write of an older folder still under way does not hold
 * up the current folder's: that one starts at once, with its own state. A
 * refused `put` is ignored (appendix C: no memory then).
 */
export function createMemoryWriter(deps: MemoryWriterDeps): MemoryWriter {
  const { clock } = deps;
  let timer: number | undefined;
  let held: number | undefined;
  /** The writes under way, by folder generation; `again` asks for one more. */
  const runs = new Map<number, { again: boolean }>();
  let stopped = false;

  async function write(folder: number): Promise<void> {
    for (const key of [FOLDER_KEY, STATE_KEY] as const) {
      if (stopped || deps.folderGeneration() !== folder) return;
      const snapshot = deps.read();
      if (snapshot === undefined) return;
      try {
        await deps.kv.put(
          key,
          snapshot[key === FOLDER_KEY ? 'folder' : 'state'],
        );
      } catch {
        // No memory when the store refuses (appendix C).
      }
    }
  }

  function run(folder: number): void {
    const state = { again: false };
    runs.set(folder, state);
    void write(folder).finally(() => {
      if (state.again && !stopped) {
        run(folder);
        return;
      }
      runs.delete(folder);
      deps.onSettled();
    });
  }

  function fire(): void {
    timer = undefined;
    const folder = held;
    held = undefined;
    if (folder === undefined) return;
    const under = runs.get(folder);
    if (under !== undefined) {
      // One write at a time for a folder: this one follows the running one.
      under.again = true;
      return;
    }
    run(folder);
  }

  return {
    schedule(folder) {
      if (stopped) return;
      if (timer !== undefined) clock.clearTimeout(timer);
      held = folder;
      timer = clock.setTimeout(fire, MEMORY_DELAY);
    },
    discard() {
      if (timer !== undefined) clock.clearTimeout(timer);
      timer = undefined;
      held = undefined;
      for (const state of runs.values()) state.again = false;
      deps.onSettled();
    },
    busy: () => timer !== undefined || runs.has(deps.folderGeneration()),
    stop() {
      stopped = true;
      if (timer !== undefined) clock.clearTimeout(timer);
      timer = undefined;
      held = undefined;
      for (const state of runs.values()) state.again = false;
    },
  };
}
