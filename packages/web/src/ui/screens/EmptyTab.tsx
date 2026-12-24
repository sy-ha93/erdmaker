import { useMemo } from 'react';
import { tabMembers } from '../../view/filter';
import { useApp } from '../store-context';

/**
 * Over the canvas when the open tab draws no entity box (FR-16, P-43);
 * "필터 풀기" when the filter is what hides them.
 */
export function EmptyTab() {
  const model = useApp((state) => state.loaded?.model);
  const tab = useApp((state) => state.activeTab);
  const names = useApp((state) => state.names);
  const filter = useApp((state) => state.schemaFilter);
  const setSchemaFilter = useApp((state) => state.setSchemaFilter);
  const shown = useMemo(() => {
    if (model === undefined || tab === null) return undefined;
    const boxes = (by: typeof filter) =>
      tabMembers(model, tab, names, by).boxes.size;
    if (boxes(filter) > 0) return undefined;
    return { byFilter: filter !== undefined && boxes(undefined) > 0 };
  }, [model, tab, names, filter]);
  if (shown === undefined) return null;
  return (
    <div className="state-screen overlay" data-testid="canvas-empty">
      <div className="card state-card">
        <p className="state-title">이 주제영역에 보일 엔터티가 없습니다</p>
        {shown.byFilter && (
          <button
            type="button"
            className="button"
            data-testid="clear-filter"
            onClick={() => setSchemaFilter(undefined)}
          >
            필터 풀기
          </button>
        )}
      </div>
    </div>
  );
}
