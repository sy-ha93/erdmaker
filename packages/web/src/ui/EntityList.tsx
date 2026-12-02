import type { EntityHit } from '../view/search';
import { useApp } from './store-context';

/** One entity row of the list or of the search (FR-11): a 44px `<button>` that reveals it. */
export function EntityRow({ hit, testId }: { hit: EntityHit; testId: string }) {
  const selected = useApp((state) => state.selection?.entity === hit.entity);
  const revealEntity = useApp((state) => state.revealEntity);
  return (
    <button
      type="button"
      className="entity-row"
      data-testid={testId}
      data-selected={selected}
      onClick={() => revealEntity(hit.entity)}
    >
      <span className="entity-row-name">{hit.name}</span>
      {hit.other !== undefined && (
        <span className="entity-row-other">{hit.other}</span>
      )}
      {hit.mark !== undefined && <span className="scope-mark">{hit.mark}</span>}
    </button>
  );
}

/** Every entity the filter lets through (FR-11). No virtual list: 363 rows draw. */
export function EntityList({ hits }: { hits: EntityHit[] }) {
  return (
    <div className="entity-list" data-testid="entity-list">
      {hits.map((hit) => (
        <EntityRow
          key={hit.entity}
          hit={hit}
          testId={`entity-row-${hit.entity}`}
        />
      ))}
    </div>
  );
}
