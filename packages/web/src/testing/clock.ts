import type { Clock } from '../state/clock';

/** A clock that moves only when the test moves it. */
export interface FakeClock extends Clock {
  /**
   * Moves time on by `ms`, running each timer that falls due in time order
   * (by when it was set, for the same time) and letting the promises it
   * starts settle before the next one.
   */
  advance(ms: number): Promise<void>;
  /** Lets settled promises run their callbacks, without moving time. */
  flush(): Promise<void>;
  /** How many timers are set and not yet run or cleared. */
  pending(): number;
}

interface Timer {
  id: number;
  due: number;
  callback: () => void;
}

/** One turn of the real event loop: every queued promise callback runs first. */
const turn = () =>
  new Promise<void>((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });

export function createFakeClock(start = 1_000_000): FakeClock {
  let now = start;
  let nextId = 1;
  const timers = new Map<number, Timer>();

  const earliestDue = (until: number): Timer | undefined => {
    let found: Timer | undefined;
    for (const timer of timers.values()) {
      if (timer.due > until) continue;
      if (
        found === undefined ||
        timer.due < found.due ||
        (timer.due === found.due && timer.id < found.id)
      ) {
        found = timer;
      }
    }
    return found;
  };

  const clock: FakeClock = {
    setTimeout(callback, ms) {
      const id = nextId++;
      timers.set(id, { id, due: now + Math.max(0, ms), callback });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    now: () => now,
    async advance(ms) {
      const until = now + ms;
      await turn();
      for (let timer = earliestDue(until); timer; timer = earliestDue(until)) {
        timers.delete(timer.id);
        now = timer.due;
        timer.callback();
        await turn();
      }
      now = until;
      await turn();
    },
    flush: turn,
    pending: () => timers.size,
  };
  return clock;
}
