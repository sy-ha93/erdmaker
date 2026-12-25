import type { Command, ReadonlyModel } from '@erdmaker/core';
import { useId, type ReactNode } from 'react';
import {
  areaCommand,
  entityFieldCommand,
  type EntityField,
} from '../../view/edit-commands';
import type { Entity } from '../../view/names';
import { areasInTreeOrder } from '../../view/tree';
import { useApp } from '../store-context';
import { Check } from './Check';
import { canEdit } from './editable';
import { EditableCell } from './EditableCell';

/** The entity scope's choices (FR-14). */
const ENTITY_SCOPES = [
  ['both', '양쪽'],
  ['logical', '논리 전용'],
  ['physical', '물리 전용'],
] as const;

/**
 * A labelled field of a form. Given a function, the label is a `<label>`
 * for the control the function draws with the ID it is handed; else (a
 * group such as the subject areas) it is the group's heading text.
 */
export function FormField({
  label,
  children,
}: {
  label: string;
  children: ReactNode | ((id: string) => ReactNode);
}) {
  const id = useId();
  if (typeof children === 'function') {
    return (
      <div className="form-field">
        <label className="field-label" htmlFor={id}>
          {label}
        </label>
        {children(id)}
      </div>
    );
  }
  return (
    <div className="form-field">
      <span className="field-label">{label}</span>
      {children}
    </div>
  );
}

/**
 * A choice committed as soon as it changes (FR-14); a refused one goes back
 * to the model's value. Locked, it is `aria-disabled` like the cells, not
 * `disabled`: it stays in the tab order with its `title`, but neither opens
 * on a press nor steps with the keys.
 */
export function ChoiceField({
  id,
  testId,
  label,
  value,
  options,
  disabled = false,
  title,
  onChoose,
}: {
  /** The ID a `<label>` names it by; without it, `label` is its `aria-label`. */
  id?: string;
  testId: string;
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  disabled?: boolean;
  title?: string;
  onChoose: (value: string) => Command | undefined | null;
}) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const locked = disabled || !editable;
  return (
    <select
      id={id}
      className="select"
      data-testid={testId}
      aria-label={id === undefined ? label : undefined}
      value={value}
      aria-disabled={locked ? true : undefined}
      title={title}
      onMouseDown={(event) => {
        if (locked) event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (locked && event.key !== 'Tab' && event.key !== 'Escape') {
          event.preventDefault();
        }
      }}
      onChange={(event) => {
        if (locked) return;
        const command = onChoose(event.currentTarget.value);
        // Within the event: a write permission to ask leaves before any await (FR-05).
        if (command !== undefined && command !== null) void execute(command);
      }}
    >
      {options.map(([option, text]) => (
        <option key={option} value={option}>
          {text}
        </option>
      ))}
    </select>
  );
}

/**
 * The schema choice's options: 없음 and the manifest's schemas, and the
 * entity's own schema when the manifest lacks it, so the choice shows the
 * value the file holds rather than 없음.
 */
export function schemaOptions(
  names: readonly string[],
  current: string | undefined,
): (readonly [string, string])[] {
  const options: (readonly [string, string])[] = [
    ['', '없음'],
    ...names.map((name) => [name, name] as const),
  ];
  if (current !== undefined && current !== '' && !names.includes(current)) {
    options.push([current, current]);
  }
  return options;
}

/** Draws a text field of the entity. */
const fieldsOf =
  (entity: Entity) => (field: EntityField, label: string, value: string) => (
    <FormField label={label}>
      {(id) => (
        <EditableCell
          id={id}
          kind={field === 'definition' || field === 'note' ? 'text' : 'field'}
          testId={`entity-field-${field}`}
          errorTestId={`entity-field-${field}-error`}
          label={label}
          value={value}
          toEdit={(text) => entityFieldCommand(entity, field, text)}
          target={{ entity: entity.id }}
        />
      )}
    </FormField>
  );

/**
 * The entity form (FR-14), in the attributes tab's head: the ID, the
 * names; the rest is `EntityDetails`. Each field is one `entity.update`; a choice and a check commit at
 * once, a text when it is committed (decision 9). 지우기 asks first (FR-10).
 */
export function EntityForm({ entity }: { entity: Entity }) {
  const text = fieldsOf(entity);
  return (
    <section className="entity-form" data-testid="entity-form">
      <header className="entity-header" data-testid="entity-header">
        <h2 className="entity-header-name">{entity.name}</h2>
        <span className="form-id mono" data-testid="entity-id">
          {entity.id}
        </span>
      </header>
      <div className="form-fields">
        {text('name', '논리명', entity.name)}
        {text('physical-name', '물리명', entity.physical?.name ?? '')}
      </div>
    </section>
  );
}

/** The rest of the form, under the attributes: what is changed less often (U-22). */
export function EntityDetails({
  model,
  entity,
}: {
  model: ReadonlyModel;
  entity: Entity;
}) {
  const schemas = model.manifest?.data.schemas;
  const editable = useApp(canEdit);
  const askDelete = useApp((state) => state.askDelete);
  const fieldEdit = (field: EntityField) => (text: string) =>
    entityFieldCommand(entity, field, text);
  const text = fieldsOf(entity);
  return (
    <section className="entity-form" data-testid="entity-details">
      <h3 className="panel-section-title">엔터티 정보</h3>
      <div className="form-fields">
        <FormField label="스키마">
          {(id) =>
            schemas === undefined ? (
              <EditableCell
                id={id}
                kind="field"
                testId="entity-field-schema"
                label="스키마"
                value={entity.physical?.schema ?? ''}
                toEdit={fieldEdit('schema')}
                target={{ entity: entity.id }}
              />
            ) : (
              <ChoiceField
                id={id}
                testId="entity-field-schema"
                label="스키마"
                value={entity.physical?.schema ?? ''}
                options={schemaOptions(
                  schemas.map((schema) => schema.name),
                  entity.physical?.schema,
                )}
                onChoose={(value) => fieldEdit('schema')(value).command}
              />
            )
          }
        </FormField>
        <FormField label="범위">
          {(id) => (
            <ChoiceField
              id={id}
              testId="entity-field-scope"
              label="범위"
              value={entity.scope ?? 'both'}
              options={ENTITY_SCOPES}
              onChoose={(value) => fieldEdit('scope')(value).command}
            />
          )}
        </FormField>
        {text('definition', '정의', entity.definition ?? '')}
        {text('note', '메모', entity.note ?? '')}
        <AreaChecks model={model} entity={entity.id} />
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="button small danger-text"
          data-testid="entity-delete"
          aria-disabled={editable ? undefined : true}
          onClick={() => {
            if (editable) askDelete(entity.id);
          }}
        >
          지우기
        </button>
      </div>
    </section>
  );
}

/**
 * Every subject area in tree order with a check (FR-10): on adds the
 * entity to the area, off takes it out. A member area's name is the F09
 * link that reveals the entity there; another's is the check's label,
 * so clicking it toggles the check.
 */
function AreaChecks({
  model,
  entity,
}: {
  model: ReadonlyModel;
  entity: string;
}) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const revealEntity = useApp((state) => state.revealEntity);
  const areas = areasInTreeOrder(model);
  const idBase = useId();
  return (
    <FormField label="주제영역">
      {areas.length === 0 ? (
        <p className="panel-empty" data-testid="entity-areas-empty">
          주제영역이 없습니다
        </p>
      ) : (
        <ul className="entity-areas" data-testid="entity-areas">
          {areas.map((area) => {
            const member = area.entities.includes(entity);
            return (
              <li key={area.id} className="entity-area">
                <Check
                  id={`${idBase}-${area.id}`}
                  data-testid={`entity-area-${area.id}`}
                  // A member's name is a link, not this check's label.
                  aria-label={member ? area.name : undefined}
                  checked={member}
                  locked={!editable}
                  onToggle={(checked) => {
                    const command = areaCommand(
                      model,
                      entity,
                      area.id,
                      checked,
                    );
                    if (command !== null) void execute(command);
                  }}
                />
                {member ? (
                  <button
                    type="button"
                    className="link-button"
                    data-testid={`entity-area-link-${area.id}`}
                    onClick={() => revealEntity(entity, { tab: area.id })}
                  >
                    {area.name}
                  </button>
                ) : (
                  <label
                    className="entity-area-name"
                    htmlFor={`${idBase}-${area.id}`}
                  >
                    {area.name}
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </FormField>
  );
}
