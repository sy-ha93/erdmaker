/** Runs tasks one at a time, in the order given. */
export type Queue = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * A queue (FR-12): each task starts once the one before has settled, and a
 * task that fails or throws does not stop the next.
 */
export function createQueue(): Queue {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = last.then(task);
    last = run.catch(() => undefined);
    return run;
  };
}
