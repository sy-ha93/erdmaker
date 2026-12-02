import type { ReadonlyModel } from '@erdmaker/core';
import { relationshipLines } from '../../view/panel';
import { useApp } from '../store-context';

/** The relationships the entity is in (FR-15, P-37); the other end reveals that entity. */
export function RelationshipList({
  model,
  entity,
}: {
  model: ReadonlyModel;
  entity: string;
}) {
  const names = useApp((state) => state.names);
  const revealEntity = useApp((state) => state.revealEntity);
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
          </li>
        ))}
      </ul>
    </section>
  );
}
