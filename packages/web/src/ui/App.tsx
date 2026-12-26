import { useRef, type DragEvent, type ReactNode } from 'react';
import type { ChatStore } from '../chat/chat';
import type { AppStore } from '../state/store';
import { ChatContext } from './chat-context';
import { DdlDialog } from './dialogs/Ddl';
import { DropOverlay } from './DropOverlay';
import { ErrorBoundary } from './screens/ErrorBoundary';
import { Shell } from './Shell';
import { useEditShortcuts } from './shortcuts';
import { StartScreen } from './StartScreen';
import { StoreContext, useApp } from './store-context';
import { UnsupportedScreen } from './UnsupportedScreen';

export function App({
  store,
  chat = null,
}: {
  store: AppStore;
  chat?: ChatStore | null;
}) {
  return (
    <StoreContext value={store}>
      <ErrorBoundary
        onReread={() => {
          // Drawn again, it could fail again.
          store.getState().setMerging(false);
          void store.getState().reread();
        }}
      >
        <ChatContext value={chat}>
          <Screen />
        </ChatContext>
      </ErrorBoundary>
    </StoreContext>
  );
}

function Screen() {
  const status = useApp((state) => state.status);
  useEditShortcuts();
  if (status === 'unsupported') return <UnsupportedScreen />;
  return (
    <DropArea>
      {status === 'start' ? <StartScreen /> : <Shell />}
      <DdlDialog />
    </DropArea>
  );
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
