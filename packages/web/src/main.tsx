import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installDebug } from './debug';
import { createIdbKeyValueStore } from './fs/idb';
import { createController, defaultControllerFrames } from './state/controller';
import { App } from './ui/App';
import './styles.css';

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
  frames: defaultControllerFrames,
});
installDebug(window, controller);
createRoot(root).render(
  <StrictMode>
    <App store={controller.store} />
  </StrictMode>,
);
void controller.start();
