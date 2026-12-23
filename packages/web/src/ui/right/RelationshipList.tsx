import type { ReadonlyModel } from '@erdmaker/core';
import { useId, useState } from 'react';
import { entityName } from '../../view/names';
import { relationshipLines } from '../../view/panel';
import { relate } from '../relate';
import { useApp, useAppStore } from '../store-context';
import { canEdit } from './editable';

/**
 * The relationships the entity is in (FR-15, P-37): the other end reveals
 * that entity, 편집 chooses the relationship (F11). Under them, a new one to
 * a child chosen by name: what drawing on the canvas does, by keyboard.
 */
export function RelationshipList({
  model,
  entity,
}: {
  model: ReadonlyModel;
  entity: string;
}) {
  const names = useApp((state) => state.names);
  const revealEntity = useApp((state) => state.revealEntity);
  const selectRelationship = useApp((state) => state.selectRelationship);
  const lines = relationshipLines(model, entity, names);
  return (
    <section className="panel-section">
      <h3 className="panel-section-title">관계</h3>
      <ul className="relationship-list" data-testid="relationship-list">
        {lines.map((line) => (
          <li
            key={line.id}
            className="relationship-row"
            data-testid={`relationship-row-${line.id}`}
          >
            <span className="relationship-role">{line.role}</span>
            <span className="relationship-kind">{line.kind}</span>
            <button
              type="button"
              className="link-button"
              onClick={() => revealEntity(line.other)}
            >
              {line.otherName}
            </button>
            <span className="relationship-verb">{line.verb}</span>
            <button
              type="button"
              className="button small"
              data-testid={`relationship-edit-${line.id}`}
              aria-label={`${line.otherName} 관계 편집`}
              onClick={() => selectRelationship(line.id)}
            >
              편집
            </button>
          </li>
        ))}
      </ul>
      <NewRelationship model={model} entity={entity} />
    </section>
  );
}

function NewRelationship({
  model,
  entity,
}: {
  model: ReadonlyModel;
  entity: string;
}) {
  const store = useAppStore();
  const editable = useApp(canEdit);
  const names = useApp((state) => state.names);
  const [child, setChild] = useState('');
  const id = useId();
  const choices = model.entities
    .map(({ data }) => [data.id, entityName(data, names)] as const)
    .sort((a, b) => a[1].localeCompare(b[1], 'ko'));
  const off = !editable || !choices.some(([value]) => value === child);
  return (
    <div className="relationship-new">
      <label className="field-label" htmlFor={id}>
        자식 엔터티를 골라 관계 추가
      </label>
      <span className="relationship-new-row">
        <select
          id={id}
          className="select"
          data-testid="relationship-new-child"
          value={child}
          onChange={(event) => setChild(event.currentTarget.value)}
        >
          <option value="">고르기</option>
          {choices.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="button"
          data-testid="relationship-new-create"
          aria-disabled={off ? true : undefined}
          onClick={() => {
            if (!off) relate(store.getState(), entity, child);
          }}
        >
          추가
        </button>
      </span>
    </div>
  );
}
