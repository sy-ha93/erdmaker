import type { ReadonlyModel } from '@erdmaker/core';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { NewEntityRequest } from '../../state/store';
import {
  entityIdError,
  NAME_REQUIRED,
  suggestEntityId,
} from '../../view/new-entity';
import { refusalText } from '../../view/refusal-text';
import { modalOpen } from '../shortcuts';
import { useApp } from '../store-context';
import { canEdit } from './editable';
import { FormField } from './EntityForm';

type Field = 'name' | 'physical' | 'id';

/**
 * The new entity form (FR-09, appendix C.1): the logical name (required),
 * the physical name and the ID, offered while blank (decision 7). 만들기
 * (Enter) hands `make`'s command to the edit session; the core's
 * `id-taken` shows under the ID and the form stays. 취소 (Escape) closes it.
 */
export function NewEntityForm({
  model,
  make,
}: {
  model: ReadonlyModel;
  make: NewEntityRequest['make'];
}) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const revealEntity = useApp((state) => state.revealEntity);
  const close = useApp((state) => state.closeNewEntity);
  const [values, setValues] = useState<Record<Field, string>>({
    name: '',
    physical: '',
    id: '',
  });
  const [error, setError] = useState<{ field: Field; text: string } | null>(
    null,
  );
  const errorId = useId();
  // An edit under way (a write permission asked): no second create.
  const pending = useRef(false);
  const first = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLElement>(null);
  // Opened, or opened again from "엔터티 추가" (a new `make`): what was
  // typed stays and the logical name takes the focus.
  useEffect(() => {
    first.current?.focus();
  }, [make]);
  const suggested = suggestEntityId(model, values.name, values.physical);

  const create = () => {
    if (!editable || pending.current) return;
    if (values.name.trim() === '') {
      setError({ field: 'name', text: NAME_REQUIRED });
      return;
    }
    const id = values.id === '' ? suggested : values.id;
    const wrongId = entityIdError(id);
    if (wrongId !== undefined) {
      setError({ field: 'id', text: wrongId });
      return;
    }
    pending.current = true;
    // Called within the event: a write permission to ask leaves before any await (FR-05).
    void execute(
      make({ id, name: values.name, physicalName: values.physical }),
    ).then((result) => {
      pending.current = false;
      if (result.ok) {
        // The form goes and the new entity's attributes come in its place:
        // the focus goes to their "속성 추가" row (FR-09).
        const panel = form.current?.closest('.panel-content');
        revealEntity(id);
        requestAnimationFrame(() => {
          // A dialog that opened meanwhile (a conflict on the save) keeps it.
          if (modalOpen()) return;
          panel
            ?.querySelector<HTMLElement>('[data-testid="attr-add"]')
            ?.focus();
        });
        return;
      }
      // Other refusals speak in the toast or the bands; the form stays.
      if (result.code === 'id-taken') {
        setError({ field: 'id', text: refusalText(result.message) });
      }
    });
  };

  /** Enter in a field creates. */
  const onEnter = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.key !== 'Enter') return;
    event.preventDefault();
    create();
  };

  /** Escape anywhere in the form (its buttons too) cancels it. */
  const onEscape = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };

  const input = (field: Field, label: string, placeholder?: string) => (
    <FormField label={label}>
      {(id) => (
        <span className="editable">
          <input
            id={id}
            ref={field === 'name' ? first : undefined}
            type="text"
            className="input"
            data-testid={`new-entity-${field}`}
            aria-disabled={editable ? undefined : true}
            aria-invalid={error?.field === field ? true : undefined}
            aria-describedby={error?.field === field ? errorId : undefined}
            readOnly={!editable}
            placeholder={placeholder}
            value={values[field]}
            onChange={(event) => {
              setValues({ ...values, [field]: event.target.value });
              setError(null);
            }}
            onKeyDown={onEnter}
          />
          {error?.field === field && (
            <span
              className="field-error"
              id={errorId}
              data-testid="new-entity-error"
              role="alert"
            >
              {error.text}
            </span>
          )}
        </span>
      )}
    </FormField>
  );

  return (
    <section
      ref={form}
      className="new-entity-form"
      data-testid="new-entity-form"
      onKeyDown={onEscape}
    >
      <h2 className="form-title">새 엔터티</h2>
      <div className="form-fields">
        {input('name', '논리명')}
        {input('physical', '물리명')}
        {input('id', 'ID', suggested)}
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="button primary"
          data-testid="new-entity-create"
          aria-disabled={editable ? undefined : true}
          onClick={create}
        >
          만들기
        </button>
        <button
          type="button"
          className="button"
          data-testid="new-entity-cancel"
          onClick={close}
        >
          취소
        </button>
      </div>
    </section>
  );
}
