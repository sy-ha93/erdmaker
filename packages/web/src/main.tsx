import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createAppStore } from './state/store';
import { App } from './ui/App';
import './styles.css';

const root = document.getElementById('root');
if (root === null) throw new Error('index.html has no #root element');
const store = createAppStore({ win: window });
createRoot(root).render(
  <StrictMode>
    <App store={store} />
  </StrictMode>,
);
