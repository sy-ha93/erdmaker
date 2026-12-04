/**
 * The two marks the first-screen time is measured between (P-02, AC-13):
 * a model was read and put in the state, then the canvas drew it (nodes
 * measured, two frames). The names are fixed: the performance test and the
 * gate look for them.
 */
let awaitingCanvas = false;

/**
 * A model was put in the state to be shown (P-45): opened, switched to, or
 * changed by a reload.
 */
export function markModelLoaded(): void {
  awaitingCanvas = true;
  performance.mark('erd:model-loaded');
}

/**
 * No canvas will draw the model marked loaded (P-45: it could not be read):
 * a later canvas must not pair with that mark.
 */
export function dropModelLoaded(): void {
  awaitingCanvas = false;
}

/** The canvas drew; marked once after each model loaded. */
export function markCanvasReady(): void {
  if (!awaitingCanvas) return;
  awaitingCanvas = false;
  performance.mark('erd:canvas-ready');
}
