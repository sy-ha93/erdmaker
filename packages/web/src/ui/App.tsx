import { useRef, type DragEvent, type ReactNode } from 'react';
import type { AppStore } from '../state/store';
import { DropOverlay } from './DropOverlay';
import { StartScreen } from './StartScreen';
import { StoreContext, useApp } from './store-context';
import { UnsupportedScreen } from './UnsupportedScreen';

export function App({ store }: { store: AppStore }) {
  return (
    <StoreContext value={store}>
      <Screen />
    </StoreContext>
  );
}

function Screen() {
  const status = useApp((state) => state.status);
  if (status === 'unsupported') return <UnsupportedScreen />;
  return (
    <DropArea>{status === 'start' ? <StartScreen /> : <ModelLine />}</DropArea>
  );
}

/** Until the screen frame comes (stage 5): the model's name, or what is happening. */
function ModelLine() {
  const status = useApp((state) => state.status);
  const name = useApp(
    (state) => state.loaded?.model.manifest?.data.name ?? state.model ?? '',
  );
  const folder = useApp((state) => state.folder?.name ?? '');
  const text =
    status === 'ready'
      ? name
      : status === 'loading'
        ? `${folder} 읽는 중`
        : status === 'no-model'
          ? `${folder}에 model.yaml이 있는 폴더가 없다`
          : '모델을 읽지 못했다';
  return <main className="model-line">{text}</main>;
}

const carriesFiles = (event: DragEvent) =>
  event.dataTransfer?.types.includes('Files') === true;

/** The whole window as the place to drop a folder on (decision 10). */
function DropArea({ children }: { children: ReactNode }) {
  const dragging = useApp((state) => state.dragging);
  const setDragging = useApp((state) => state.setDragging);
  const openDropped = useApp((state) => state.openDropped);
  // Entering a child fires dragenter on it before dragleave on the parent:
  // counting both keeps the overlay up while the drag stays in the window.
  const depth = useRef(0);

  return (
    <div
      className="drop-area"
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return;
        depth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        // Without this the browser opens the dropped file itself.
        if (carriesFiles(event)) event.preventDefault();
      }}
      onDragLeave={(event) => {
        if (!carriesFiles(event)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        // Within the event: the dropped items stop answering once it ends.
        if (carriesFiles(event)) void openDropped(event.dataTransfer.items);
      }}
    >
      {children}
      {dragging && <DropOverlay />}
    </div>
  );
}
