import type { ReadonlyModel } from '@erdmaker/core';
import type { Entity } from '../../view/names';
import { areasHolding } from '../../view/panel';
import { useApp } from '../store-context';
import { AttrTable } from './AttrTable';
import { KeyList } from './KeyList';
import { RelationshipList } from './RelationshipList';

const scopeText = (scope: Entity['scope']) =>
  scope === 'logical'
    ? '논리 전용'
    : scope === 'physical'
      ? '물리 전용'
      : '논리·물리';

/** The attributes tab (FR-15): the chosen entity's head, attributes, keys and relationships. */
export function AttributesTab() {
  const model = useApp((state) => state.loaded?.model);
  const chosen = useApp((state) => state.selection?.entity);
  const entity = model?.entities.find((item) => item.data.id === chosen)?.data;
  if (model === undefined || entity === undefined) {
    return (
      <p className="panel-empty" data-testid="entity-empty">
        엔터티를 고르면 속성이 보인다
      </p>
    );
  }
  return (
    <div className="entity-detail">
      <EntityHeader model={model} entity={entity} />
      <AttrTable model={model} entity={entity} />
      <KeyList entity={entity} />
      <RelationshipList model={model} entity={entity.id} />
    </div>
  );
}

function EntityHeader({
  model,
  entity,
}: {
  model: ReadonlyModel;
  entity: Entity;
}) {
  const revealEntity = useApp((state) => state.revealEntity);
  const physical =
    entity.physical?.name ??
    (entity.scope === 'logical' ? undefined : entity.id);
  const areas = areasHolding(model, entity.id);
  return (
    <section className="entity-header" data-testid="entity-header">
      <h2 className="entity-header-name">{entity.name}</h2>
      <dl className="entity-facts">
        {physical !== undefined && (
          <>
            <dt>물리명</dt>
            <dd className="mono">{physical}</dd>
          </>
        )}
        <dt>ID</dt>
        <dd className="mono">{entity.id}</dd>
        {entity.physical?.schema !== undefined && (
          <>
            <dt>스키마</dt>
            <dd className="mono">{entity.physical.schema}</dd>
          </>
        )}
        <dt>범위</dt>
        <dd>{scopeText(entity.scope)}</dd>
        {entity.definition !== undefined && (
          <>
            <dt>정의</dt>
            <dd>{entity.definition}</dd>
          </>
        )}
      </dl>
      {areas.length > 0 && (
        <div className="entity-areas">
          <span className="entity-areas-label">주제영역</span>
          {areas.map((area) => (
            <button
              key={area.id}
              type="button"
              className="link-button"
              data-testid={`entity-area-link-${area.id}`}
              onClick={() => revealEntity(entity.id, { tab: area.id })}
            >
              {area.name}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
