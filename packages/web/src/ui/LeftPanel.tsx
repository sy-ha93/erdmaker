import { useMemo, type KeyboardEvent } from 'react';
import type { LeftTab } from '../state/store';
import { ChangesPane } from './changes/ChangesPane';
import { useChangesets } from './changes/use-changesets';
import { entityList, search, type Hit } from '../view/search';
import { DictionaryList } from './dictionary/DictionaryList';
import { EntityList, EntityRow } from './EntityList';
import { SchemaFilter } from './SchemaFilter';
import { SearchBox } from './SearchBox';
import { useApp } from './store-context';
import { Tree } from './Tree';

const TABS: { tab: LeftTab; label: string }[] = [
  { tab: 'model', label: '모델' },
  { tab: 'dictionary', label: '단어사전' },
  { tab: 'changes', label: '변경 내역' },
];

/**
 * The left panel (FR-11, F13): the model's tab with the schema filter, tree,
 * search box, then the list or the results; and the dictionary's.
 */
export function LeftPanel() {
  const leftTab = useApp((state) => state.leftTab);
  const setLeftTab = useApp((state) => state.setLeftTab);
  const waiting = useChangesets();
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const at = TABS.findIndex(({ tab }) => tab === leftTab);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = TABS[(at + step + TABS.length) % TABS.length].tab;
    setLeftTab(next);
    event.currentTarget
      .querySelector<HTMLButtonElement>(`[data-testid="left-tab-${next}"]`)
      ?.focus();
  };
  return (
    <aside className="left-panel" data-testid="left-panel">
      <div
        className="panel-tabs left-tabs"
        role="tablist"
        aria-label="왼쪽 패널"
        onKeyDown={onKeyDown}
      >
        {TABS.map(({ tab, label }) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`left-tab-${tab}`}
            className="tab-button"
            data-testid={`left-tab-${tab}`}
            aria-selected={leftTab === tab}
            aria-controls="left-panel-content"
            tabIndex={leftTab === tab ? 0 : -1}
            onClick={() => setLeftTab(tab)}
          >
            {label}
            {tab === 'changes' && waiting > 0 && (
              <span
                className="tab-count"
                data-testid="changesets-count"
                aria-label={`기다리는 변경안 ${waiting}개`}
              >
                {waiting}
              </span>
            )}
          </button>
        ))}
      </div>
      <div
        className="left-panel-content"
        id="left-panel-content"
        role="tabpanel"
        aria-labelledby={`left-tab-${leftTab}`}
      >
        {leftTab === 'model' ? (
          <>
            <SchemaFilter />
            <Tree />
            <SearchBox />
            <Entities />
          </>
        ) : leftTab === 'dictionary' ? (
          <DictionaryList />
        ) : (
          <ChangesPane />
        )}
      </div>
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
        찾은 것이 없습니다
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
