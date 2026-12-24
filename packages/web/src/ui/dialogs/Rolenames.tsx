import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Relating } from '../../state/store';
import { NAME_EMPTY } from '../../view/edit-commands';
import { entityName } from '../../view/names';
import {
  relationshipOf,
  rolenameAsks,
  splitAsks,
  type RolenameAsk,
  type Rolenames,
} from '../../view/relationship-edit';
import { runRelating } from '../relate';
import { canEdit } from '../right/editable';
import { useApp, useAppStore } from '../store-context';
import { Modal } from './Modal';

/**
 * The rolename dialog (F11): the names the parent's key attributes take in
 * the child, asked before the relationship is made because the core refuses
 * it without them. Offered names are filled in. Nothing runs until 만들기.
 */
function RolenameDialog({
  title,
  asks,
  relating,
  onClose,
}: {
  title: string;
  asks: readonly RolenameAsk[];
  relating: Relating;
  onClose: () => void;
}) {
  const store = useAppStore();
  const editable = useApp(canEdit);
  const first = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState(() =>
    Object.fromEntries(asks.map((ask) => [ask.attribute, ask.offer])),
  );
  const [wrong, setWrong] = useState<string | null>(null);
  const pending = useRef(false);
  const errorId = useId();

  const submit = () => {
    if (pending.current || !editable) return;
    const blank = asks.find(
      ({ attribute }) => values[attribute].name.trim() === '',
    );
    if (blank !== undefined) {
      setWrong(blank.attribute);
      return;
    }
    const rolenames: Rolenames = {};
    for (const { attribute } of asks) {
      const { name, physicalName } = values[attribute];
      rolenames[attribute] =
        physicalName === ''
          ? { name }
          : { name, physical: { name: physicalName } };
    }
    pending.current = true;
    // Within the event: a write permission to ask leaves before any await (FR-05).
    void runRelating(store.getState(), relating, rolenames).then((done) => {
      pending.current = false;
      if (done) onClose();
    });
  };

  return (
    <Modal
      testId="dialog-rolenames"
      title={title}
      initial={first}
      onEscape={onClose}
    >
      <p className="dialog-text">
        {relating.split === undefined
          ? '부모 키가 자식에서 쓸 이름을 정합니다. 같은 이름의 속성이 이미 있거나 자기 자신과의 관계라서 필요합니다.'
          : '다른 관계와 함께 쓰던 속성을 이 관계만의 속성으로 나눕니다.'}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {asks.map(({ attribute, from }, index) => (
          <fieldset key={attribute} className="rolename-row">
            <legend className="field-label">{from}</legend>
            {(['name', 'physicalName'] as const).map((field) => (
              <label key={field} className="rolename-field">
                <span>{field === 'name' ? '논리명' : '물리명'}</span>
                <input
                  ref={index === 0 && field === 'name' ? first : undefined}
                  type="text"
                  className="input"
                  data-testid={`rolename-${attribute}-${field === 'name' ? 'name' : 'physical'}`}
                  aria-invalid={
                    field === 'name' && wrong === attribute ? true : undefined
                  }
                  aria-describedby={
                    field === 'name' && wrong === attribute
                      ? errorId
                      : undefined
                  }
                  value={values[attribute][field]}
                  onChange={(event) => {
                    setValues({
                      ...values,
                      [attribute]: {
                        ...values[attribute],
                        [field]: event.target.value,
                      },
                    });
                    setWrong(null);
                  }}
                />
              </label>
            ))}
            {wrong === attribute && (
              <span className="field-error" id={errorId} role="alert">
                {NAME_EMPTY}
              </span>
            )}
          </fieldset>
        ))}
        <div className="dialog-actions">
          <button
            type="submit"
            className="button primary"
            data-testid="dialog-rolenames-ok"
            aria-disabled={editable ? undefined : true}
          >
            {relating.id === undefined
              ? '관계 만들기'
              : relating.split === undefined
                ? '종류 바꾸기'
                : '따로 두기'}
          </button>
          <button
            type="button"
            className="button"
            data-testid="dialog-rolenames-cancel"
            onClick={onClose}
          >
            취소
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** The dialog the store asks for (`relating`); it goes when an end, or the need, does. */
export function RolenameHost() {
  const relating = useApp((state) => state.relating);
  const model = useApp((state) => state.loaded?.model);
  const names = useApp((state) => state.names);
  const close = useApp((state) => state.closeRolenames);
  const asks = useMemo(
    () =>
      relating === null ||
      model === undefined ||
      // The one to change is gone: there is nothing to give a kind to.
      (relating.id !== undefined &&
        relationshipOf(model, relating.id) === undefined)
        ? []
        : relating.split === undefined
          ? rolenameAsks(model, relating)
          : splitAsks(model, relating.id ?? '', relating.split),
    [relating, model],
  );
  const gone = relating !== null && asks.length === 0;
  useEffect(() => {
    if (gone) close();
  }, [gone, close]);
  if (relating === null || model === undefined || gone) return null;
  const nameOf = (id: string) => {
    const entity = model.entities.find((item) => item.data.id === id)?.data;
    return entity === undefined ? id : entityName(entity, names);
  };
  return (
    <RolenameDialog
      key={`${relating.parent}/${relating.child}/${asks.map((ask) => ask.attribute).join('/')}`}
      title={`${nameOf(relating.parent)} → ${nameOf(relating.child)}`}
      asks={asks}
      relating={relating}
      onClose={close}
    />
  );
}
