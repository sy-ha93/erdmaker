import type { Entity } from '../../view/names';
import { keyLines } from '../../view/panel';

/** The alternate and inversion keys (FR-15); nothing when the entity has none. */
export function KeyList({ entity }: { entity: Entity }) {
  const keys = keyLines(entity);
  if (keys.length === 0) return null;
  return (
    <section className="panel-section">
      <h3 className="panel-section-title">키</h3>
      <ul className="key-list" data-testid="key-list">
        {keys.map((key) => (
          <li key={key.id} className="key-line">
            <span className="key-kind">{key.kind}</span>
            <span className="mono">{key.id}</span>
            <span>{key.attributes.join(', ')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
