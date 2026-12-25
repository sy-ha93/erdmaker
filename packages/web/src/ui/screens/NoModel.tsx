import { useApp } from '../store-context';

/** No folder with a `model.yaml` below the opened one (FR-16). */
export function NoModel() {
  const folder = useApp((state) => state.folder?.name ?? '');
  const openFolder = useApp((state) => state.openFolder);
  const openExample = useApp((state) => state.openExample);
  const setDdl = useApp((state) => state.setDdl);
  return (
    <div className="state-screen" data-testid="screen-no-model">
      <div className="card state-card">
        <p className="state-title">
          {folder}에 <code>model.yaml</code>이 있는 폴더가 없습니다
        </p>
        <div className="state-actions">
          <button
            type="button"
            className="button primary"
            data-testid="open-folder"
            // The picker is asked for within the click (FR-03).
            onClick={() => void openFolder()}
          >
            폴더 열기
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
          <button
            type="button"
            className="button"
            data-testid="open-example"
            onClick={() => void openExample()}
          >
            예제 모델 열기
          </button>
        </div>
      </div>
    </div>
  );
}
