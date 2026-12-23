import type { Progress } from './arrange';
import type { Graph, Places } from './graph';
import type { LayoutMessage } from './worker';

/** Arranges a graph; aborting `signal` stops it at once and answers `null`. */
export type ArrangeRunner = (
  graph: Graph,
  onProgress: (progress: Progress) => void,
  signal: AbortSignal,
) => Promise<Places | null>;

/** The runner of the app: a worker per arrangement, ended with it. */
export const runInWorker: ArrangeRunner = (graph, onProgress, signal) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), {
      type: 'module',
    });
    const end = (settle: () => void) => {
      worker.terminate();
      signal.removeEventListener('abort', stop);
      settle();
    };
    const stop = () => end(() => resolve(null));
    if (signal.aborted) {
      stop();
      return;
    }
    signal.addEventListener('abort', stop);
    worker.onmessage = ({ data }: MessageEvent<LayoutMessage>) => {
      if (data.type === 'progress') onProgress(data.progress);
      else if (data.type === 'done') end(() => resolve(data.places));
      else end(() => reject(new Error(data.reason)));
    };
    worker.onerror = (event) =>
      end(() => reject(new Error(event.message || 'the worker did not start')));
    worker.postMessage(graph);
  });
