import type { Viewport } from '../view/cull';
import type { Focus } from './reveal';

export type { Viewport };

/** What the canvas draws at a zoom (FR-14 "단계", D-02). */
export type Tier = 'full' | 'head' | 'box';

/** From this zoom up everything is drawn (`full`). */
export const FULL_FROM = 0.5;
/** From this zoom up to `FULL_FROM` boxes show their heads only (`head`); below, plain boxes. */
export const HEAD_FROM = 0.3;

/** React Flow's zoom bounds (FR-14). */
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 2;

/** The tier of a zoom: `z ≥ 0.5` full, `0.3 ≤ z < 0.5` head, below box (FR-14). */
export const tierOf = (zoom: number): Tier =>
  zoom >= FULL_FROM ? 'full' : zoom >= HEAD_FROM ? 'head' : 'box';

/** A box in flow coordinates. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The viewport that shows `box`'s center in the middle of a `width` × `height` screen at `zoom`. */
export function centerOn(
  box: Box,
  zoom: number,
  width: number,
  height: number,
): Viewport {
  return {
    x: width / 2 - (box.x + box.width / 2) * zoom,
    y: height / 2 - (box.y + box.height / 2) * zoom,
    zoom,
  };
}

/** What the canvas does with its viewport. */
export type ViewportPlan =
  | { kind: 'none' }
  /** Fit the whole drawing (FR-14 "화면 맞춤"). */
  | { kind: 'fit' }
  /** Back to where the tab was left (FR-14 "탭 전환"). */
  | { kind: 'restore'; viewport: Viewport }
  /** Center the revealed entity at the asked zoom (FR-14 드러내기 4번). */
  | { kind: 'center'; box: Box; zoom: number };

/**
 * The viewports of the tabs shown in a session (FR-14): each tab's last
 * viewport is kept and given back when the tab is shown again; a tab shown
 * the first time is fitted, unless a reveal asks to center an entity of it
 * (an address with `table`). A reveal is taken once: the same request seen
 * again (the tab shown again later) does nothing.
 */
export interface TabViewports {
  /**
   * The plan for the canvas showing tab `key`: `entering` when it was just
   * put on screen; `focus` the state's reveal request; `boxOf` finds the
   * entity's box in what the tab draws.
   */
  plan(
    key: string,
    entering: boolean,
    focus: Focus | null,
    boxOf: (entity: string) => Box | undefined,
  ): ViewportPlan;
  /** Keeps `viewport` as tab `key`'s. */
  save(key: string, viewport: Viewport): void;
  /** Tab `key`'s kept viewport, if any. */
  saved(key: string): Viewport | undefined;
}

export function createTabViewports(): TabViewports {
  const kept = new Map<string, Viewport>();
  let taken: Focus | null = null;
  return {
    plan(key, entering, focus, boxOf) {
      if (focus !== null && focus !== taken) {
        const box = boxOf(focus.entity);
        if (box !== undefined) {
          taken = focus;
          return { kind: 'center', box, zoom: focus.zoom };
        }
      }
      if (!entering) return { kind: 'none' };
      const viewport = kept.get(key);
      return viewport === undefined
        ? { kind: 'fit' }
        : { kind: 'restore', viewport };
    },
    save(key, viewport) {
      kept.set(key, { ...viewport });
    },
    saved: (key) => kept.get(key),
  };
}

/**
 * The canvas's own work that `whenIdle()` waits for (appendix I.1): a
 * viewport move under way. `begin()` gives the function that ends it.
 */
export interface CanvasActivity {
  begin(): () => void;
  /** Resolves once no work is under way. */
  settled(): Promise<void>;
  busy(): boolean;
}

export function createCanvasActivity(): CanvasActivity {
  let count = 0;
  let waiters: (() => void)[] = [];
  return {
    begin() {
      count += 1;
      let ended = false;
      return () => {
        if (ended) return;
        ended = true;
        count -= 1;
        if (count > 0) return;
        const woken = waiters;
        waiters = [];
        for (const wake of woken) wake();
      };
    },
    settled() {
      if (count === 0) return Promise.resolve();
      return new Promise((resolve) => waiters.push(resolve));
    },
    busy: () => count > 0,
  };
}

/** The app's canvas activity: the canvas reports to it, `whenIdle()`'s frames wait on it. */
export const canvasActivity = createCanvasActivity();
