import { useSyncExternalStore } from 'react';
import { rightPanelMaxFor } from '../state/store';

const subscribe = (changed: () => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};

/** The window's width, again on each resize. */
export const useWindowWidth = (): number =>
  useSyncExternalStore(subscribe, () => window.innerWidth);

/**
 * The right panel as drawn in this window (F10 단계 4 리뷰 3회차): the
 * remembered width cut to `rightPanelMaxFor` the window, and that most.
 */
export function useRightPanelWidth(stored: number): {
  width: number;
  max: number;
} {
  const max = rightPanelMaxFor(useWindowWidth());
  return { width: Math.min(stored, max), max };
}
