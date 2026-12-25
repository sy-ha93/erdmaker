import { useState } from 'react';
import { areaFieldCommand, newAreaCommand } from '../../view/edit-commands';
import { areasInTreeOrder } from '../../view/tree';
import { canEdit } from '../right/editable';
import { EditableCell } from '../right/EditableCell';
import { ChoiceField } from '../right/EntityForm';
import { useApp } from '../store-context';
import { Modal } from './Modal';

/**
 * The subject areas: made, named, put in a group and deleted. Each change is
 * one command, saved at once and undone by Ctrl+Z; an area deleted takes no
 * entity with it.
 */
export function AreasDialog({ onClose }: { onClose: () => void }) {
  const model = useApp((state) => state.loaded?.model);
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const openTab = useApp((state) => state.openTab);
  const [name, setName] = useState('');
  if (model === undefined) return null;
  const areas = areasInTreeOrder(model);
  const groups = model.manifest?.data.areaGroups ?? [];

  const add = () => {
    const command = newAreaCommand(name);
    if (command === null || !editable) return;
    void execute(command).then((result) => {
      if (!result.ok) return;
      setName('');
      if (result.id !== undefined) openTab(result.id);
    });
  };

  return (
    <Modal testId="dialog-areas" title="주제영역 관리" onEscape={onClose}>
      <p className="dialog-text">
        지워도 엔터티는 모델에 남습니다. 엔터티를 넣고 빼는 것은 엔터티 폼의
        &quot;주제영역&quot;에서 합니다.
      </p>
      <ul className="area-list" data-testid="area-list">
        {areas.map((area) => (
          <li key={area.id} className="area-line">
            <EditableCell
              kind="field"
              testId={`area-name-${area.id}`}
              errorTestId={`area-name-${area.id}-error`}
              label="주제영역 이름"
              value={area.name}
              toEdit={(text) => areaFieldCommand(area, 'name', text)}
            />
            {groups.length > 0 && (
              <ChoiceField
                testId={`area-group-${area.id}`}
                label="묶음"
                value={area.group ?? ''}
                options={[
                  ['', '묶음 없음'],
                  ...groups.map((group) => [group.id, group.name] as const),
                ]}
                onChoose={(value) =>
                  areaFieldCommand(area, 'group', value).command
                }
              />
            )}
            <span className="tree-count">{area.entities.length}</span>
            <button
              type="button"
              className="button small danger-text"
              data-testid={`area-delete-${area.id}`}
              aria-label={`${area.name} 지우기`}
              aria-disabled={editable ? undefined : true}
              onClick={() => {
                if (!editable) return;
                void execute({ type: 'subjectArea.delete', id: area.id });
              }}
            >
              지우기
            </button>
          </li>
        ))}
      </ul>
      <form
        className="area-line"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <input
          className="input"
          data-testid="area-new-name"
          aria-label="새 주제영역 이름"
          placeholder="새 주제영역 이름"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button
          type="submit"
          className="button"
          data-testid="area-add"
          aria-disabled={editable && name.trim() !== '' ? undefined : true}
        >
          추가
        </button>
      </form>
      <div className="dialog-actions">
        <button
          type="button"
          className="button"
          data-testid="areas-close"
          onClick={onClose}
        >
          닫기
        </button>
      </div>
    </Modal>
  );
}
