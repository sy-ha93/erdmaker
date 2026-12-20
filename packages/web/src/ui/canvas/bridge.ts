import { createContext } from 'react';
import type { Point } from '../../view/routes';

/**
 * What the canvas tells the controls around it (F10 FR-09): the center of
 * the visible canvas in flow coordinates, while a canvas is drawn.
 */
export interface CanvasBridge {
  /** The drawn canvas's center in flow coordinates, or `null` with none. */
  flowCenter(): Point | null;
  /** The drawn canvas gives its center; the returned function takes it back. */
  serve(flowCenter: () => Point): () => void;
}

export function createCanvasBridge(): CanvasBridge {
  let current: (() => Point) | null = null;
  return {
    flowCenter: () => current?.() ?? null,
    serve(flowCenter) {
      current = flowCenter;
      return () => {
        if (current === flowCenter) current = null;
      };
    },
  };
}

/** The open folder's bridge, which `Shell` provides; `null` outside one. */
export const CanvasBridgeContext = createContext<CanvasBridge | null>(null);
