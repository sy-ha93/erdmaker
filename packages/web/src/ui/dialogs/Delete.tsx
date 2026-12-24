import type { ReadonlyModel } from '@erdmaker/core';
import { useEffect, useRef } from 'react';
import { ALL_TAB } from '../../state/tabs';
import { deleteChoice, deleteCommand } from '../../view/edit-commands';
import { entityName, type Entity } from '../../view/names';
import { focusNext } from '../right/focus-next';
import { useApp } from '../store-context';
import { Modal } from './Modal';

/**
 * The second line (appendix E.3): what goes with the entity, the zero
 * counts left out; the children's migrated attributes only with a
 * relationship.
 */
function cascadeLine({
  relationships,
  subtypes,
  areas,
}: {
  relationships: number;
  subtypes: number;
  areas: number;
}): string | null {
  const parts = [
    ...(relationships > 0 ? [`관계 ${relationships}개`] : []),
    ...(subtypes > 0 ? [`서브타입 ${subtypes}개`] : []),
    ...(areas > 0 ? [`주제영역 ${areas}곳의 자리`] : []),
  ];
  if (parts.length === 0) return null;
  const tail = relationships > 0 ? '와 자식 엔터티의 이주된 속성도' : '도';
  return `모델에서 지우면 ${parts.join(', ')}${tail} 없어집니다.`;
}

const FIRST_LINE = {
  area: '이 주제영역에서만 빼거나 모델에서 지울 수 있습니다.',
  outside: '이 엔터티는 이 주제영역에 없습니다. 모델에서 지울 수만 있습니다.',
  all: '모델에서 지웁니다.',
} as const;

/**
 * The delete dialog (FR-10, decision 21, appendix E.3) for `entity` in
 * the open `tab`: take it out of the tab's area, or delete it from the
 * model. Nothing runs until a choice; 취소 and Escape close it. The focus
 * stays within it and goes back to where it was when it closes.
 */
export function DeleteDialog({
  model,
  tab,
  entity,
  onClose,
}: {
  model: ReadonlyModel;
  tab: string;
  entity: Entity;
  onClose: () => void;
}) {
  const execute = useApp((state) => state.execute);
  const names = useApp((state) => state.names);
  const cancel = useRef<HTMLButtonElement>(null);
  const choice = deleteChoice(model, tab, entity.id);
  const cascade = cascadeLine(choice);

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  const choose = (from: 'model' | 'area') => {
    closeRef.current();
    // Within the click: a write permission to ask leaves before any await (FR-05).
    void execute(
      deleteCommand(
        entity.id,
        from,
        choice.kind === 'area' ? choice.area : undefined,
      ),
      // The form the dialog was opened from may be gone with the entity.
    ).then(() => focusNext('canvas'));
  };

  // The focus goes in at 취소: deleting is never the default.
  return (
    <Modal
      testId="dialog-delete"
      title={`${entityName(entity, names)} 지우기`}
      initial={cancel}
      onEscape={() => closeRef.current()}
    >
      <p className="dialog-text">{FIRST_LINE[choice.kind]}</p>
      {cascade !== null && <p className="dialog-text">{cascade}</p>}
      <div className="dialog-actions">
        {choice.kind === 'area' && (
          <button
            type="button"
            className="button"
            data-testid="dialog-delete-remove-from-area"
            onClick={() => choose('area')}
          >
            이 주제영역에서 빼기
          </button>
        )}
        <button
          type="button"
          className="button destructive"
          data-testid="dialog-delete-entity"
          onClick={() => choose('model')}
        >
          모델에서 지우기
        </button>
        <button
          ref={cancel}
          type="button"
          className="button"
          data-testid="dialog-delete-cancel"
          onClick={() => closeRef.current()}
        >
          취소
        </button>
      </div>
    </Modal>
  );
}

/**
 * The delete dialog the store asks for (`deleting`, F10 FR-10): the
 * entity form's 지우기 and the canvas's Delete open the same one. It goes
 * when its entity does (an outside change, an undo).
 */
export function DeleteHost() {
  const deleting = useApp((state) => state.deleting);
  const model = useApp((state) => state.loaded?.model);
  const tab = useApp((state) => state.activeTab) ?? ALL_TAB;
  const closeDelete = useApp((state) => state.closeDelete);
  const entity =
    deleting === null
      ? undefined
      : model?.entities.find((item) => item.data.id === deleting)?.data;
  const gone = deleting !== null && entity === undefined;
  useEffect(() => {
    if (gone) closeDelete();
  }, [gone, closeDelete]);
  if (model === undefined || entity === undefined) return null;
  return (
    <DeleteDialog
      key={entity.id}
      model={model}
      tab={tab}
      entity={entity}
      onClose={closeDelete}
    />
  );
}
