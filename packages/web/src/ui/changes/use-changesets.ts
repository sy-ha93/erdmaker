import { useEffect } from 'react';
import { useApp } from '../store-context';

/** How often the changeset folder is looked at while the page is seen. */
const LOOK_EVERY = 3_000;

/** Keeps the open model's changesets up to date (F14), and gives how many wait. */
export function useChangesets(): number {
  const ready = useApp((state) => state.status === 'ready');
  const model = useApp((state) => state.model);
  const folder = useApp((state) => state.generation.folder);
  const refresh = useApp((state) => state.refreshChangesets);
  useEffect(() => {
    if (!ready) return;
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, LOOK_EVERY);
    return () => clearInterval(timer);
  }, [ready, model, folder, refresh]);
  return useApp((state) => state.changesets.length);
}
