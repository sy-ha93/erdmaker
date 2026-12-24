import type { ReadonlyModel } from '@erdmaker/core';
import { useId } from 'react';
import {
  attributeFieldCommand,
  deleteAttributeCommand,
  notNullCommand,
  typeCommand,
  type AttributeField,
} from '../../view/edit-commands';
import type { Attribute, Entity } from '../../view/names';
import { withNaming } from '../../view/naming';
import { attributeEdits } from '../../view/relationship-edit';
import { domainChoices, typeEditText } from '../../view/type-text';
import { typeText } from '../../view/types';
import { useApp, useAppStore } from '../store-context';
import { isMigrated, MIGRATED_TITLE } from './AttrTable';
import { Check } from './Check';
import { canEdit } from './editable';
import { EditableCell } from './EditableCell';
import { ChoiceField, FormField } from './EntityForm';
import { focusNext } from './focus-next';
import { AttrNaming } from './NamingCheck';

/** The attribute scope's choices (FR-14): an attribute's scope has no default. */
const ATTRIBUTE_SCOPES = [
  ['', '엔터티를 따름'],
  ['both', '양쪽'],
  ['logical', '논리 전용'],
  ['physical', '물리 전용'],
] as const;

const defaultText = (value: NonNullable<Attribute['default']>) =>
  typeof value === 'object' ? value.expression : String(value);

/** The term's name and ID, or its ID when the dictionary lacks it. */
function termText(model: ReadonlyModel, term: string): string {
  for (const { data } of model.dictionaries) {
    const found = data.terms?.find((item) => item.id === term);
    if (found !== undefined) return `${found.name} (${term})`;
  }
  return term;
}

/** Where a migrated attribute comes from: `<relationship>: <parent>.<attribute>`. */
function migratedText(
  model: ReadonlyModel,
  from: NonNullable<Attribute['migratedFrom']>[number],
): string {
  const relationship = model.relationships.find(
    (item) => item.data.id === from.relationship,
  )?.data;
  const parent = model.entities.find(
    (item) => item.data.id === relationship?.parent,
  )?.data;
  const attribute = parent?.attributes.find(
    (item) => item.id === from.attribute,
  );
  return `${from.relationship}: ${parent?.name ?? relationship?.parent ?? '?'}.${attribute?.name ?? from.attribute}`;
}

/**
 * The chosen attribute's form under the table (FR-14): its ID, names,
 * scope, type, NOT NULL, definition and note, and what is only read: the
 * default, the valid values, the term, the physical type and where a
 * migrated attribute comes from. A migrated attribute's scope and type are
 * locked, and its names and NOT NULL as `attributeEdits` says (F11).
 */
export function AttrForm({
  model,
  entity,
  attribute,
}: {
  model: ReadonlyModel;
  entity: Entity;
  attribute: Attribute;
}) {
  const editable = useApp(canEdit);
  const execute = useApp((state) => state.execute);
  const store = useAppStore();
  const domains = useId();
  const migrated = isMigrated(attribute);
  const lockTitle = migrated ? MIGRATED_TITLE : undefined;
  const edits = attributeEdits(model, attribute);
  const text = (
    field: AttributeField,
    label: string,
    value: string,
    locked: boolean,
  ) => (
    <FormField label={label}>
      {(id) => (
        <EditableCell
          id={id}
          kind={field === 'definition' || field === 'note' ? 'text' : 'field'}
          testId={`attr-field-${field}`}
          errorTestId={`attr-field-${field}-error`}
          label={label}
          value={value}
          disabled={locked}
          title={locked ? lockTitle : undefined}
          toEdit={(next) =>
            withNaming(
              model,
              entity,
              attribute,
              attributeFieldCommand(entity.id, attribute, field, next),
            )
          }
          target={{ entity: entity.id, attribute: attribute.id }}
        />
      )}
    </FormField>
  );
  const notNullLocked = !edits.notNull || !editable;
  return (
    <section className="attr-form" data-testid="attr-form">
      <h3 className="form-title">
        속성{' '}
        <span className="form-id mono" data-testid="attr-id">
          {attribute.id}
        </span>
      </h3>
      <div className="form-fields">
        {text('name', '논리명', attribute.name, !edits.names)}
        {text(
          'physical-name',
          '물리명',
          attribute.physical?.name ?? '',
          !edits.names,
        )}
        <FormField label="범위">
          {(id) => (
            <ChoiceField
              id={id}
              testId="attr-field-scope"
              label="범위"
              value={attribute.scope ?? ''}
              options={ATTRIBUTE_SCOPES}
              disabled={migrated}
              title={lockTitle}
              onChoose={(value) =>
                attributeFieldCommand(entity.id, attribute, 'scope', value)
                  .command
              }
            />
          )}
        </FormField>
        <FormField label="타입">
          {(id) => (
            <>
              <EditableCell
                id={id}
                kind="field"
                testId="attr-field-type"
                errorTestId="attr-field-type-error"
                label="타입"
                value={typeEditText(model, attribute)}
                list={domains}
                disabled={migrated}
                title={lockTitle}
                toEdit={(next) =>
                  typeCommand(model, entity.id, attribute, next)
                }
                target={{ entity: entity.id, attribute: attribute.id }}
              />
              <datalist id={domains}>
                {domainChoices(model).map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </>
          )}
        </FormField>
        <FormField label="NOT NULL">
          {(id) => (
            <Check
              id={id}
              data-testid="attr-field-notnull"
              checked={attribute.nullable === false}
              locked={notNullLocked}
              title={edits.notNull ? undefined : lockTitle}
              onToggle={(checked) => {
                const command = notNullCommand(entity.id, attribute, checked);
                if (command !== null) void execute(command);
              }}
            />
          )}
        </FormField>
        {text('definition', '정의', attribute.definition ?? '', false)}
        {text('note', '메모', attribute.note ?? '', false)}
      </div>
      <AttrNaming model={model} entity={entity.id} attribute={attribute.id} />
      <AttrFacts model={model} attribute={attribute} />
      <div className="form-actions">
        <button
          type="button"
          className="button small danger-text"
          data-testid="attr-delete"
          aria-disabled={editable ? undefined : true}
          onClick={() => {
            // No question (FR-15): undo brings it back; a migrated one is the core's R04.
            if (!editable) return;
            const at = entity.attributes.indexOf(attribute);
            void execute(deleteAttributeCommand(entity.id, attribute.id)).then(
              (result) => {
                // The form goes with the attribute, and the pressed button with it.
                if (!result.ok) return;
                // Attributes migrated from it may have gone too.
                const now = store
                  .getState()
                  .loaded?.model.entities.find(
                    ({ data }) => data.id === entity.id,
                  );
                const ids = new Set(now?.data.attributes.map(({ id }) => id));
                const left = ({ id }: Attribute) => ids.has(id);
                const next =
                  entity.attributes.slice(at + 1).find(left) ??
                  entity.attributes.slice(0, at).filter(left).at(-1);
                focusNext(next ? `attr-row-${next.id}` : 'attr-add');
              },
            );
          }}
        >
          지우기
        </button>
      </div>
    </section>
  );
}

/** What the attribute form only reads (FR-14). */
function AttrFacts({
  model,
  attribute,
}: {
  model: ReadonlyModel;
  attribute: Attribute;
}) {
  const facts: [string, string][] = [];
  if (attribute.default !== undefined) {
    facts.push(['기본값', defaultText(attribute.default)]);
  }
  if (attribute.validValues !== undefined) {
    facts.push([
      '허용값',
      attribute.validValues
        .map((item) =>
          item.meaning === undefined
            ? String(item.value)
            : `${String(item.value)} ${item.meaning}`,
        )
        .join(', '),
    ]);
  }
  if (attribute.term !== undefined) {
    facts.push(['용어', termText(model, attribute.term)]);
  }
  facts.push(['물리 타입', typeText(model, attribute, 'physical')]);
  for (const from of attribute.migratedFrom ?? []) {
    facts.push(['이주 출처', migratedText(model, from)]);
  }
  return (
    <dl className="entity-facts attr-facts" data-testid="attr-facts">
      {facts.map(([term, value], index) => (
        <div key={`${term}-${index}`} className="fact">
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
