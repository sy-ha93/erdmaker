import { useState } from 'react';
import type { AppState } from '../../state/store';
import {
  comparedModels,
  comparisonOf,
  evaluateChangeset,
  summaryText,
} from '../../view/compare';
import { AlterDialog } from '../dialogs/Alter';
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
        {comparison !== null && <Alter />}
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

/** The draft that takes the database from one side to the other. */
function Alter() {
  const compare = useApp((state) => state.compare);
  const loaded = useApp((state) => state.loaded);
  const changesets = useApp((state) => state.changesets);
  const takenFiles = useApp((state) => state.takenFiles);
  const [open, setOpen] = useState(false);
  const models = open
    ? comparedModels({ compare, loaded, changesets, takenFiles })
    : null;
  return (
    <>
      <button
        type="button"
        className="button small"
        data-testid="compare-alter"
        onClick={() => setOpen(true)}
      >
        ALTER 초안
      </button>
      {models !== null && (
        <AlterDialog {...models} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
