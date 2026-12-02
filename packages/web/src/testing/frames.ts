/** Stands in for the canvas's two frames (`ControllerDeps.frames`). */
export interface FakeFrames {
  (): Promise<void>;
  /** In manual mode: lets every waiting caller go on. */
  release(): void;
  /** How many callers wait. */
  waiting(): number;
  /** How many times frames were asked for. */
  asked(): number;
  /** From now on frames pass only when released (`true`) or at once. */
  setManual(manual: boolean): void;
}

/** Frames that pass at once, or, `manual`, only when the test releases them. */
export function createFakeFrames(manual = false): FakeFrames {
  let waiters: (() => void)[] = [];
  let asked = 0;
  const frames = (() => {
    asked += 1;
    if (!manual) return Promise.resolve();
    return new Promise<void>((resolve) => waiters.push(resolve));
  }) as FakeFrames;
  frames.release = () => {
    const woken = waiters;
    waiters = [];
    for (const wake of woken) wake();
  };
  frames.waiting = () => waiters.length;
  frames.asked = () => asked;
  frames.setManual = (next) => {
    manual = next;
  };
  return frames;
}
