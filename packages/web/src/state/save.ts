import {
  FileNotFoundError,
  writeChanges,
  type FileSystemAdapter,
  type ReadonlyModel,
} from '@erdmaker/core';
import { ITEM_LISTS, type DiskRecord, type DiskText } from './disk-record';

/** The save state `state().edit.save` shows (appendix F). */
export type SaveState = 'idle' | 'saving' | 'saved' | 'failed' | 'conflict';

/** What the save line tells its owner; each is called once per event. */
export interface SaveEvents {
  /** The state or the saved model changed. */
  changed(): void;
  /**
   * A write or its conflict check threw, told first whatever comes of it
   * (a failure, a partial save, or a recovery by undo): a refusal for
   * permission is learned on every path (FR-05).
   */
  threw(error: unknown): void;
  /** A write changed nothing on disk and failed: kept for "다시 시도" (FR-06). */
  failed(error: unknown): void;
  /** A write failed after changing the disk: the folder must be read again (FR-06). */
  partial(error: unknown): void;
  /** Files to write or remove changed outside since they were read (FR-07). */
  conflict(paths: string[]): void;
  /** Nothing is left to write: a write succeeded or an undo came back to the saved model. */
  clean(): void;
  /** A write run ended, whatever its end: `busy()` is false from now. */
  settled(): void;
}

export interface SaveLineDeps {
  /** The folder's adapter, unwrapped. */
  fs: FileSystemAdapter;
  record: DiskRecord;
  /** The model last written or read (`S`). */
  saved: ReadonlyModel;
  /** The model now (`M`). */
  current(): ReadonlyModel;
  events: SaveEvents;
  /** The state with nothing to write, carried from a line before (`discard`, FR-06); `idle` by default. */
  rest?: 'idle' | 'saved';
}

/**
 * The save line of one editor (FR-06, decision 13): one write at a time,
 * always `writeChanges(adapter, S, M)`, and at most one more queued behind
 * it. A failure or a conflict halts the line until the user decides.
 */
export interface SaveLine {
  /** `S`: the model last written or read. */
  readonly saved: ReadonlyModel;
  readonly state: SaveState;
  /** The state with nothing to write: `saved` once a write succeeded on this line or the one it carries on. */
  readonly rest: 'idle' | 'saved';
  /** `M !== S`: there are edits not on disk. */
  pending(): boolean;
  /** A write runs. */
  busy(): boolean;
  /** Halted by a failure or a conflict: waiting for the user, not for work. */
  halted(): boolean;
  /** How many writes have begun, to tell a reload one began meanwhile (FR-07 1번). */
  writes(): number;
  /** After an edit: writes it, or queues one more write behind the running one. */
  kick(): void;
  /** "다시 시도" after a failure. */
  retry(): void;
  /** "내 편집으로 덮어쓰기": the halted write, without the conflict check. */
  overwrite(): void;
  /** Resolves once no write runs (a halted line is idle). */
  idle(): Promise<void>;
  /** Ends the line: nothing more is written and no event is told. */
  stop(): void;
}

/** The items a save writes or removes, by file (the manifest is never written). */
function itemsByFile(model: ReadonlyModel): Map<string, object> {
  const items = new Map<string, object>();
  for (const list of ITEM_LISTS) {
    for (const item of model[list]) items.set(item.file, item);
  }
  return items;
}

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The paths the conflict check reads (FR-07 "충돌 확인"): files of `after`
 * whose item is not the one of `before` at the same file, and files only
 * `before` has, in code unit order. New paths are left to `writeChanges`.
 */
export function conflictCandidates(
  before: ReadonlyModel,
  after: ReadonlyModel,
): string[] {
  const old = itemsByFile(before);
  const next = itemsByFile(after);
  const paths: string[] = [];
  for (const [file, item] of next) {
    const had = old.get(file);
    if (had !== undefined && had !== item) paths.push(file);
  }
  for (const file of old.keys()) if (!next.has(file)) paths.push(file);
  return paths.sort(byCodeUnits);
}

/** A file's text, or `null` when it is not there. */
async function textAt(fs: FileSystemAdapter, path: string): Promise<DiskText> {
  try {
    return await fs.readText(path);
  } catch (error) {
    if (error instanceof FileNotFoundError) return null;
    throw error;
  }
}

/** The adapter `writeChanges` is given: it counts what changed the disk and keeps the texts. */
function countingFileSystem(inner: FileSystemAdapter) {
  const texts = new Map<string, DiskText>();
  const tally = { changed: 0, failedPath: undefined as string | undefined };
  const fs: FileSystemAdapter = {
    async readText(path) {
      const text = await inner.readText(path);
      // `writeChanges` reads each path it writes: one it then leaves already holds its text.
      texts.set(path, text);
      return text;
    },
    list: (path) => inner.list(path),
    async writeText(path, text) {
      try {
        await inner.writeText(path, text);
      } catch (error) {
        tally.failedPath = path;
        throw error;
      }
      texts.set(path, text);
      tally.changed += 1;
    },
    async remove(path) {
      try {
        await inner.remove(path);
      } catch (error) {
        tally.failedPath = path;
        throw error;
      }
      texts.set(path, null);
      tally.changed += 1;
    },
  };
  return { fs, texts, tally };
}

export function createSaveLine(deps: SaveLineDeps): SaveLine {
  const { fs, record, events } = deps;
  let saved = deps.saved;
  // What the state goes back to when an undo makes a failed write moot (FR-06).
  let settledState: 'idle' | 'saved' = deps.rest ?? 'idle';
  let state: SaveState = settledState;
  let halt: 'failed' | 'conflict' | 'partial' | null = null;
  let running = false;
  let force = false;
  let stopped = false;
  let begun = 0;
  let waiters: (() => void)[] = [];

  function setState(next: SaveState): void {
    if (state === next) return;
    state = next;
    if (!stopped) events.changed();
  }

  function wake(): void {
    const woken = waiters;
    waiters = [];
    for (const resolve of woken) resolve();
  }

  /** The halted write is moot: back to the state before it (FR-06 "실패에서 돌아옴"). */
  function recover(): void {
    halt = null;
    setState(settledState);
    if (!stopped) events.clean();
  }

  /**
   * A write that failed or met a conflict: halts the line, unless an undo
   * made while it ran came back to `S` (then nothing is left to write and
   * the line recovers, as `kick` would have, had the write not been running).
   */
  function halted(why: 'failed' | 'conflict', tell: () => void): void {
    if (deps.current() === saved) {
      recover();
      return;
    }
    halt = why;
    setState(why);
    tell();
  }

  /** Paths whose text differs from the record, by reading them now. */
  async function conflicts(target: ReadonlyModel): Promise<string[]> {
    const changed: string[] = [];
    for (const path of conflictCandidates(saved, target)) {
      if ((await textAt(fs, path)) !== record.get(path)) changed.push(path);
    }
    return changed;
  }

  /** Whether a failed write left the disk as the record has it (분석 5.2). */
  async function untouched(path: string | undefined): Promise<boolean> {
    if (path === undefined) return true;
    try {
      return (await textAt(fs, path)) === record.get(path);
    } catch {
      // Unknown: kept as a failure the user can retry.
      return true;
    }
  }

  async function run(): Promise<void> {
    running = true;
    setState('saving');
    try {
      for (;;) {
        const target = deps.current();
        if (target === saved || stopped) break;
        begun += 1;
        if (!force) {
          let found: string[];
          try {
            found = await conflicts(target);
          } catch (error) {
            if (stopped) return;
            events.threw(error);
            halted('failed', () => events.failed(error));
            return;
          }
          if (stopped) return;
          if (found.length > 0) {
            halted('conflict', () => events.conflict(found));
            return;
          }
        }
        force = false;
        const counting = countingFileSystem(fs);
        try {
          await writeChanges(counting.fs, saved, target);
        } catch (error) {
          if (stopped) return;
          events.threw(error);
          const partial =
            counting.tally.changed > 0 ||
            !(await untouched(counting.tally.failedPath));
          if (stopped) return;
          if (!partial) {
            halted('failed', () => events.failed(error));
            return;
          }
          // The disk changed: read again whatever the model is now.
          halt = 'partial';
          setState('failed');
          events.partial(error);
          return;
        }
        if (stopped) return;
        saved = target;
        record.saved(counting.texts);
        settledState = 'saved';
        events.changed();
      }
      if (stopped) return;
      setState(settledState);
      events.clean();
    } finally {
      running = false;
      wake();
      if (!stopped) events.settled();
    }
  }

  return {
    get saved() {
      return saved;
    },
    get state() {
      return state;
    },
    get rest() {
      return settledState;
    },
    pending: () => deps.current() !== saved,
    busy: () => running,
    halted: () => halt !== null,
    writes: () => begun,
    kick() {
      if (stopped || halt === 'conflict' || halt === 'partial') return;
      if (running) return;
      if (deps.current() === saved) {
        if (halt === 'failed') recover();
        return;
      }
      halt = null;
      void run();
    },
    retry() {
      if (stopped || halt !== 'failed') return;
      halt = null;
      if (deps.current() === saved) {
        recover();
        return;
      }
      void run();
    },
    overwrite() {
      if (stopped || halt !== 'conflict') return;
      halt = null;
      force = true;
      if (deps.current() === saved) {
        force = false;
        recover();
        return;
      }
      void run();
    },
    idle() {
      if (!running) return Promise.resolve();
      return new Promise<void>((resolve) => waiters.push(resolve));
    },
    stop() {
      stopped = true;
      wake();
    },
  };
}
