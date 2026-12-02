/**
 * The two marks the first-screen time is measured between (P-02, AC-13):
 * a model was read and put in the state, then the canvas drew it (nodes
 * measured, two frames). The names are fixed: the performance test and the
 * gate look for them.
 */
let awaitingCanvas = false;

/** A model was read and put in the state. */
export function markModelLoaded(): void {
  awaitingCanvas = true;
  performance.mark('erd:model-loaded');
}

/** The canvas drew; marked once for each model loaded. */
export function markCanvasReady(): void {
  if (!awaitingCanvas) return;
  awaitingCanvas = false;
  performance.mark('erd:canvas-ready');
}
