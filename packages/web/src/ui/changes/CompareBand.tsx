import type { AppState } from '../../state/store';
import {
  comparisonOf,
  evaluateChangeset,
  summaryText,
} from '../../view/compare';
import { UNTITLED } from './untitled';
import { focusNext } from '../right/focus-next';
import { useApp } from '../store-context';

/** What is compared, in words. */
function titleOf({
  compare,
  loaded,
  changesets,
  takenFiles,
}: AppState): string {
  if (compare === null || loaded === null) return '';
  if (compare.kind === 'version') return `${compare.name} 버전과 비교 중`;
  const file = changesets.find(({ id }) => id === compare.id);
  const title =
    file &&
    evaluateChangeset(loaded.model, file.id, file.text, takenFiles).changeset
      ?.title;
  return `변경안 미리 보기: ${title ?? UNTITLED}`;
}

/** The band among the notices while comparing (F14): what with, the summary, the way out. */
export function CompareBand() {
  const title = useApp(titleOf);
  const comparison = useApp(comparisonOf);
  const kind = useApp((state) => state.compare?.kind);
  const end = useApp((state) => state.endCompare);
  return (
    kind !== undefined && (
      <div className="compare-band" data-testid="compare-band">
        <strong>{title}</strong>
        <span className="compare-summary" data-testid="compare-summary">
          {comparison === null
            ? kind === 'version'
              ? '읽지 못한 파일이 있어 비교하지 않습니다. 검증 탭의 오류를 먼저 고치세요'
              : '이 변경안은 지금 모델에 맞지 않습니다'
            : summaryText(comparison.diff)}
        </span>
        <span className="compare-note">비교하는 동안은 고칠 수 없습니다</span>
        <button
          type="button"
          className="button small"
          data-testid="compare-end"
          onClick={() => {
            end();
            focusNext('canvas');
          }}
        >
          비교 끝내기
        </button>
      </div>
    )
  );
}
