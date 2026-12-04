import type { Clock, Listenable, VisibleDocument } from './clock';

/** Quiet after the last signal before a reload (FR-07). */
export const GATHER_QUIET = 300;
/** The longest a reload waits after the first signal of a gathering (FR-07). */
export const GATHER_LONGEST = 2_000;

export interface SignalCollectorDeps {
  clock: Clock;
  doc: VisibleDocument;
  win: Listenable;
  /** Reads the folder again. Its failures are its own to show. */
  reload: () => Promise<void>;
}

export interface SignalCollector {
  /** One change that may matter: a watch record, a scan that differed. */
  signal(): void;
  /** A gathering timer is set or a reload is queued behind the running one. */
  pending(): boolean;
  /** Clears the timer and removes the listeners; nothing runs afterwards. */
  stop(): void;
}

/**
 * Gathers change signals into reloads (FR-07): one reload 300 ms after the
 * last signal and at most 2 seconds after the first. Reloads never overlap:
 * signals that come during one make one more right after it ends. The
 * document becoming visible and the window taking focus are signals too.
 */
export function createSignalCollector(
  deps: SignalCollectorDeps,
): SignalCollector {
  const { clock, doc, win } = deps;
  let firstAt: number | undefined;
  let timer: number | undefined;
  let running = false;
  let queued = false;
  let stopped = false;

  function signal(): void {
    if (stopped) return;
    if (running) {
      queued = true;
      return;
    }
    const now = clock.now();
    firstAt ??= now;
    if (timer !== undefined) clock.clearTimeout(timer);
    const due = Math.min(now + GATHER_QUIET, firstAt + GATHER_LONGEST);
    timer = clock.setTimeout(fire, due - now);
  }

  function fire(): void {
    timer = undefined;
    firstAt = undefined;
    void run();
  }

  async function run(): Promise<void> {
    running = true;
    try {
      await deps.reload();
    } catch {
      // The reload shows its own failure; the next signal tries again.
    } finally {
      running = false;
    }
    if (stopped || !queued) return;
    queued = false;
    void run();
  }

  const onVisibility = () => {
    if (doc.visibilityState === 'visible') signal();
  };
  const onFocus = () => signal();
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('focus', onFocus);

  return {
    signal,
    pending: () => timer !== undefined || queued,
    stop() {
      if (stopped) return;
      stopped = true;
      queued = false;
      if (timer !== undefined) clock.clearTimeout(timer);
      timer = undefined;
      doc.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('focus', onFocus);
    },
  };
}
