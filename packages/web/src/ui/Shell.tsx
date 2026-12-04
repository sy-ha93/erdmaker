import { Canvas } from './canvas/Canvas';
import { LeftPanel } from './LeftPanel';
import { Notices } from './Notices';
import { RightPanel } from './right/RightPanel';
import { EmptyTab } from './screens/EmptyTab';
import { Loading } from './screens/Loading';
import { ModelError } from './screens/ModelError';
import { NoModel } from './screens/NoModel';
import { useApp } from './store-context';
import { TabBar } from './TabBar';
import { TopBar } from './TopBar';

/** The four regions of an opened folder (FR-10, Design System). */
export function Shell() {
  return (
    <div className="app-shell" data-testid="app-shell">
      <TopBar />
      <Notices />
      <div className="shell-body">
        <LeftPanel />
        <main className="canvas-region" data-testid="canvas-region">
          <CanvasPlace />
        </main>
        <RightPanel />
      </div>
    </div>
  );
}

/** The canvas region: the tab bar and the canvas, or a state screen (FR-16). */
function CanvasPlace() {
  const status = useApp((state) => state.status);
  const switching = useApp((state) => state.switching !== null);
  const reading = status === 'loading' || switching;
  return (
    <div className="canvas-place">
      {status === 'ready' && (
        <>
          <TabBar />
          <div className="canvas-stage">
            <Canvas />
            <EmptyTab />
          </div>
        </>
      )}
      {status === 'no-model' && <NoModel />}
      {status === 'model-error' && <ModelError />}
      {reading && <Loading />}
    </div>
  );
}
