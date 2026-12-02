import { useMemo } from 'react';
import { entityList, search, type Hit } from '../view/search';
import { EntityList, EntityRow } from './EntityList';
import { SchemaFilter } from './SchemaFilter';
import { SearchBox } from './SearchBox';
import { useApp } from './store-context';
import { Tree } from './Tree';

/** The left panel (FR-11): schema filter, tree, search box, then the list or the results. */
export function LeftPanel() {
  return (
    <aside className="left-panel" data-testid="left-panel">
      <SchemaFilter />
      <Tree />
      <SearchBox />
      <Entities />
    </aside>
  );
}

function Entities() {
  const model = useApp((state) => state.loaded?.model);
  const names = useApp((state) => state.names);
  const filter = useApp((state) => state.schemaFilter);
  const query = useApp((state) => state.query);
  const result = useMemo(
    () =>
      model === undefined ? undefined : search(model, query, names, filter),
    [model, query, names, filter],
  );
  const list = useMemo(
    () =>
      model === undefined || result !== undefined
        ? []
        : entityList(model, names, filter),
    [model, names, filter, result],
  );
  if (model === undefined) return null;
  if (result === undefined) return <EntityList hits={list} />;
  if (result.hits.length === 0) {
    return (
      <p className="search-empty" data-testid="search-empty">
        찾은 것이 없다
      </p>
    );
  }
  return (
    <div className="search-results" data-testid="search-results">
      {result.hits.map((hit) => (
        <Result key={hitKey(hit)} hit={hit} />
      ))}
      {result.more > 0 && (
        <p className="search-more" data-testid="search-more">
          외 {result.more}건
        </p>
      )}
    </div>
  );
}

const hitKey = (hit: Hit) =>
  hit.kind === 'entity' ? hit.entity : `${hit.entity}.${hit.attribute}`;

function Result({ hit }: { hit: Hit }) {
  const revealEntity = useApp((state) => state.revealEntity);
  const physical = useApp((state) => state.names) === 'physical';
  const selected = useApp(
    (state) =>
      hit.kind === 'attribute' &&
      state.selection?.entity === hit.entity &&
      state.selection.attribute === hit.attribute,
  );
  if (hit.kind === 'entity') {
    return (
      <EntityRow hit={hit} testId={`search-result-entity-${hit.entity}`} />
    );
  }
  return (
    <button
      type="button"
      className="entity-row"
      data-testid={`search-result-attribute-${hit.entity}.${hit.attribute}`}
      data-selected={selected}
      onClick={() => revealEntity(hit.entity, { attribute: hit.attribute })}
    >
      <span className={physical ? 'entity-row-name mono' : 'entity-row-name'}>
        {`${hit.name} · ${hit.entityName}`}
      </span>
    </button>
  );
}
