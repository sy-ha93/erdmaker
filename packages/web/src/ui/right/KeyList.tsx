import { useState } from 'react';
import { keyCommand } from '../../view/edit-commands';
import type { Entity } from '../../view/names';
import { useApp } from '../store-context';
import { Check } from './Check';
import { canEdit } from './editable';

type Key = NonNullable<Entity['keys']>[number];
type Kind = 'alternate' | 'inversion';

const KIND_TEXT: Record<Kind, string> = {
  alternate: '고유 키',
  inversion: '인덱스',
};

/** The unique keys and indexes (FR-15): listed, made, changed and deleted. */
export function KeyList({ entity }: { entity: Entity }) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  /** The key whose form is open; `''` a new one's. */
  const [open, setOpen] = useState<string | null>(null);
  const keys = (entity.keys ?? []).filter((key) => key.kind !== 'primary');
  const nameOf = (id: string) =>
    entity.attributes.find((attribute) => attribute.id === id)?.name ?? id;
  return (
    <section className="panel-section">
      <h3 className="panel-section-title">고유 키와 인덱스</h3>
      {keys.length > 0 && (
        <ul className="key-list" data-testid="key-list">
          {keys.map((key) => (
            <li key={key.id}>
              <div className="key-line">
                <span className="key-kind">
                  {key.kind === 'alternate' ? 'AK' : 'IE'}
                </span>
                <span>{key.physical?.name ?? key.id}</span>
                <span className="key-attributes">
                  {key.attributes.map(nameOf).join(', ')}
                </span>
                <button
                  type="button"
                  className="link-button"
                  data-testid={`key-edit-${key.id}`}
                  aria-label={`${key.physical?.name ?? key.id} 고치기`}
                  aria-expanded={open === key.id}
                  aria-disabled={editable ? undefined : true}
                  onClick={() => {
                    if (editable) setOpen(open === key.id ? null : key.id);
                  }}
                >
                  고치기
                </button>
                <button
                  type="button"
                  className="link-button danger-text"
                  data-testid={`key-delete-${key.id}`}
                  aria-label={`${key.physical?.name ?? key.id} 지우기`}
                  aria-disabled={editable ? undefined : true}
                  onClick={() => {
                    if (!editable) return;
                    void execute({
                      type: 'key.delete',
                      entity: entity.id,
                      id: key.id,
                    });
                  }}
                >
                  지우기
                </button>
              </div>
              {open === key.id && (
                <KeyForm
                  entity={entity}
                  keyData={key}
                  onDone={() => setOpen(null)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {open === '' ? (
        <KeyForm entity={entity} onDone={() => setOpen(null)} />
      ) : (
        <button
          type="button"
          className="button small"
          data-testid="key-add"
          aria-disabled={
            editable && entity.attributes.length > 0 ? undefined : true
          }
          onClick={() => {
            if (editable && entity.attributes.length > 0) setOpen('');
          }}
        >
          키·인덱스 추가
        </button>
      )}
    </section>
  );
}

/** A key's form: its kind, its columns in the order chosen, its name. One command at 저장. */
function KeyForm({
  entity,
  keyData,
  onDone,
}: {
  entity: Entity;
  keyData?: Key;
  onDone: () => void;
}) {
  const execute = useApp((state) => state.execute);
  /** The key the form opened with: what differs from it is what a person changed. */
  const [was] = useState(keyData);
  const [clash, setClash] = useState(false);
  const [kind, setKind] = useState<Kind>(
    keyData?.kind === 'alternate' ? 'alternate' : 'inversion',
  );
  const [attributes, setAttributes] = useState<readonly string[]>(
    keyData?.attributes ?? [],
  );
  const [physicalName, setPhysicalName] = useState(
    keyData?.physical?.name ?? '',
  );
  const save = () => {
    if (attributes.length === 0) return;
    const fields = { kind, attributes, physicalName };
    const command = keyCommand(entity.id, was, fields);
    // Changed meanwhile, and the same field here too: neither is dropped unasked.
    if (command?.type === 'key.update' && keyData && was) {
      const mine = command.set ?? {};
      const moved =
        ('kind' in mine &&
          keyData.kind !== was.kind &&
          keyData.kind !== kind) ||
        ('attributes' in mine &&
          keyData.attributes.join('\n') !== was.attributes.join('\n') &&
          keyData.attributes.join('\n') !== attributes.join('\n')) ||
        (('physical' in mine || command.unset !== undefined) &&
          keyData.physical?.name !== was.physical?.name &&
          (keyData.physical?.name ?? '') !== physicalName.trim());
      setClash(moved);
      if (moved) return;
    }
    if (command === null) onDone();
    else void execute(command).then((result) => result.ok && onDone());
  };
  return (
    <form
      className="key-form"
      data-testid="key-form"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label className="form-field">
        <span className="field-label">종류</span>
        <select
          className="select"
          data-testid="key-kind"
          value={kind}
          onChange={(event) => setKind(event.target.value as Kind)}
        >
          {(['inversion', 'alternate'] as const).map((value) => (
            <option key={value} value={value}>
              {KIND_TEXT[value]}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="form-field key-columns">
        <legend className="field-label">속성 (고른 차례대로)</legend>
        {entity.attributes.map((attribute) => {
          const at = attributes.indexOf(attribute.id);
          const id = `key-column-${entity.id}-${attribute.id}`;
          return (
            <div key={attribute.id} className="entity-area">
              <Check
                id={id}
                data-testid={`key-column-${attribute.id}`}
                checked={at >= 0}
                locked={false}
                onToggle={(on) =>
                  setAttributes(
                    on
                      ? [...attributes, attribute.id]
                      : attributes.filter((item) => item !== attribute.id),
                  )
                }
              />
              <label htmlFor={id}>{attribute.name}</label>
              {at >= 0 && <span className="key-kind">{at + 1}</span>}
            </div>
          );
        })}
      </fieldset>
      <label className="form-field">
        <span className="field-label">물리명</span>
        <input
          className="input"
          data-testid="key-physical-name"
          value={physicalName}
          placeholder="비우면 테이블명_ID"
          onChange={(event) => setPhysicalName(event.target.value)}
        />
      </label>
      {clash && (
        <p className="field-error" role="alert" data-testid="key-clash">
          그사이 이 키가 바뀌었습니다. 취소하고 다시 열어 고치세요.
        </p>
      )}
      <div className="form-actions">
        <button
          type="submit"
          className="button small primary"
          data-testid="key-save"
          aria-disabled={attributes.length === 0 ? true : undefined}
        >
          저장
        </button>
        <button
          type="button"
          className="button small"
          data-testid="key-cancel"
          onClick={onDone}
        >
          취소
        </button>
      </div>
    </form>
  );
}
