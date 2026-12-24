import ELK from 'elkjs/lib/elk-api.js';
import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url';
import { arrange, type Progress } from './arrange';
import type { Graph, Places } from './graph';

/** What the worker says: how far it is, then the places or why it failed. */
export type LayoutMessage =
  | { type: 'progress'; progress: Progress }
  | { type: 'done'; places: Places }
  | { type: 'failed'; reason: string };

const say = (message: LayoutMessage) => self.postMessage(message);

/**
 * Arranges one graph off the page's thread (F12). ELK runs in a worker of
 * its own under this one: its file stays as published (EPL-2.0), and both
 * end when the page ends this one.
 */
self.onmessage = (event: MessageEvent<Graph>) => {
  const failed = (reason: string) => say({ type: 'failed', reason });
  const elk = new ELK({
    workerFactory: () => {
      const inner = new Worker(elkWorkerUrl);
      // ELK waits for an answer for ever when its worker cannot start.
      inner.addEventListener('error', (event) =>
        failed(event.message || 'the layout engine did not start'),
      );
      inner.addEventListener('messageerror', () =>
        failed('the layout engine gave an answer that cannot be read'),
      );
      return inner;
    },
  });
  arrange(event.data, elk, (progress) => say({ type: 'progress', progress }))
    .then((places) => say({ type: 'done', places }))
    .catch((error: unknown) =>
      failed(error instanceof Error ? error.message : String(error)),
    );
};
