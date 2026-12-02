import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installDebug } from './debug';
import { createIdbKeyValueStore } from './fs/idb';
import { registerServiceWorker } from './pwa';
import { createController, defaultControllerFrames } from './state/controller';
import { canvasActivity } from './state/viewport';
import { App } from './ui/App';
import './styles.css';

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const root = document.getElementById('root');
if (root === null) throw new Error('index.html has no #root element');
const controller = createController({
  kv: createIdbKeyValueStore(),
  win: window,
  doc: document,
  clock: {
    setTimeout: (callback, ms) => window.setTimeout(callback, ms),
    clearTimeout: (id) => window.clearTimeout(id),
    now: () => Date.now(),
  },
  // The canvas's own work (a viewport move) first, then two frames (appendix I.1).
  frames: async () => {
    await nextFrame();
    await canvasActivity.settled();
    await defaultControllerFrames();
  },
});
installDebug(window, controller);
createRoot(root).render(
  <StrictMode>
    <App store={controller.store} />
  </StrictMode>,
);
void controller.start();
registerServiceWorker();
