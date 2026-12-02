import { tabLabel } from './labels';
import { LeftPanel } from './LeftPanel';
import { Notices } from './Notices';
import { useApp } from './store-context';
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
 * Until the canvas comes (stage 7): the open tab's name, or what is
 * happening (the state screens come in stage 8).
 */
function CanvasPlace() {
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
        return state.activeTab === null ? '' : tabLabel(state, state.activeTab);
    }
  });
  return <p className="canvas-place">{text}</p>;
}
