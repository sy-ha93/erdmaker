import type { AppState } from '../../state/store';
import {
  comparisonOf,
  evaluateChangeset,
  summaryText,
} from '../../view/compare';
import { useApp } from '../store-context';

/** What is compared, in words. */
function titleOf({ compare, loaded, changesets }: AppState): string {
  if (compare === null || loaded === null) return '';
  if (compare.kind === 'version') return `${compare.name} 버전과 비교 중`;
  const file = changesets.find(({ id }) => id === compare.id);
  const title =
    file &&
    evaluateChangeset(loaded.model, file.id, file.text).changeset?.title;
  return `변경안 미리 보기: ${title ?? compare.id}`;
}

/** The band among the notices while comparing (F14): what with, the summary, the way out. */
export function CompareBand() {
  const title = useApp(titleOf);
  const comparison = useApp(comparisonOf);
  const comparing = useApp((state) => state.compare !== null);
  const end = useApp((state) => state.endCompare);
  return (
    comparing && (
      <div className="compare-band" data-testid="compare-band">
        <strong>{title}</strong>
        <span className="compare-summary" data-testid="compare-summary">
          {comparison === null
            ? '이 변경안은 지금 모델에 맞지 않습니다'
            : summaryText(comparison.diff)}
        </span>
        <span className="compare-note">비교하는 동안은 고칠 수 없습니다</span>
        <button
          type="button"
          className="button small"
          data-testid="compare-end"
          onClick={end}
        >
          비교 끝내기
        </button>
      </div>
    )
  );
}
