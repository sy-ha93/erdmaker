import type { Clock } from '../state/clock';
import { probeRoot, type RootState } from './probe';

/** How the opened folder is being watched (appendix F `state().watch`). */
export type WatchKind = 'observer' | 'polling' | 'off';

/** The constructor of the browser's change observer, or a test's stand-in. */
export type ObserverType = new (
  callback: (records: FileSystemChangeRecord[]) => void,
) => Pick<FileSystemObserver, 'observe' | 'disconnect'>;

/** From the end of one scan to the start of the next (decision 14). */
export const SCAN_INTERVAL = 3_000;

/**
 * Folders whose changes never matter to a model: Git's, the MCP server's
 * change sets, packages (FR-07). Other dot-named files and folders do: the
 * core reads every file under `entities/` and the dictionary folders.
 */
const UNWATCHED_FOLDERS = new Set(['.git', '.erdmaker', 'node_modules']);
/** Chrome's swap files beside a file being written. */
const SWAP_SUFFIX = '.crswap';

/** Whether a change at `path` (path components below the opened folder) is a signal. */
export function isWatchedPath(path: readonly string[]): boolean {
  if (path.some((name) => UNWATCHED_FOLDERS.has(name))) return false;
  return path.length === 0 || !path[path.length - 1].endsWith(SWAP_SUFFIX);
}

function isSignal(record: FileSystemChangeRecord): boolean {
  switch (record.type) {
    case 'unknown':
      return true;
    case 'errored':
      return false;
    case 'moved':
      return (
        isWatchedPath(record.relativePathComponents) ||
        (record.relativePathMovedFrom !== null &&
          isWatchedPath(record.relativePathMovedFrom))
      );
    default:
      return isWatchedPath(record.relativePathComponents);
  }
}

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Every watched file's path, size and time of change, as one text. */
async function signature(root: FileSystemDirectoryHandle): Promise<string> {
  const parts: string[] = [];
  const walk = async (folder: FileSystemDirectoryHandle, prefix: string) => {
    for await (const [name, handle] of folder.entries()) {
      if (handle.kind === 'directory') {
        if (!UNWATCHED_FOLDERS.has(name)) {
          await walk(handle as FileSystemDirectoryHandle, `${prefix}${name}/`);
        }
      } else if (isWatchedPath([name])) {
        const file = await (handle as FileSystemFileHandle).getFile();
        parts.push(`${prefix}${name}\0${file.size}\0${file.lastModified}`);
      }
    }
  };
  await walk(root, '');
  return parts.sort(byCodeUnits).join('\n');
}

export interface WatchDeps {
  clock: Clock;
  /** Scans run only while it is visible. */
  doc: { readonly visibilityState: DocumentVisibilityState };
  /** The observer class; leave the key out for the browser's, give `undefined` for none. */
  observer?: ObserverType | undefined;
  probe?: (root: FileSystemDirectoryHandle) => Promise<RootState>;
  /** Told each time the way of watching is settled. */
  onKind?: (kind: WatchKind) => void;
  /**
   * Told once, right after the first signal, when watching first holds (the
   * observer registered, or the first scan done).
   */
  onReady?: () => void;
  /** Told once when the folder is gone or no longer readable; watching has stopped. */
  onLost?: (state: Exclude<RootState, 'alive'>) => void;
}

function browserObserver(): ObserverType | undefined {
  return (globalThis as { FileSystemObserver?: ObserverType })
    .FileSystemObserver;
}

/**
 * Watches the opened folder and calls `onSignal` for each change that may
 * matter (FR-07): records of the browser's observer, filtered, or, when there
 * is none or it is refused, a scan 3 seconds after the previous one ends
 * whose signature differs (decision 14). An `errored` record probes the
 * folder first: gone or denied is the folder lost; alive is observed once
 * more, and a refusal there switches to scanning. Once the observer has
 * registered, and after the first scan, `onSignal` is called once: what
 * changed before watching held is read again. Returns the function that
 * stops it all; nothing is called after it.
 */
export function watchFolder(
  root: FileSystemDirectoryHandle,
  onSignal: () => void,
  deps: WatchDeps,
): () => void {
  const { clock, doc } = deps;
  const Observer = 'observer' in deps ? deps.observer : browserObserver();
  const probe = deps.probe ?? probeRoot;
  let stopped = false;
  let observer: Pick<FileSystemObserver, 'observe' | 'disconnect'> | undefined;
  let timer: number | undefined;
  let last: string | undefined;
  let ready = false;

  /** The signal once watching holds, and the first time `onReady`. */
  function held(): void {
    onSignal();
    if (!ready) {
      ready = true;
      deps.onReady?.();
    }
  }

  function stop(): void {
    if (stopped) return;
    stopped = true;
    observer?.disconnect();
    observer = undefined;
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
  }

  function lose(state: Exclude<RootState, 'alive'>): void {
    deps.onKind?.('off');
    deps.onLost?.(state);
    stop();
  }

  /** The folder's state; a probe that fails says it can no longer be read. */
  const probeSafely = () => probe(root).catch((): RootState => 'denied');

  /**
   * Observes the folder, or scans when it cannot. Either way gives one signal
   * once it holds: changes before it, or in the gap after an `errored`
   * record, may have gone unrecorded (P-14).
   */
  async function observe(): Promise<void> {
    if (Observer === undefined) {
      startScanning();
      return;
    }
    let current: Pick<FileSystemObserver, 'observe' | 'disconnect'>;
    try {
      current = new Observer((records) => {
        if (!stopped && observer === current) take(records);
      });
    } catch {
      if (!stopped) startScanning();
      return;
    }
    observer = current;
    try {
      await current.observe(root, { recursive: true });
    } catch {
      if (observer === current) {
        observer = undefined;
        current.disconnect();
        if (!stopped) startScanning();
      }
      return;
    }
    if (stopped || observer !== current) return;
    deps.onKind?.('observer');
    held();
  }

  function take(records: readonly FileSystemChangeRecord[]): void {
    if (records.some(isSignal)) onSignal();
    if (records.some((record) => record.type === 'errored')) void recover();
  }

  async function recover(): Promise<void> {
    observer?.disconnect();
    observer = undefined;
    const state = await probeSafely();
    if (stopped) return;
    if (state === 'alive') await observe();
    else lose(state);
  }

  /** Scans from now on; its first scan's signal covers any gap before it (P-14). */
  function startScanning(): void {
    deps.onKind?.('polling');
    void scan();
  }

  function scheduleScan(): void {
    if (!stopped) timer = clock.setTimeout(() => void scan(), SCAN_INTERVAL);
  }

  async function scan(): Promise<void> {
    timer = undefined;
    if (doc.visibilityState !== 'visible') {
      scheduleScan();
      return;
    }
    let next: string;
    try {
      next = await signature(root);
    } catch {
      // A file going away mid-scan fails it too: only a gone folder is lost.
      const state = await probeSafely();
      if (stopped) return;
      if (state === 'alive') scheduleScan();
      else lose(state);
      return;
    }
    if (stopped) return;
    // The first scan is the baseline: a change made between the model's read
    // and this scan shows only by reading again, so it is one signal too.
    const before = last;
    last = next;
    if (before === undefined) held();
    else if (next !== before) onSignal();
    scheduleScan();
  }

  void observe();
  return stop;
}
