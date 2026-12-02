import { Canvas } from './canvas/Canvas';
import { LeftPanel } from './LeftPanel';
import { Notices } from './Notices';
import { useApp } from './store-context';
import { TabBar } from './TabBar';
import { TopBar } from './TopBar';

/** The four regions of an opened folder (FR-10, Design System). */
export function Shell() {
  const width = useApp((state) => state.rightPanelWidth);
  return (
    <div className="app-shell" data-testid="app-shell">
      <TopBar />
      <Notices />
      <div className="shell-body">
        <LeftPanel />
        <main className="canvas-region" data-testid="canvas-region">
          <CanvasPlace />
        </main>
        <aside
          className="right-panel"
          data-testid="right-panel"
          style={{ width }}
        />
      </div>
    </div>
  );
}

/**
 * The canvas region: the tab bar and the canvas once a model is shown;
 * until the state screens come (stage 8), what is happening in one line.
 */
function CanvasPlace() {
  const status = useApp((state) => state.status);
  const text = useApp((state) => {
    const folder = state.folder?.name ?? '';
    switch (state.status) {
      case 'loading':
        return `${folder} 읽는 중`;
      case 'no-model':
        return `${folder}에 model.yaml이 있는 폴더가 없다`;
      case 'model-error':
        return '모델을 읽지 못했다';
      default:
        return '';
    }
  });
  if (status === 'ready') {
    return (
      <>
        <TabBar />
        <Canvas />
      </>
    );
  }
  return <p className="canvas-place">{text}</p>;
}
