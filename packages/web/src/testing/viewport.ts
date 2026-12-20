import { act } from '@testing-library/react';

/** happy-dom's own window API (its default window is 1024 × 768). */
interface HappyWindow {
  happyDOM: { setViewport(viewport: { width: number; height: number }): void };
}

/** Resizes the test window; a change fires `resize`, as in a browser. */
export function setWindowWidth(width: number): void {
  act(() => {
    (window as unknown as HappyWindow).happyDOM.setViewport({
      width,
      height: 768,
    });
  });
}

/** happy-dom's default window width, for an `afterEach`. */
export const DEFAULT_WINDOW_WIDTH = 1024;
