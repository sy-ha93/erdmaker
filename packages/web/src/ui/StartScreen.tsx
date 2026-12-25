import { useApp } from './store-context';

/** The screen with no folder open (FR-05). */
export function StartScreen() {
  const remembered = useApp((state) => state.remembered);
  const reopenRemembered = useApp((state) => state.reopenRemembered);
  const openFolder = useApp((state) => state.openFolder);
  const openExample = useApp((state) => state.openExample);
  const setDdl = useApp((state) => state.setDdl);
  const dropRefused = useApp((state) => state.dropRefused);
  const exampleError = useApp((state) => state.exampleError);

  return (
    <main className="start-screen" data-testid="screen-start">
      <div className="card start-card">
        <h1 className="start-title">erdmaker</h1>
        <p className="start-lead">모델 폴더를 열어 ERD를 봅니다</p>
        {remembered?.access === 'denied' && (
          <p className="start-problem">이 폴더를 읽을 권한이 없습니다</p>
        )}
        {remembered?.access === 'missing' && (
          <p className="start-problem">폴더를 찾지 못했습니다</p>
        )}
        {dropRefused && <p className="start-problem">폴더를 놓아 주세요</p>}
        {exampleError !== null && (
          <p className="start-problem">
            예제를 받지 못했습니다: {exampleError}
          </p>
        )}
        <div className="start-actions">
          {remembered?.access === 'prompt' && (
            <button
              type="button"
              className="button primary"
              data-testid="reopen-folder"
              // No await before it: the permission request needs this click's activation.
              onClick={() => void reopenRemembered()}
            >
              {remembered.name} 다시 열기
            </button>
          )}
          <button
            type="button"
            // The screen's one primary action, unless a remembered folder waits.
            className={
              remembered?.access === 'prompt' ? 'button' : 'button primary'
            }
            data-testid="open-folder"
            // No await before it: the folder picker needs this click's activation.
            onClick={() => void openFolder()}
          >
            폴더 열기
          </button>
          <button
            type="button"
            className="button"
            data-testid="open-example"
            onClick={() => void openExample()}
          >
            예제 모델 열기
          </button>
          <button
            type="button"
            className="button"
            data-testid="new-model"
            onClick={() => setDdl('new')}
          >
            새 모델 만들기
          </button>
          <button
            type="button"
            className="button"
            data-testid="open-ddl"
            onClick={() => setDdl('import')}
          >
            DDL·DBML에서 만들기
          </button>
        </div>
        <p className="start-hint">폴더를 이 창에 끌어놓아도 됩니다</p>
      </div>
    </main>
  );
}
