import { useRef } from 'react';
import { useApp } from '../store-context';
import { Modal } from './Modal';

/**
 * The `dialog-unsaved` dialog (F10 FR-06, appendix E.3), up while a switch
 * waits on edits that could not be written: leave without them, or stay.
 * The focus starts at 취소, which Escape also is.
 */
export function UnsavedDialog() {
  const open = useApp((state) => state.dialog?.kind === 'unsaved');
  const resolveUnsaved = useApp((state) => state.resolveUnsaved);
  const cancel = useRef<HTMLButtonElement>(null);
  if (!open) return null;
  return (
    <Modal
      testId="dialog-unsaved"
      title="저장하지 않은 편집"
      initial={cancel}
      onEscape={() => resolveUnsaved('cancel')}
    >
      <p className="dialog-text">
        파일에 쓰지 못한 편집이 있습니다. 옮기면 그 편집은 없어집니다.
      </p>
      <div className="dialog-actions">
        <button
          type="button"
          className="button destructive"
          data-testid="dialog-unsaved-discard"
          onClick={() => resolveUnsaved('discard')}
        >
          버리고 옮기기
        </button>
        <button
          ref={cancel}
          type="button"
          className="button"
          data-testid="dialog-unsaved-cancel"
          onClick={() => resolveUnsaved('cancel')}
        >
          취소
        </button>
      </div>
    </Modal>
  );
}
