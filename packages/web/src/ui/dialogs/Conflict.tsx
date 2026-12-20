import { Fragment, useId } from 'react';
import { useApp } from '../store-context';
import { Modal } from './Modal';

/** How many changed paths the text names before "(외 n개)" (appendix E.3). */
const SHOWN_PATHS = 3;

/**
 * The conflict dialog's text: the first three paths, then how many more.
 * Each path is set in the monospace font; the text breaks anywhere (the
 * CSS), so a long path (a 63-character ID) stays inside the card.
 */
function ConflictText({ paths }: { paths: readonly string[] }) {
  const more = paths.length - SHOWN_PATHS;
  return (
    <p className="dialog-text">
      저장하려던 파일이 이 창 밖에서 바뀌었습니다:{' '}
      {paths.slice(0, SHOWN_PATHS).map((path, k) => (
        <Fragment key={k}>
          {k > 0 ? ', ' : null}
          <code className="dialog-path">{path}</code>
        </Fragment>
      ))}
      {more > 0 ? `(외 ${more}개)` : null}
    </p>
  );
}

/**
 * The conflict dialog (F10 FR-07, appendix E.3), up while the session's
 * `dialog` is one: take the files as they are outside, or write the edits
 * over them. No cancel and no Escape, and the focus starts on the box so
 * Enter picks neither: both choices lose something.
 */
export function ConflictDialog() {
  const dialog = useApp((state) => state.dialog);
  const resolveConflict = useApp((state) => state.resolveConflict);
  const noteId = useId();
  if (dialog?.kind !== 'conflict') return null;
  return (
    <Modal testId="dialog-conflict" title="밖에서 바뀐 파일">
      <ConflictText paths={dialog.paths} />
      {/* What the first choice loses, in sight before the press (E.3). */}
      <p
        className="dialog-note"
        id={noteId}
        data-testid="dialog-conflict-take-theirs-note"
      >
        밖의 것 받기는 저장하지 않은 편집을 버립니다.
      </p>
      <div className="dialog-actions">
        <button
          type="button"
          className="button primary"
          data-testid="dialog-conflict-take-theirs"
          aria-describedby={noteId}
          onClick={() => resolveConflict('theirs')}
        >
          밖의 것 받기
        </button>
        <button
          type="button"
          className="button"
          data-testid="dialog-conflict-keep-mine"
          onClick={() => resolveConflict('mine')}
        >
          내 편집으로 덮어쓰기
        </button>
      </div>
    </Modal>
  );
}
