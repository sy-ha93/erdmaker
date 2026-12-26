import { useState } from 'react';
import { CanvasBridgeContext, createCanvasBridge } from './canvas/bridge';
import { Canvas } from './canvas/Canvas';
import { ConflictDialog } from './dialogs/Conflict';
import { StoppedMergeDialog } from './dialogs/StoppedMerge';
import { UnsavedDialog } from './dialogs/Unsaved';
import { DictionaryPane, itemShown } from './dictionary/DictionaryPane';
import { LeftPanel } from './LeftPanel';
import { Notices } from './Notices';
import { RightPanel } from './right/RightPanel';
import { EmptyTab } from './screens/EmptyTab';
import { Loading } from './screens/Loading';
import { ModelError } from './screens/ModelError';
import { NoModel } from './screens/NoModel';
import { useApp } from './store-context';
import { TabBar } from './TabBar';
import { Toast } from './Toast';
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
          <DictionaryPane />
          <Toast />
        </main>
        <RightPanel />
      </div>
      <StoppedMergeDialog />
      <ConflictDialog />
      <UnsavedDialog />
    </div>
  );
}

/** The canvas region: the tab bar and the canvas, or a state screen (FR-16). */
function CanvasPlace() {
  const status = useApp((state) => state.status);
  const switching = useApp((state) => state.switching !== null);
  const [bridge] = useState(createCanvasBridge);
  const covered = useApp(itemShown);
  const reading = status === 'loading' || switching;
  return (
    // Under a dictionary item the canvas stays as it was, out of reach.
    <div className="canvas-place" inert={covered}>
      {status === 'ready' && (
        <CanvasBridgeContext value={bridge}>
          <TabBar />
          <div className="canvas-stage">
            <Canvas />
            <EmptyTab />
          </div>
        </CanvasBridgeContext>
      )}
      {status === 'no-model' && <NoModel />}
      {status === 'model-error' && <ModelError />}
      {reading && <Loading />}
    </div>
  );
}
