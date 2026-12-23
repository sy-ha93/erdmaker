import type { ReadonlyModel } from '@erdmaker/core';
import { useMemo } from 'react';
import { attributeNameCommand } from '../../view/edit-commands';
import { issueTarget } from '../../view/issue-target';
import { attributeName, entityName } from '../../view/names';
import {
  attributeEdits,
  clearRolenameCommand,
  deleteRelationshipCommand,
  migratedPairs,
  parentKeyOptions,
  relationshipFieldCommand,
  type Relationship,
  type RelationshipField,
  type RelationshipKind,
} from '../../view/relationship-edit';
import { changeKind } from '../relate';
import { useApp, useAppStore } from '../store-context';
import { MIGRATED_TITLE } from './AttrTable';
import { canEdit } from './editable';
import { EditableCell } from './EditableCell';
import { ChoiceField, FormField } from './EntityForm';
import { focusNext } from './focus-next';
import { IssueLine } from './IssuesTab';

const KINDS = [
  ['identifying', '식별'],
  ['non-identifying', '비식별'],
  ['many-to-many', '다대다'],
] as const;

const PARENT_CARDINALITY = [
  ['one', '필수 (1)'],
  ['zero-or-one', '선택 (0 또는 1)'],
] as const;

const CHILD_CARDINALITY = [
  ['zero-or-more', '0 이상'],
  ['one-or-more', '1 이상'],
  ['zero-or-one', '0 또는 1'],
  ['exactly', '정확히 n'],
] as const;

const ACTIONS = [
  ['', '정하지 않음'],
  ['restrict', 'RESTRICT'],
  ['cascade', 'CASCADE'],
  ['set-null', 'SET NULL'],
  ['set-default', 'SET DEFAULT'],
  ['none', 'NO ACTION'],
] as const;

/**
 * The chosen relationship's form (F11), in the attributes tab: its two ends,
 * kind, cardinality, the parent's key, the names its key takes in the child,
 * the verb phrases, the actions, and the rest. Each field is one command.
 */
export function RelationshipForm({
  model,
  relationship,
}: {
  model: ReadonlyModel;
  relationship: Relationship;
}) {
  const store = useAppStore();
  const editable = useApp(canEdit);
  const names = useApp((state) => state.names);
  const execute = useApp((state) => state.execute);
  const revealEntity = useApp((state) => state.revealEntity);
  const askRolenames = useApp((state) => state.askRolenames);
  const allIssues = useApp((state) => state.loaded?.issues);
  const issues = useMemo(
    () =>
      (allIssues ?? []).filter((issue) => {
        const target = issueTarget(model, issue);
        return target?.kind === 'relationship' && target.id === relationship.id;
      }),
    [allIssues, model, relationship.id],
  );
  const many = relationship.kind === 'many-to-many';
  const identifying = relationship.kind === 'identifying';

  const end = (id: string, testId: string) => {
    const entity = model.entities.find((item) => item.data.id === id)?.data;
    return entity === undefined ? (
      <span className="mono">{id}</span>
    ) : (
      <button
        type="button"
        className="link-button"
        data-testid={testId}
        onClick={() => revealEntity(id)}
      >
        {entityName(entity, names)}
      </button>
    );
  };
  const text = (field: RelationshipField, label: string, value: string) => (
    <FormField label={label}>
      {(id) => (
        <EditableCell
          id={id}
          kind={field === 'definition' ? 'text' : 'field'}
          testId={`rel-field-${field}`}
          errorTestId={`rel-field-${field}-error`}
          label={label}
          value={value}
          toEdit={(next) => relationshipFieldCommand(relationship, field, next)}
          target={{ relationship: relationship.id }}
        />
      )}
    </FormField>
  );
  const choice = (
    field: RelationshipField,
    label: string,
    value: string,
    options: readonly (readonly [string, string])[],
    lock?: string,
  ) => (
    <FormField label={label}>
      {(id) => (
        <ChoiceField
          id={id}
          testId={`rel-field-${field}`}
          label={label}
          value={value}
          options={options}
          disabled={lock !== undefined}
          title={lock}
          onChoose={(next) =>
            relationshipFieldCommand(relationship, field, next).command
          }
        />
      )}
    </FormField>
  );
  const { cardinality, referentialIntegrity, verbPhrase } = relationship;
  const pairs = migratedPairs(model, relationship);

  return (
    <section className="entity-form" data-testid="relationship-form">
      <header className="entity-header">
        <h2 className="entity-header-name">관계</h2>
        <span className="form-id mono" data-testid="relationship-id">
          {relationship.id}
        </span>
      </header>
      <p className="relationship-ends">
        {end(relationship.parent, 'relationship-parent')}
        <span aria-hidden="true">→</span>
        <span className="visually-hidden">부모에서 자식으로</span>
        {end(relationship.child, 'relationship-child')}
      </p>
      {issues.length > 0 && (
        <ul className="issue-list" data-testid="relationship-issues">
          {issues.map((issue, n) => (
            <IssueLine key={n} issue={issue} />
          ))}
        </ul>
      )}
      <div className="form-fields">
        <FormField label="종류">
          {(id) => (
            <ChoiceField
              id={id}
              testId="rel-field-kind"
              label="종류"
              value={relationship.kind}
              options={KINDS}
              onChoose={(kind) => {
                // It may ask for rolenames first, so it runs its own command.
                changeKind(
                  store.getState(),
                  relationship.id,
                  kind as RelationshipKind,
                );
                return null;
              }}
            />
          )}
        </FormField>
        {!many && (
          <>
            {choice(
              'parent-cardinality',
              '부모 쪽',
              cardinality?.parent ?? 'one',
              PARENT_CARDINALITY,
              identifying ? '식별 관계의 부모는 언제나 필수입니다' : undefined,
            )}
            {choice(
              'child-cardinality',
              '자식 쪽',
              cardinality?.child ?? 'zero-or-more',
              CHILD_CARDINALITY,
            )}
            {cardinality?.child === 'exactly' &&
              text('count', '자식 수', String(cardinality.count ?? ''))}
            {choice(
              'parent-key',
              '참조하는 키',
              relationship.parentKey ?? '',
              parentKeyOptions(model, relationship, names),
            )}
            <FormField label="자식에서의 이름">
              {pairs.length === 0 ? (
                <p className="panel-empty">이주된 속성이 없습니다</p>
              ) : (
                <ul className="rolename-list" data-testid="rolename-list">
                  {pairs.map(({ from, fromAttribute, attribute }) => {
                    const open = attributeEdits(model, attribute).names;
                    const source =
                      fromAttribute === undefined
                        ? from
                        : attributeName(fromAttribute, names);
                    return (
                      <li key={`${from}/${attribute.id}`}>
                        <span className="rolename-from">{source} →</span>
                        <EditableCell
                          key={names}
                          kind="field"
                          testId={`rel-rolename-${from}`}
                          errorTestId={`rel-rolename-${from}-error`}
                          label={`${source}의 자식에서의 이름`}
                          value={
                            names === 'logical'
                              ? attribute.name
                              : (attribute.physical?.name ?? '')
                          }
                          disabled={!open}
                          title={open ? undefined : MIGRATED_TITLE}
                          toEdit={(next) =>
                            attributeNameCommand(
                              relationship.child,
                              attribute,
                              names,
                              next,
                            )
                          }
                          target={{
                            entity: relationship.child,
                            attribute: attribute.id,
                          }}
                        />
                        {(attribute.migratedFrom?.length ?? 0) > 1 && (
                          <button
                            type="button"
                            className="button small"
                            data-testid={`rel-rolename-${from}-split`}
                            title="다른 관계와 함께 쓰는 속성입니다"
                            aria-disabled={editable ? undefined : true}
                            onClick={() => {
                              if (!editable) return;
                              askRolenames({
                                parent: relationship.parent,
                                child: relationship.child,
                                kind: identifying
                                  ? 'identifying'
                                  : 'non-identifying',
                                id: relationship.id,
                                split: from,
                              });
                            }}
                          >
                            따로 두기
                          </button>
                        )}
                        {attribute.rolenamed === true && (
                          <button
                            type="button"
                            className="button small"
                            data-testid={`rel-rolename-${from}-clear`}
                            aria-disabled={editable ? undefined : true}
                            onClick={() => {
                              if (!editable) return;
                              void execute(
                                clearRolenameCommand(relationship.id, from),
                              ).then((result) => {
                                if (result.ok)
                                  focusNext(`rel-rolename-${from}`);
                              });
                            }}
                          >
                            부모 이름으로
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </FormField>
            {choice(
              'on-delete',
              '부모를 지울 때',
              referentialIntegrity?.parentDelete ?? '',
              ACTIONS,
            )}
            {choice(
              'on-update',
              '부모 키를 바꿀 때',
              referentialIntegrity?.parentUpdate ?? '',
              ACTIONS,
            )}
          </>
        )}
        {text(
          'verb-down',
          '부모 → 자식 동사구',
          verbPhrase?.parentToChild ?? '',
        )}
        {text('verb-up', '자식 → 부모 동사구', verbPhrase?.childToParent ?? '')}
        {text('name', '관계 이름', relationship.name ?? '')}
        {!many &&
          text(
            'physical-name',
            '제약조건 이름',
            relationship.physical?.name ?? '',
          )}
        {text('definition', '정의', relationship.definition ?? '')}
      </div>
      <div className="form-actions">
        <button
          type="button"
          className="button small danger-text"
          data-testid="relationship-delete"
          aria-disabled={editable ? undefined : true}
          onClick={() => {
            // No question, as for an attribute: one undo brings it all back.
            if (!editable) return;
            void execute(deleteRelationshipCommand(relationship.id)).then(
              (result) => {
                if (result.ok) focusNext('panel-tab-attributes');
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
